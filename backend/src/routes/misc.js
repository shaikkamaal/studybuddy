import { Router } from 'express';
import db, { newId } from '../db.js';
import { requireAuth, isDate, clampInt, trimTo, rateLimit, asyncHandler } from '../util.js';
import { aiConfigured, chatWithBuddy, aiNotConfigured } from '../gemini.js';
import { runAchievementCheck, syncReminders } from '../reminders.js';
import { studyStreak, addDays } from '../scheduler.js';

const router = Router();
router.use(requireAuth);
const today = () => new Date().toISOString().slice(0, 10);

// =========================================================== FOCUS =========
router.post('/focus-sessions', (req, res) => {
  const b = req.body ?? {};
  const minutes = clampInt(b.minutes, 1, 180, 0);
  if (!minutes) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Focus minutes must be between 1 and 180.' } });
  const subjectId = b.subject_id && db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(b.subject_id, req.userId) ? b.subject_id : null;
  const id = newId();
  db.prepare('INSERT INTO focus_sessions (id, user_id, subject_id, label, minutes) VALUES (?,?,?,?,?)')
    .run(id, req.userId, subjectId, trimTo(b.label, 120), minutes);
  const earned = runAchievementCheck(req.userId);
  res.status(201).json({ id, achievements: earned });
});
router.get('/focus-sessions/summary', (req, res) => {
  const t = today();
  const weekAgo = addDays(t, -6);
  const agg = (from, to) => db.prepare(`SELECT COALESCE(SUM(minutes),0) minutes, COUNT(*) count FROM focus_sessions WHERE user_id = ? AND substr(created_at,1,10) BETWEEN ? AND ?`).get(req.userId, from, to);
  const all = db.prepare('SELECT COALESCE(SUM(minutes),0) minutes, COUNT(*) count FROM focus_sessions WHERE user_id = ?').get(req.userId);
  res.json({ today: agg(t, t), week: agg(weekAgo, t), total: all });
});
router.get('/focus-sessions/recent', (req, res) => {
  res.json(db.prepare(`
    SELECT f.*, sub.name AS subject_name, sub.color AS subject_color FROM focus_sessions f
    LEFT JOIN subjects sub ON sub.id = f.subject_id WHERE f.user_id = ?
    ORDER BY f.created_at DESC LIMIT 10`).all(req.userId));
});

// ====================================================== NOTIFICATIONS ======
router.get('/notifications', (req, res) => {
  syncReminders(req.userId);
  res.json(db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY read ASC, created_at DESC LIMIT 60').all(req.userId));
});
router.get('/notifications/unread-count', (req, res) => {
  res.json({ count: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(req.userId).c });
});
router.post('/notifications/read-all', (req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.userId);
  res.json({ ok: true });
});
router.post('/notifications/:id/read', (req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.userId);
  res.json({ ok: true });
});
router.delete('/notifications/:id', (req, res) => {
  db.prepare('DELETE FROM notifications WHERE id = ? AND user_id = ?').run(req.params.id, req.userId);
  res.json({ ok: true });
});

