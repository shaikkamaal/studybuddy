// Deterministic AI-free study planner core.
// The LLM is never trusted to place sessions — this engine does the scheduling,
// respecting hard constraints (no classes, no overlaps, availability, breaks).
import db, { newId } from './db.js';
import { isDate, isTime } from './util.js';

const DAY_MS = 24 * 3600 * 1000;

export function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
export function toHHMM(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10);
};
const daysBetween = (from, to) => Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / DAY_MS);
const weekdayOf = (dateStr) => new Date(`${dateStr}T00:00:00Z`).getUTCDay(); // 0=Sun..6=Sat

const WINDOWS = {
  morning:   { start: toMinutes('06:30'), end: toMinutes('09:30') },
  afternoon: { start: toMinutes('13:00'), end: toMinutes('17:00') },
  evening:   { start: toMinutes('17:30'), end: toMinutes('22:00') },
  night:     { start: toMinutes('20:00'), end: toMinutes('23:00') },
};

// ---- Bulletins ---------------------------------------------------------------
export function busyIntervalsForDate(userId, date) {
  const weekday = weekdayOf(date);
  const entries = db.prepare(`
    SELECT e.* FROM timetable_entries e
    WHERE e.user_id = ?
      AND (
        (e.recurrence = 'weekly' AND e.day_of_week = ?)
        OR (e.recurrence = 'once' AND e.once_date = ?)
      )
  `).all(userId, weekday, date);
  if (entries.length === 0) return [];
  const cancelled = new Set(
    db.prepare('SELECT entry_id FROM timetable_exceptions WHERE user_id = ? AND exception_date = ?')
      .all(userId, date).map((r) => r.entry_id)
  );
  return entries
    .filter((e) => !cancelled.has(e.id))
    .map((e) => ({ start: toMinutes(e.start_time), end: toMinutes(e.end_time), title: e.title }))
    .sort((a, b) => a.start - b.start);
}

function subtractIntervals(window, busy) {
  let free = [{ ...window }];
  for (const b of busy) {
    const next = [];
    for (const f of free) {
      if (b.end <= f.start || b.start >= f.end) { next.push(f); continue; }
      if (b.start > f.start) next.push({ start: f.start, end: b.start });
      if (b.end < f.end) next.push({ start: b.end, end: f.end });
    }
    free = next;
  }
  return free.filter((f) => f.end - f.start >= 15);
}

// ---- Scoring -----------------------------------------------------------------
function dueScore(due, today) {
  if (!due) return { score: 8, label: '' };
  const d = daysBetween(today, due);
  if (d < 0)  return { score: 100, label: `overdue by ${-d} day${d === -1 ? '' : 's'}` };
  if (d === 0) return { score: 100, label: 'due today' };
  if (d <= 2)  return { score: 85,  label: `due in ${d} day${d === 1 ? '' : 's'}` };
  if (d <= 7)  return { score: 65,  label: `due in ${d} days` };
  if (d <= 14) return { score: 40,  label: `due in ${d} days` };
  return { score: 15, label: `due in ${d} days` };
}
function examScore(daysUntil) {
  if (daysUntil == null) return { score: 0, label: '' };
  if (daysUntil <= 3) return { score: 100, label: `exam in ${daysUntil} day${daysUntil === 1 ? '' : 's'}` };
  if (daysUntil <= 7) return { score: 80, label: `exam in ${daysUntil} days` };
  if (daysUntil <= 14) return { score: 55, label: `exam in ${daysUntil} days` };
  if (daysUntil <= 21) return { score: 30, label: `exam in ${daysUntil} days` };
  return { score: 10, label: `exam in ${daysUntil} days` };
}

