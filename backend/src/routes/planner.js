import { Router } from 'express';
import db, { newId } from '../db.js';
import { requireAuth, isDate, isTime, clampInt, trimTo, asyncHandler, nowIso } from '../util.js';
import { generatePlan, busyIntervalsForDate, toMinutes, toHHMM, addDays } from '../scheduler.js';
import { runAchievementCheck, notify, syncReminders } from '../reminders.js';

const router = Router();
router.use(requireAuth);
const today = () => new Date().toISOString().slice(0, 10);

const sessionWithSubject = (id, userId) => db.prepare(`
  SELECT s.*, sub.name AS subject_name, sub.color AS subject_color FROM study_sessions s
  LEFT JOIN subjects sub ON sub.id = s.subject_id WHERE s.id = ? AND s.user_id = ?`).get(id, userId);

// List plans + sessions for a date range
router.get('/plans', (req, res) => {
  const start = isDate(req.query.start) ? req.query.start : today();
  const days = clampInt(req.query.days, 1, 14, 7);
  const end = addDays(start, days - 1);
  const rows = db.prepare(`
    SELECT s.*, sub.name AS subject_name, sub.color AS subject_color FROM study_sessions s
    LEFT JOIN subjects sub ON sub.id = s.subject_id
    WHERE s.user_id = ? AND s.session_date BETWEEN ? AND ?
    ORDER BY s.session_date, s.start_time`).all(req.userId, start, end);
  const byDate = {};
  for (let i = 0; i < days; i++) byDate[addDays(start, i)] = [];
  for (const r of rows) (byDate[r.session_date] ||= []).push(r);
  res.json({ start, days, dates: Object.entries(byDate).map(([date, sessions]) => ({ date, sessions })) });
});

// Generate (or regenerate) a plan. Existing *pending* sessions in the range are
// replaced; completed sessions are preserved. Replacement requires confirm=true.
router.post('/generate', asyncHandler(async (req, res) => {
  const b = req.body ?? {};
  const start = isDate(b.start) ? b.start : today();
  const days = clampInt(b.days, 1, 14, 1);
  const end = addDays(start, days - 1);

  const pending = db.prepare(`SELECT COUNT(*) c FROM study_sessions WHERE user_id = ? AND session_date BETWEEN ? AND ? AND status = 'pending'`).get(req.userId, start, end).c;
  if (pending > 0 && !b.confirm) {
    return res.status(409).json({
      error: { code: 'PLAN_EXISTS', message: `There ${pending === 1 ? 'is' : 'are'} ${pending} pending session(s) in this range. Completed sessions are always kept — confirm to regenerate the pending ones.` },
      pending,
    });
  }

  const created = generatePlan(req.userId, start, days);
  const profile = db.prepare('SELECT notify_plan FROM profiles WHERE user_id = ?').get(req.userId);
  if (profile?.notify_plan !== 0) {
    notify(req.userId, {
      type: 'plan',
      title: created.length ? `Your ${days > 1 ? `${days}-day` : 'daily'} plan is ready` : 'Plan generated — nothing to schedule yet',
      body: created.length ? `${created.length} session(s) scheduled around your classes. Review them in the AI Planner.` : 'Add subjects and tasks (or upcoming exams) and I will fill your plan with focused sessions.',
      dedupeKey: `plan:${start}:${days}:${Date.now()}`,
    });
  }
  syncReminders(req.userId);
  res.status(201).json({ created: created.length, sessions: created });
}));