// ============================================================ CHAT =========
router.get('/chat/conversations', (req, res) => {
  res.json(db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = c.id) AS message_count,
      (SELECT content FROM chat_messages m WHERE m.conversation_id = c.id ORDER BY created_at DESC, rowid DESC LIMIT 1) AS last_message
    FROM chat_conversations c WHERE c.user_id = ? ORDER BY c.updated_at DESC LIMIT 50`).all(req.userId));
});
router.get('/chat/conversations/:id/messages', (req, res) => {
  const conv = db.prepare('SELECT * FROM chat_conversations WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!conv) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Conversation not found.' } });
  const messages = db.prepare('SELECT id, role, content, created_at FROM chat_messages WHERE conversation_id = ? ORDER BY created_at, rowid').all(conv.id);
  res.json({ conversation: conv, messages });
});
router.delete('/chat/conversations/:id', (req, res) => {
  const r = db.prepare('DELETE FROM chat_conversations WHERE id = ? AND user_id = ?').run(req.params.id, req.userId);
  if (r.changes === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Conversation not found.' } });
  res.json({ ok: true });
});
router.post('/chat/messages', rateLimit({ windowMs: 15 * 60 * 1000, max: 40 }), asyncHandler(async (req, res) => {
  const content = trimTo(req.body?.content, 2000);
  if (!content) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Please type a message.' } });

  // Load or create the conversation (scoped to this student).
  let conv = null;
  if (req.body?.conversation_id) {
    conv = db.prepare('SELECT * FROM chat_conversations WHERE id = ? AND user_id = ?').get(req.body.conversation_id, req.userId);
    if (!conv) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Conversation not found.' } });
  }
  if (!conv) {
    const id = newId();
    db.prepare('INSERT INTO chat_conversations (id, user_id, title) VALUES (?,?,?)').run(id, req.userId, content.slice(0, 60));
    conv = db.prepare('SELECT * FROM chat_conversations WHERE id = ?').get(id);
  }

  db.prepare('INSERT INTO chat_messages (id, conversation_id, role, content) VALUES (?,?,?,?)').run(newId(), conv.id, 'user', content);

  if (!aiConfigured()) {
    return res.status(503).json({
      conversationId: conv.id,
      error: {
        code: 'AI_NOT_CONFIGURED',
        message: 'Buddy AI is not configured on this server. Ask the site owner to set GEMINI_API_KEY — meanwhile, the AI Planner, tasks and analytics all work fully offline. Your message was saved.',
      },
    });
  }

  const history = db.prepare('SELECT role, content FROM chat_messages WHERE conversation_id = ? ORDER BY created_at, rowid').all(conv.id).slice(-20);
  let reply;
  try {
    reply = await chatWithBuddy(db, req.userId, history);
  } catch (err) {
    if (err.code === 'AI_NOT_CONFIGURED') throw aiNotConfigured();
    err.status = err.status || 502;
    throw err;
  }
  db.prepare('INSERT INTO chat_messages (id, conversation_id, role, content) VALUES (?,?,?,?)').run(newId(), conv.id, 'assistant', reply);
  db.prepare(`UPDATE chat_conversations SET updated_at = datetime('now') WHERE id = ?`).run(conv.id);
  const messages = db.prepare('SELECT id, role, content, created_at FROM chat_messages WHERE conversation_id = ? ORDER BY created_at, rowid').all(conv.id);
  res.status(201).json({ conversationId: conv.id, reply, messages });
}));

// ====================================================== ACHIEVEMENTS =======
router.get('/achievements', (req, res) => {
  const defs = db.prepare('SELECT * FROM achievement_definitions').all();
  const earnedRows = db.prepare('SELECT achievement_id, earned_at FROM user_achievements WHERE user_id = ?').all(req.userId);
  const earnedMap = new Map(earnedRows.map((r) => [r.achievement_id, r.earned_at]));
  res.json(defs.map((d) => ({ ...d, earned: earnedMap.has(d.id), earned_at: earnedMap.get(d.id) || null })));
});
router.post('/achievements/check', (req, res) => {
  const earned = runAchievementCheck(req.userId);
  res.json({ earned });
});

// ======================================================== ANALYTICS ========
router.get('/analytics/overview', (req, res) => {
  const t = today();

  // Daily minutes (study + focus) for the last 30 days
  const studyByDay = db.prepare(`SELECT session_date d, SUM(minutes) m FROM study_sessions WHERE user_id = ? AND status='completed' AND session_date >= ? GROUP BY session_date`).all(req.userId, addDays(t, -29));
  const focusByDay = db.prepare(`SELECT substr(created_at,1,10) d, SUM(minutes) m FROM focus_sessions WHERE user_id = ? AND substr(created_at,1,10) >= ? GROUP BY substr(created_at,1,10)`).all(req.userId, addDays(t, -29));
  const dayMap = new Map();
  for (const r of studyByDay) dayMap.set(r.d, (dayMap.get(r.d) || 0) + r.m);
  for (const r of focusByDay) dayMap.set(r.d, (dayMap.get(r.d) || 0) + r.m);
  const daily = Array.from({ length: 30 }, (_, i) => {
    const date = addDays(t, i - 29);
    return { date, minutes: dayMap.get(date) || 0 };
  });

  // Weekly totals for the last 10 weeks (Mon-anchored labels)
  const weekly = [];
  for (let w = 9; w >= 0; w--) {
    const weekStart = addDays(t, -(w * 7 + 6));
    const weekEnd = addDays(t, -w * 7);
    const study = db.prepare(`SELECT COALESCE(SUM(minutes),0) s FROM study_sessions WHERE user_id = ? AND status='completed' AND session_date BETWEEN ? AND ?`).get(req.userId, weekStart, weekEnd).s;
    const focus = db.prepare(`SELECT COALESCE(SUM(minutes),0) s FROM focus_sessions WHERE user_id = ? AND substr(created_at,1,10) BETWEEN ? AND ?`).get(req.userId, weekStart, weekEnd).s;
    weekly.push({ label: `W${10 - w}`, start: weekStart, minutes: study + focus });
  }

  // Subject-wise distribution (study + focus)
  const subjectWise = db.prepare(`
    SELECT COALESCE(sub.name, 'General') AS name, COALESCE(sub.color, '#9AA7C7') AS color, SUM(x.minutes) AS minutes FROM (
      SELECT subject_id, minutes FROM study_sessions WHERE user_id = ? AND status = 'completed' AND subject_id IS NOT NULL
      UNION ALL
      SELECT subject_id, minutes FROM focus_sessions WHERE user_id = ? AND subject_id IS NOT NULL
    ) x LEFT JOIN subjects sub ON sub.id = x.subject_id GROUP BY x.subject_id ORDER BY minutes DESC LIMIT 8`).all(req.userId, req.userId);

  const totals = {
    study_minutes: db.prepare(`SELECT COALESCE(SUM(minutes),0) s FROM study_sessions WHERE user_id = ? AND status='completed'`).get(req.userId).s,
    focus_minutes: db.prepare(`SELECT COALESCE(SUM(minutes),0) s FROM focus_sessions WHERE user_id = ?`).get(req.userId).s,
    sessions_completed: db.prepare(`SELECT COUNT(*) c FROM study_sessions WHERE user_id = ? AND status='completed'`).get(req.userId).c,
    tasks_done: db.prepare(`SELECT COUNT(*) c FROM tasks WHERE user_id = ? AND status='done'`).get(req.userId).c,
    tasks_pending: db.prepare(`SELECT COUNT(*) c FROM tasks WHERE user_id = ? AND status='pending'`).get(req.userId).c,
    active_days_30: daily.filter((d) => d.minutes > 0).length,
    streak: studyStreak(req.userId, t),
    week_minutes: daily.slice(-7).reduce((a, b) => a + b.minutes, 0),
    month_minutes: daily.reduce((a, b) => a + b.minutes, 0),
  };
  totals.total_minutes = totals.study_minutes + totals.focus_minutes;
  totals.completion_rate = (totals.tasks_done + totals.tasks_pending) === 0 ? 0
    : Math.round((totals.tasks_done / (totals.tasks_done + totals.tasks_pending)) * 100);

  // Deterministic, data-grounded recommendations
  const recs = [];
  const examsSoon = db.prepare(`SELECT e.id, e.name, e.exam_date, e.prep_status, COALESCE(s.name,'') AS subject FROM examinations e LEFT JOIN subjects s ON s.id = e.subject_id WHERE e.user_id = ? AND e.exam_date >= ? AND e.exam_date <= ? AND e.prep_status != 'ready' ORDER BY e.exam_date LIMIT 2`).all(req.userId, t, addDays(t, 14));
  for (const e of examsSoon) {
    const d = Math.round((new Date(`${e.exam_date}T00:00:00Z`) - new Date(`${t}T00:00:00Z`)) / 86400000);
    recs.push(`“${e.name}” is in ${d} day${d === 1 ? '' : 's'} and prep is “${e.prep_status.replace('_', ' ')}”. Block two 45-minute revision sessions for ${e.subject || 'it'} this week.`);
  }
  const lowConf = db.prepare(`SELECT name, understanding FROM subjects WHERE user_id = ? AND understanding <= 2 ORDER BY understanding ASC, difficulty DESC LIMIT 2`).all(req.userId);
  for (const s of lowConf) recs.push(`You rated your understanding of ${s.name} at ${s.understanding}/5 — schedule short, frequent sessions (25–45 min) and test yourself actively.`);
  const overdue = db.prepare(`SELECT COUNT(*) c FROM tasks WHERE user_id = ? AND status='pending' AND due_date < ?`).get(req.userId, t).c;
  if (overdue > 0) recs.push(`${overdue} overdue task${overdue > 1 ? 's' : ''} on your plate. Pick the smallest and finish it today — clearing overdue work compounds.`);
  if (totals.streak === 0) recs.push('Study streak broken? One 25-minute session today restarts it. Momentum over perfection.');
  else if (totals.streak >= 7) recs.push(`${totals.streak}-day streak — protect it with tomorrow’s plan generated tonight.`);
  if (totals.week_minutes < 120) recs.push('Under 2 focused hours this week. Generate a plan in the AI Planner sized to your availability — consistency beats cramming.');
  if (recs.length === 0) recs.push('Solid workload balance. Keep your sessions spaced and review completed subjects weekly to lock them in.');

  res.json({ daily, weekly, subjectWise, totals, recommendations: recs.slice(0, 5) });
});

export default router;