export function buildWorkItems(userId, today) {
  const subjects = new Map(
    db.prepare('SELECT * FROM subjects WHERE user_id = ?').all(userId).map((s) => [s.id, s])
  );
  const exams = db.prepare(
    `SELECT * FROM examinations WHERE user_id = ? AND exam_date >= ? ORDER BY exam_date ASC`
  ).all(userId, today);
  const nearestExamBySubject = new Map();
  for (const e of exams) {
    if (!e.subject_id) continue;
    if (!nearestExamBySubject.has(e.subject_id)) nearestExamBySubject.set(e.subject_id, e);
  }

  const items = [];

  // Pending tasks become work items
  const tasks = db.prepare(
    `SELECT t.* FROM tasks t WHERE t.user_id = ? AND t.status = 'pending'`
  ).all(userId);
  for (const t of tasks) {
    const subj = t.subject_id ? subjects.get(t.subject_id) : null;
    const exam = t.subject_id ? nearestExamBySubject.get(t.subject_id) : null;
    const dScore = dueScore(t.due_date, today);
    const eScore = examScore(exam ? daysBetween(today, exam.exam_date) : null);
    const urgency = Math.max(dScore.score, eScore.score);
    const difficulty = subj?.difficulty ?? 3;
    const understanding = subj?.understanding ?? 3;
    const importance = subj?.importance ?? 3;
    const priorityBonus = t.priority === 'high' ? 18 : t.priority === 'medium' ? 8 : 0;
    const score = urgency * 2 + importance * 7 + difficulty * 10 + (6 - understanding) * 11 + priorityBonus;
    const reasons = [];
    if (dScore.label) reasons.push(dScore.label);
    if (eScore.label) reasons.push(eScore.label);
    if (difficulty >= 4) reasons.push(`difficulty ${difficulty}/5`);
    if (understanding <= 2) reasons.push(`confidence ${understanding}/5`);
    if (t.priority === 'high') reasons.push('high priority');
    items.push({
      taskId: t.id, subjectId: t.subject_id, subjectName: subj?.name || 'General',
      title: t.title, remaining: Math.max(15, t.estimated_minutes), score,
      priority: t.priority, examDate: exam?.exam_date || t.due_date || '9999-12-31',
      reason: reasons.length ? reasons.join(' · ') : 'scheduled to keep your planner fresh',
    });
  }

  // Upcoming exams within 21 days create dedicated revision items
  for (const exam of exams) {
    const dUntil = daysBetween(today, exam.exam_date);
    if (dUntil > 21) continue;
    const subj = exam.subject_id ? subjects.get(exam.subject_id) : null;
    const difficulty = subj?.difficulty ?? 3;
    const understanding = subj?.understanding ?? 3;
    const importance = subj?.importance ?? 3;
    const eScore = examScore(dUntil);
    const score = eScore.score * 2 + importance * 7 + difficulty * 10 + (6 - understanding) * 11 + 10;
    const reasons = [eScore.label, `importance ${importance}/5`];
    if (difficulty >= 4) reasons.push(`difficulty ${difficulty}/5`);
    if (understanding <= 2) reasons.push(`confidence ${understanding}/5`);
    items.push({
      taskId: null, subjectId: exam.subject_id, subjectName: subj?.name || 'General',
      title: `Revise for ${exam.name}`, remaining: 120, score,
      priority: dUntil <= 7 ? 'high' : 'medium', examDate: exam.exam_date,
      reason: reasons.join(' · '),
    });
  }

  // Stable, deterministic ordering: score desc, then nearest date, then title.
  items.sort((a, b) => b.score - a.score || a.examDate.localeCompare(b.examDate) || a.title.localeCompare(b.title));
  return items;
}

