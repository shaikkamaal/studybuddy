// Reminder synthesis + achievement notification helper.
// There is no external cron in the sandbox/preview, so reminders are derived
// on-demand (idempotently, via UNIQUE(user_id, dedupe_key)) whenever the
// dashboard or notifications feed is loaded — and whenever events occur.
import db, { newId } from './db.js';
import { evaluateAchievements } from './scheduler.js';

const todayStr = () => new Date().toISOString().slice(0, 10);
const addDaysStr = (d, n) => {
  const dt = new Date(`${d}T00:00:00Z`);
  return new Date(dt.getTime() + n * 86400000).toISOString().slice(0, 10);
};

export function notify(userId, { type = 'info', title, body = '', dedupeKey = null }) {
  try {
    db.prepare(`INSERT INTO notifications (id, user_id, type, title, body, dedupe_key)
                VALUES (?,?,?,?,?,?)`).run(newId(), userId, type, title, body, dedupeKey);
    return true;
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return false; // already notified
    throw e;
  }
}

export function syncReminders(userId) {
  const profile = db.prepare('SELECT notify_exam, notify_task FROM profiles WHERE user_id = ?').get(userId);
  const today = todayStr();

  if (!profile || profile.notify_exam !== 0) {
    const imminent = db.prepare(
      `SELECT e.id, e.name, e.exam_date, COALESCE(s.name, '') AS subject
       FROM examinations e LEFT JOIN subjects s ON s.id = e.subject_id
       WHERE e.user_id = ? AND e.prep_status != 'ready' AND e.exam_date >= ? AND e.exam_date <= ?`
    ).all(userId, today, addDaysStr(today, 3));
    for (const e of imminent) {
      const days = Math.round((new Date(e.exam_date) - new Date(today)) / 86400000);
      notify(userId, {
        type: 'exam',
        title: `Exam in ${days === 0 ? 'less than a day' : days + ' day' + (days > 1 ? 's' : '')}: ${e.name}`,
        body: e.subject ? `Subject: ${e.subject}. Open the AI Planner for a focused revision schedule.` : 'Open the AI Planner for a focused revision schedule.',
        dedupeKey: `exam:${e.id}:${e.exam_date}`,
      });
    }
  }

  if (!profile || profile.notify_task !== 0) {
    const dueSoon = db.prepare(
      `SELECT id, title, due_date FROM tasks
       WHERE user_id = ? AND status = 'pending' AND due_date IS NOT NULL AND due_date <= ?`
    ).all(userId, addDaysStr(today, 1));
    for (const t of dueSoon) {
      const overdue = t.due_date < today;
      notify(userId, {
        type: 'task',
        title: overdue ? `Overdue: ${t.title}` : `Due soon: ${t.title}`,
        body: overdue ? `This was due on ${t.due_date}. Reschedule it in the Tasks page.` : `Due on ${t.due_date}.`,
        dedupeKey: `task:${t.id}:${t.due_date}`,
      });
    }
  }
}

// Run the achievement engine and fire notifications for newly-earned badges.
export function runAchievementCheck(userId) {
  const profile = db.prepare('SELECT notify_achievement FROM profiles WHERE user_id = ?').get(userId);
  const { earned } = evaluateAchievements(userId);
  if (profile?.notify_achievement !== 0) {
    for (const def of earned) {
      notify(userId, { type: 'achievement', title: `Achievement unlocked: ${def.title}`, body: def.description, dedupeKey: `ach:${def.code}` });
    }
  }
  return earned;
}