// Manual session add (validated against classes and other sessions)
router.post('/sessions', (req, res) => {
  const b = req.body ?? {};
  const title = trimTo(b.title, 140);
  if (!title) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Please give the session a title.' } });
  if (!isDate(b.session_date)) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Invalid date.' } });
  if (!isTime(b.start_time) || !isTime(b.end_time) || b.start_time >= b.end_time) {
    return res.status(400).json({ error: { code: 'VALIDATION', message: 'Times must be HH:MM with start before end.' } });
  }
  const conflictWithClass = busyIntervalsForDate(req.userId, b.session_date)
    .find((c) => toMinutes(b.start_time) < c.end && c.start < toMinutes(b.end_time));
  if (conflictWithClass) {
    return res.status(409).json({ error: { code: 'CLASS_CLASH', message: `That time overlaps your class "${conflictWithClass.title}". Pick another slot.` } });
  }
  const clash = db.prepare(`SELECT 1 FROM study_sessions WHERE user_id = ? AND session_date = ? AND status != 'skipped' AND start_time < ? AND ? < end_time`)
    .get(req.userId, b.session_date, b.end_time, b.start_time);
  if (clash) return res.status(409).json({ error: { code: 'SESSION_CLASH', message: 'That overlaps another study session.' } });

  const minutes = toMinutes(b.end_time) - toMinutes(b.start_time);
  const subjectId = b.subject_id && db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(b.subject_id, req.userId) ? b.subject_id : null;
  const priority = ['low', 'medium', 'high'].includes(b.priority) ? b.priority : 'medium';
  const id = newId();
  db.prepare(`INSERT INTO study_sessions (id, user_id, task_id, subject_id, title, session_date, start_time, end_time, minutes, priority, reason, status)
              VALUES (?,?,?,?,?,?,?,?,?,?,?, 'pending')`)
    .run(id, req.userId, b.task_id || null, subjectId, title, b.session_date, b.start_time, b.end_time, minutes, priority, 'Added manually');
  res.status(201).json(sessionWithSubject(id, req.userId));
});

// Edit times / date / title (duration edit)
router.patch('/sessions/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM study_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!s) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Session not found.' } });
  if (s.status === 'completed') return res.status(400).json({ error: { code: 'LOCKED', message: 'Completed sessions cannot be edited.' } });

  const date = isDate(req.body?.session_date) ? req.body.session_date : s.session_date;
  let start = isTime(req.body?.start_time) ? req.body.start_time : s.start_time;
  let end = isTime(req.body?.end_time) ? req.body.end_time : s.end_time;
  // If only minutes is provided, adjust the end time from the start.
  if (req.body?.minutes !== undefined && !req.body?.end_time) {
    const mins = clampInt(req.body.minutes, 15, 240, s.minutes);
    end = toHHMM(Math.min(toMinutes(start) + mins, 23 * 60 + 59));
  }
  if (start >= end) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Start time must be before end time.' } });

  const conflictWithClass = busyIntervalsForDate(req.userId, date)
    .find((c) => toMinutes(start) < c.end && c.start < toMinutes(end));
  if (conflictWithClass) return res.status(409).json({ error: { code: 'CLASS_CLASH', message: `That time overlaps your class "${conflictWithClass.title}".` } });
  const clash = db.prepare(`SELECT 1 FROM study_sessions WHERE user_id = ? AND session_date = ? AND id != ? AND status != 'skipped' AND start_time < ? AND ? < end_time`)
    .get(req.userId, date, s.id, end, start);
  if (clash) return res.status(409).json({ error: { code: 'SESSION_CLASH', message: 'That overlaps another study session.' } });

  const title = req.body?.title !== undefined ? trimTo(req.body.title, 140) : s.title;
  const priority = ['low', 'medium', 'high'].includes(req.body?.priority) ? req.body.priority : s.priority;
  db.prepare('UPDATE study_sessions SET title=?, session_date=?, start_time=?, end_time=?, minutes=?, priority=?, updated_at=? WHERE id=?')
    .run(title, date, start, end, toMinutes(end) - toMinutes(start), priority, nowIso(), s.id);
  res.json(sessionWithSubject(s.id, req.userId));
});

router.delete('/sessions/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM study_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!s) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Session not found.' } });
  if (s.status === 'completed') return res.status(400).json({ error: { code: 'LOCKED', message: 'Completed sessions are kept for your progress history.' } });
  db.prepare('DELETE FROM study_sessions WHERE id = ?').run(s.id);
  res.json({ ok: true });
});

router.post('/sessions/:id/complete', (req, res) => {
  const s = db.prepare('SELECT * FROM study_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!s) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Session not found.' } });
  db.prepare(`UPDATE study_sessions SET status = 'completed', updated_at = ? WHERE id = ?`).run(nowIso(), s.id);
  const earned = runAchievementCheck(req.userId);
  res.json({ session: sessionWithSubject(s.id, req.userId), achievements: earned });
});

router.post('/sessions/:id/skip', (req, res) => {
  const s = db.prepare('SELECT * FROM study_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!s) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Session not found.' } });
  db.prepare(`UPDATE study_sessions SET status = 'skipped', updated_at = ? WHERE id = ?`).run(nowIso(), s.id);
  res.json({ session: sessionWithSubject(s.id, req.userId) });
});

export default router;