// ---- Plan generation -----------------------------------------------------------
export function generatePlan(userId, startDate, days) {
  if (!isDate(startDate)) throw Object.assign(new Error('Invalid start date'), { status: 400, code: 'BAD_DATE' });
  days = Math.min(Math.max(1, Number(days) || 1), 14);

  const profile = db.prepare('SELECT daily_hours, preferred_time FROM profiles WHERE user_id = ?').get(userId) || { daily_hours: 2, preferred_time: 'evening' };
  const window_ = WINDOWS[profile.preferred_time] || WINDOWS.evening;
  const dailyMinutes = Math.min(Math.round(profile.daily_hours * 60), window_.end - window_.start, 240);

  const workQueue = buildWorkItems(userId, startDate);
  const weekDates = Array.from({ length: days }, (_, i) => addDays(startDate, i));

  db.exec('BEGIN');
  try {
    // Remove stale pending sessions in range; completed ones are preserved.
    for (const date of weekDates) {
      db.prepare(`DELETE FROM study_sessions WHERE user_id = ? AND session_date = ? AND status = 'pending'`).run(userId, date);
    }

    const created = [];
    for (const date of weekDates) {
      const busy = busyIntervalsForDate(userId, date);
      const free = subtractIntervals(window_, busy);

      const planId = newId();
      db.prepare(`INSERT INTO study_plans (id, user_id, plan_date) VALUES (?,?,?)
                  ON CONFLICT (user_id, plan_date) DO NOTHING`).run(planId, userId, date);
      const plan = db.prepare('SELECT id FROM study_plans WHERE user_id = ? AND plan_date = ?').get(userId, date);

      let budget = dailyMinutes;
      const usedToday = new Set();
      const recentSubjects = [];

      // Walk free slots chronologically, allocating highest-scoring work.
      for (const slot of free) {
        let cursor = slot.start;
        while (budget >= 15 && cursor + 20 <= slot.end) {
          // Pick the best item; avoid scheduling the same task twice per day while
          // other work remains (only revisit if nothing else is available).
          let pickIdx = workQueue.findIndex((it) => it.remaining >= 15 && !usedToday.has(it));
          if (pickIdx === -1) pickIdx = workQueue.findIndex((it) => it.remaining >= 15);
          if (pickIdx === -1) break;

          let item = workQueue[pickIdx];
          // Light subject-diversity rule: if the last two sessions were the same
          // subject, prefer the best-scoring different-subject item.
          if (recentSubjects.length >= 2 && recentSubjects.slice(-2).every((s) => s === item.subjectId)) {
            const alt = workQueue.find((it) => it.remaining >= 15 && it.subjectId !== item.subjectId);
            if (alt) item = alt;
          }

          const chunk = Math.max(15, Math.min(45, item.remaining, budget, slot.end - cursor));
          if (chunk < 15) break;

          const start = toHHMM(cursor), end = toHHMM(cursor + chunk);
          const priority = item.priority === 'high' ? 'high' : item.score >= 220 ? 'high' : item.score < 140 ? 'low' : 'medium';
          db.prepare(`INSERT INTO study_sessions
              (id, user_id, plan_id, task_id, subject_id, title, session_date, start_time, end_time, minutes, priority, reason, status)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'pending')`)
            .run(newId(), userId, plan.id, item.taskId, item.subjectId, item.title, date, start, end, chunk, priority, item.reason);

          created.push({ date, start, end, minutes: chunk, title: item.title, subject: item.subjectName, priority, reason: item.reason });
          item.remaining -= chunk;
          budget -= chunk;
          cursor += chunk + 10; // 10-minute break between sessions
          usedToday.add(item);
          recentSubjects.push(item.subjectId);
        }
        if (budget < 15) break;
      }
    }
    db.exec('COMMIT');
    return created;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ---- Study streak ---------------------------------------------------------------
export function studyStreak(userId, today) {
  const rows = db.prepare(`
    SELECT DISTINCT session_date AS d FROM study_sessions WHERE user_id = ? AND status = 'completed'
    UNION
    SELECT DISTINCT substr(created_at, 1, 10) AS d FROM focus_sessions WHERE user_id = ?
  `).all(userId, userId);
  const days = new Set(rows.map((r) => r.d));
  let streak = 0;
  let cursor = today;
  // Allow today to be missing without breaking the streak (day not over yet).
  if (!days.has(cursor)) cursor = addDays(cursor, -1);
  while (days.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

// ---- Achievement engine -----------------------------------------------------------
export function evaluateAchievements(userId) {
  const today = new Date().toISOString().slice(0, 10);
  const sessionsDone = db.prepare(`SELECT COUNT(*) c FROM study_sessions WHERE user_id = ? AND status = 'completed'`).get(userId).c
    + db.prepare(`SELECT COUNT(*) c FROM focus_sessions WHERE user_id = ?`).get(userId).c;
  const tasksDone = db.prepare(`SELECT COUNT(*) c FROM tasks WHERE user_id = ? AND status = 'done'`).get(userId).c;
  const focusMinutes = db.prepare(`SELECT COALESCE(SUM(minutes), 0) s FROM focus_sessions WHERE user_id = ?`).get(userId).s;
  const totalMinutes = db.prepare(`SELECT COALESCE(SUM(minutes), 0) s FROM study_sessions WHERE user_id = ? AND status = 'completed'`).get(userId).s
    + focusMinutes;
  const streak = studyStreak(userId, today);
  const examsReady = db.prepare(`SELECT COUNT(*) c FROM examinations WHERE user_id = ? AND prep_status = 'ready'`).get(userId).c;

  const metrics = { sessions_done: sessionsDone, tasks_done: tasksDone, focus_minutes: focusMinutes, streak, hours: Math.floor(totalMinutes / 60), exams_ready: examsReady };
  const defs = db.prepare('SELECT * FROM achievement_definitions').all();
  const earned = [];
  for (const def of defs) {
    if ((metrics[def.kind] ?? 0) >= def.threshold) {
      const res = db.prepare('INSERT OR IGNORE INTO user_achievements (user_id, achievement_id) VALUES (?,?)').run(userId, def.id);
      if (res.changes > 0) earned.push(def);
    }
  }
  return { earned, metrics };
}

export { isDate, isTime, addDays, daysBetween, weekdayOf };
