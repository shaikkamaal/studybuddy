import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import db, { newId, DATA_DIR } from '../db.js';
import {
  requireAuth, isDate, isTime, isUUID, trimTo, clampInt, asyncHandler, nowIso,
} from '../util.js';
import { busyIntervalsForDate, studyStreak, weekdayOf, addDays } from '../scheduler.js';
import { syncReminders, notify, runAchievementCheck } from '../reminders.js';
import { extractTimetableDraft, aiConfigured } from '../gemini.js';

const router = Router();
router.use(requireAuth);

const today = () => new Date().toISOString().slice(0, 10);
const HEX = /^#[0-9a-fA-F]{6}$/;

// ============================================================ PROFILE =======
router.get('/profile', (req, res) => {
  const user = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(req.userId);
  const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.userId);
  res.json({ user, profile });
});

router.put('/profile', asyncHandler(async (req, res) => {
  const b = req.body ?? {};
  const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.userId);
  const name = b.name !== undefined ? trimTo(b.name, 80) : null;
  if (name !== null && name.length < 2) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Name must be at least 2 characters.' } });

  const dailyHours = b.daily_hours !== undefined ? Number(b.daily_hours) : profile.daily_hours;
  if (!(dailyHours >= 0.5 && dailyHours <= 16)) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Daily study hours must be between 0.5 and 16.' } });

  const preferred = b.preferred_time !== undefined ? trimTo(b.preferred_time, 20) : profile.preferred_time;
  if (!['morning', 'afternoon', 'evening', 'night'].includes(preferred)) {
    return res.status(400).json({ error: { code: 'VALIDATION', message: 'Preferred study time must be morning, afternoon, evening or night.' } });
  }

  const fields = {
    college: b.college !== undefined ? trimTo(b.college, 160) : profile.college,
    degree: b.degree !== undefined ? trimTo(b.degree, 160) : profile.degree,
    year: b.year !== undefined ? trimTo(b.year, 40) : profile.year,
    semester: b.semester !== undefined ? trimTo(b.semester, 40) : profile.semester,
    daily_hours: dailyHours,
    preferred_time: preferred,
    onboarding_completed: b.onboarding_completed !== undefined ? (b.onboarding_completed ? 1 : 0) : profile.onboarding_completed,
  };

  if (name) db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').run(name, nowIso(), req.userId);
  db.prepare(`UPDATE profiles SET college=?, degree=?, year=?, semester=?, daily_hours=?, preferred_time=?, onboarding_completed=?, updated_at=?
              WHERE user_id=?`).run(fields.college, fields.degree, fields.year, fields.semester, fields.daily_hours,
                                    fields.preferred_time, fields.onboarding_completed, nowIso(), req.userId);

  const user = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(req.userId);
  res.json({ user, profile: db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.userId) });
}));

router.put('/settings', (req, res) => {
  const b = req.body ?? {};
  const p = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.userId);
  const focus = clampInt(b.focus_minutes, 5, 180, p.focus_minutes);
  const shortB = clampInt(b.short_break_minutes, 1, 60, p.short_break_minutes);
  const longB = clampInt(b.long_break_minutes, 1, 90, p.long_break_minutes);
  const flag = (v, fallback) => (v === undefined ? fallback : v ? 1 : 0);
  db.prepare(`UPDATE profiles SET focus_minutes=?, short_break_minutes=?, long_break_minutes=?,
              notify_exam=?, notify_task=?, notify_plan=?, notify_achievement=?, updated_at=? WHERE user_id=?`)
    .run(focus, shortB, longB,
         flag(b.notify_exam, p.notify_exam), flag(b.notify_task, p.notify_task),
         flag(b.notify_plan, p.notify_plan), flag(b.notify_achievement, p.notify_achievement),
         nowIso(), req.userId);
  res.json({ profile: db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.userId) });
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const avatarUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024 } });
// Wrap multer so file-size/type problems return clean 4xx messages instead of a 500.
const uploadSingle = (mw, field) => (req, res, next) => mw.single(field)(req, res, (err) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: { code: 'FILE_TOO_LARGE', message: field === 'file' && req.path.includes('avatar') ? 'That image is over 3 MB. Please choose a smaller one.' : 'That file is over 10 MB. Please compress it or take a smaller photo.' } });
  }
  return res.status(400).json({ error: { code: 'UPLOAD_ERROR', message: `Upload failed: ${err.message}` } });
});
const uploadsDir = () => { const d = path.join(DATA_DIR, 'uploads'); fs.mkdirSync(d, { recursive: true }); return d; };

router.post('/profile/avatar', uploadSingle(avatarUpload, 'file'), asyncHandler(async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Please choose an image file.' } });
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)) {
    return res.status(400).json({ error: { code: 'VALIDATION', message: 'Avatar must be a PNG, JPEG, WebP or GIF image.' } });
  }
  const stored = `${newId()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60)}`;
  fs.writeFileSync(path.join(uploadsDir(), stored), file.buffer);
  const id = newId();
  db.prepare('INSERT INTO uploaded_files (id, user_id, kind, original_name, stored_name, mime, size) VALUES (?,?,?,?,?,?,?)')
    .run(id, req.userId, 'avatar', trimTo(file.originalname, 200), stored, file.mimetype, file.size);
  db.prepare('UPDATE profiles SET avatar_file_id = ?, updated_at = ? WHERE user_id = ?').run(id, nowIso(), req.userId);
  res.status(201).json({ avatar_file_id: id });
}));

router.get('/uploads/:id', (req, res) => {
  const file = db.prepare('SELECT * FROM uploaded_files WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!file) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'File not found.' } });
  res.setHeader('Content-Type', file.mime || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  fs.createReadStream(path.join(DATA_DIR, 'uploads', file.stored_name)).pipe(res);
});

// ========================================================= DASHBOARD =======
router.get('/dashboard', (req, res) => {
  syncReminders(req.userId);
  const t = today();
  const user = db.prepare('SELECT name FROM users WHERE id = ?').get(req.userId);

  const planToday = db.prepare(`
    SELECT s.*, sub.name AS subject_name, sub.color AS subject_color FROM study_sessions s
    LEFT JOIN subjects sub ON sub.id = s.subject_id
    WHERE s.user_id = ? AND s.session_date = ? ORDER BY s.start_time`).all(req.userId, t);
  const nextExams = db.prepare(`
    SELECT e.*, sub.name AS subject_name FROM examinations e
    LEFT JOIN subjects sub ON sub.id = e.subject_id
    WHERE e.user_id = ? AND e.exam_date >= ? ORDER BY e.exam_date LIMIT 4`).all(req.userId, t)
    .map((e) => ({ ...e, days_remaining: Math.round((new Date(`${e.exam_date}T00:00:00Z`) - new Date(`${t}T00:00:00Z`)) / 86400000) }));
  const pendingTasks = db.prepare(`
    SELECT t.*, sub.name AS subject_name, sub.color AS subject_color FROM tasks t
    LEFT JOIN subjects sub ON sub.id = t.subject_id
    WHERE t.user_id = ? AND t.status = 'pending'
    ORDER BY (t.due_date IS NULL), t.due_date ASC, CASE t.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END
    LIMIT 5`).all(req.userId);

  const weekAgo = addDays(t, -6);
  const studiedMinutes = db.prepare(`SELECT COALESCE(SUM(minutes),0) s FROM study_sessions WHERE user_id = ? AND status='completed' AND session_date BETWEEN ? AND ?`).get(req.userId, weekAgo, t).s
    + db.prepare(`SELECT COALESCE(SUM(minutes),0) s FROM focus_sessions WHERE user_id = ? AND substr(created_at,1,10) BETWEEN ? AND ?`).get(req.userId, weekAgo, t).s;
  const sessionsDone = db.prepare(`SELECT COUNT(*) c FROM study_sessions WHERE user_id = ? AND status='completed' AND session_date BETWEEN ? AND ?`).get(req.userId, weekAgo, t).c;
  const tasksDoneWeek = db.prepare(`SELECT COUNT(*) c FROM tasks WHERE user_id = ? AND status='done' AND substr(completed_at,1,10) BETWEEN ? AND ?`).get(req.userId, weekAgo, t).c;
  const totalTasks = db.prepare(`SELECT COUNT(*) c FROM tasks WHERE user_id = ?`).get(req.userId).c;
  const doneTasks = db.prepare(`SELECT COUNT(*) c FROM tasks WHERE user_id = ? AND status='done'`).get(req.userId).c;
  const streak = studyStreak(req.userId, t);
  const unread = db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(req.userId).c;

  // Full class rows for today (with times as HH:MM)
  const weekday = weekdayOf(t);
  const classRows = db.prepare(`
    SELECT e.*, sub.name AS subject_name, sub.color AS subject_color FROM timetable_entries e
    LEFT JOIN subjects sub ON sub.id = e.subject_id
    WHERE e.user_id = ? AND (
      (e.recurrence = 'weekly' AND e.day_of_week = ?) OR (e.recurrence = 'once' AND e.once_date = ?)
    ) AND e.id NOT IN (SELECT entry_id FROM timetable_exceptions WHERE user_id = ? AND exception_date = ?)
    ORDER BY e.start_time`).all(req.userId, weekday, t, req.userId, t);

  // Buddy's contextual message — deterministic, based on real records.
  const overdue = db.prepare(`SELECT COUNT(*) c FROM tasks WHERE user_id = ? AND status='pending' AND due_date < ?`).get(req.userId, t).c;
  const urgentExam = nextExams[0] && nextExams[0].days_remaining <= 7 ? nextExams[0] : null;
  let buddy;
  if (urgentExam) buddy = `Your ${urgentExam.subject_name || urgentExam.name} exam is in ${urgentExam.days_remaining} day${urgentExam.days_remaining === 1 ? '' : 's'}. I've prioritised it in your plan — 25 focused minutes now beats an hour of worry later.`;
  else if (overdue > 0) buddy = `You have ${overdue} overdue task${overdue > 1 ? 's' : ''}. Knock out the smallest one first — momentum loves a win. Want me to re-plan today?`;
  else if (streak >= 3) buddy = `${streak} days in a row — your streak is warming up nicely. Keep the chain alive with one focused session today!`;
  else if (planToday.length > 0 && planToday.every((s) => s.status === 'completed')) buddy = `Everything on today's plan is done. Outstanding work — your future self says thanks!`;
  else if (planToday.length > 0) buddy = `You have ${planToday.filter((s) => s.status === 'pending').length} session(s) left on today's plan. One at a time — you've got this!`;
  else buddy = `No plan for today yet. Head to the AI Planner and I'll build you a schedule that fits around your classes.`;

  res.json({
    user: { name: user.name },
    date: t,
    classes: classRows,
    plan: planToday,
    exams: nextExams,
    tasks: pendingTasks,
    stats: {
      studied_minutes_week: studiedMinutes,
      sessions_completed_week: sessionsDone,
      tasks_completed_week: tasksDoneWeek,
      tasks_done_total: doneTasks,
      tasks_total: totalTasks,
      streak,
    },
    buddy,
    unread_notifications: unread,
  });
});

// ========================================================== SUBJECTS =======
const validateSubject = (b) => {
  const name = trimTo(b.name, 80);
  if (!name) return { error: 'Please enter a subject name.' };
  const out = {
    name,
    code: trimTo(b.code, 40),
    description: trimTo(b.description, 500),
    importance: clampInt(b.importance, 1, 5, 3),
    difficulty: clampInt(b.difficulty, 1, 5, 3),
    understanding: clampInt(b.understanding, 1, 5, 3),
    color: HEX.test(b.color || '') ? b.color : '#5B8DEF',
  };
  return { out };
};

router.get('/subjects', (req, res) => {
  res.json(db.prepare('SELECT * FROM subjects WHERE user_id = ? ORDER BY name').all(req.userId));
});
router.post('/subjects', (req, res) => {
  const v = validateSubject(req.body ?? {});
  if (v.error) return res.status(400).json({ error: { code: 'VALIDATION', message: v.error } });
  const id = newId();
  db.prepare('INSERT INTO subjects (id, user_id, name, code, description, importance, difficulty, understanding, color) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, req.userId, v.out.name, v.out.code, v.out.description, v.out.importance, v.out.difficulty, v.out.understanding, v.out.color);
  res.status(201).json(db.prepare('SELECT * FROM subjects WHERE id = ?').get(id));
});
router.put('/subjects/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM subjects WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Subject not found.' } });
  const v = validateSubject({ ...existing, ...req.body });
  if (v.error) return res.status(400).json({ error: { code: 'VALIDATION', message: v.error } });
  db.prepare('UPDATE subjects SET name=?, code=?, description=?, importance=?, difficulty=?, understanding=?, color=?, updated_at=? WHERE id=?')
    .run(v.out.name, v.out.code, v.out.description, v.out.importance, v.out.difficulty, v.out.understanding, v.out.color, nowIso(), existing.id);
  res.json(db.prepare('SELECT * FROM subjects WHERE id = ?').get(existing.id));
});
router.delete('/subjects/:id', (req, res) => {
  const r = db.prepare('DELETE FROM subjects WHERE id = ? AND user_id = ?').run(req.params.id, req.userId);
  if (r.changes === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Subject not found.' } });
  res.json({ ok: true });
});

// ======================================================== EXAMINATIONS =====
const EXAM_TYPES = ['exam', 'test', 'quiz', 'midterm', 'final', 'practical', 'other'];
const PREP = ['not_started', 'in_progress', 'almost_ready', 'ready'];

router.get('/examinations', (req, res) => {
  res.json(db.prepare(`
    SELECT e.*, sub.name AS subject_name, sub.color AS subject_color FROM examinations e
    LEFT JOIN subjects sub ON sub.id = e.subject_id
    WHERE e.user_id = ? ORDER BY e.exam_date ASC`).all(req.userId));
});
router.post('/examinations', (req, res) => {
  const b = req.body ?? {};
  const v = validateExam(b, req.userId);
  if (v.error) return res.status(400).json({ error: { code: 'VALIDATION', message: v.error } });
  const id = newId();
  db.prepare('INSERT INTO examinations (id, user_id, subject_id, name, exam_date, exam_type, prep_status, notes) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, req.userId, v.out.subject_id, v.out.name, v.out.exam_date, v.out.exam_type, v.out.prep_status, v.out.notes);
  if (v.out.prep_status === 'ready') runAchievementCheck(req.userId);
  res.status(201).json(getExam(id, req.userId));
});
router.put('/examinations/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM examinations WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Examination not found.' } });
  const v = validateExam({ ...existing, ...req.body }, req.userId);
  if (v.error) return res.status(400).json({ error: { code: 'VALIDATION', message: v.error } });
  db.prepare('UPDATE examinations SET subject_id=?, name=?, exam_date=?, exam_type=?, prep_status=?, notes=?, updated_at=? WHERE id=?')
    .run(v.out.subject_id, v.out.name, v.out.exam_date, v.out.exam_type, v.out.prep_status, v.out.notes, nowIso(), existing.id);
  if (v.out.prep_status === 'ready') runAchievementCheck(req.userId);
  res.json(getExam(existing.id, req.userId));
});
router.delete('/examinations/:id', (req, res) => {
  const r = db.prepare('DELETE FROM examinations WHERE id = ? AND user_id = ?').run(req.params.id, req.userId);
  if (r.changes === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Examination not found.' } });
  res.json({ ok: true });
});
const getExam = (id, userId) => db.prepare(`
  SELECT e.*, sub.name AS subject_name, sub.color AS subject_color FROM examinations e
  LEFT JOIN subjects sub ON sub.id = e.subject_id WHERE e.id = ? AND e.user_id = ?`).get(id, userId);
function validateExam(b, userId) {
  const name = trimTo(b.name, 120);
  if (!name) return { error: 'Please enter an exam name.' };
  if (!isDate(b.exam_date)) return { error: 'Please enter a valid exam date (YYYY-MM-DD).' };
  const subjectId = b.subject_id ? String(b.subject_id) : null;
  if (subjectId && !isUUID(subjectId)) return { error: 'Invalid subject.' };
  const subject_id = subjectId ? (db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId) ? subjectId : null) : null;
  if (subjectId && !subject_id) return { error: 'That subject does not exist.' };
  const exam_type = EXAM_TYPES.includes(b.exam_type) ? b.exam_type : 'exam';
  const prep_status = PREP.includes(b.prep_status) ? b.prep_status : 'not_started';
  return { out: { name, subject_id, exam_date: b.exam_date, exam_type, prep_status, notes: trimTo(b.notes, 1000) } };
}

// ============================================================== TASKS ======
const CATEGORIES = ['assignment', 'revision', 'exam_prep', 'project', 'reading', 'personal'];
router.get('/tasks', (req, res) => {
  const where = ['t.user_id = ?'];
  const args = [req.userId];
  if (req.query.status && ['pending', 'done'].includes(req.query.status)) { where.push('t.status = ?'); args.push(req.query.status); }
  if (req.query.subject_id) { where.push('t.subject_id = ?'); args.push(req.query.subject_id); }
  if (req.query.priority && ['low', 'medium', 'high'].includes(req.query.priority)) { where.push('t.priority = ?'); args.push(req.query.priority); }
  if (req.query.category && CATEGORIES.includes(req.query.category)) { where.push('t.category = ?'); args.push(req.query.category); }
  if (req.query.overdue === '1') { where.push(`t.status = 'pending' AND t.due_date IS NOT NULL AND t.due_date < '${new Date().toISOString().slice(0, 10)}'`); }
  const order = req.query.sort === 'priority'
    ? `CASE t.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, (t.due_date IS NULL), t.due_date ASC`
    : req.query.sort === 'created'
      ? 't.created_at DESC'
      : '(t.due_date IS NULL), t.due_date ASC, CASE t.priority WHEN \'high\' THEN 0 WHEN \'medium\' THEN 1 ELSE 2 END';
  res.json(db.prepare(`
    SELECT t.*, sub.name AS subject_name, sub.color AS subject_color FROM tasks t
    LEFT JOIN subjects sub ON sub.id = t.subject_id
    WHERE ${where.join(' AND ')} ORDER BY ${order}`).all(...args));
});

const validateTaskFor = (userId, b) => {
  const title = trimTo(b.title, 160);
  if (!title) return { error: 'Please enter a task title.' };
  if (b.due_date && !isDate(b.due_date)) return { error: 'Due date must be a valid date (YYYY-MM-DD).' };
  const category = CATEGORIES.includes(b.category) ? b.category : 'assignment';
  const priority = ['low', 'medium', 'high'].includes(b.priority) ? b.priority : 'medium';
  const est = Number(b.estimated_minutes);
  const estimated_minutes = Number.isFinite(est) ? Math.min(600, Math.max(5, Math.round(est))) : 30;
  const subjectId = b.subject_id ? String(b.subject_id) : null;
  if (subjectId && !(isUUID(subjectId) && db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId))) {
    return { error: 'That subject does not exist.' };
  }
  return {
    out: {
      title, description: trimTo(b.description, 1000), category, priority, estimated_minutes,
      due_date: b.due_date || null, subject_id: subjectId,
    },
  };
};

router.post('/tasks', (req, res) => {
  const v = validateTaskFor(req.userId, req.body ?? {});
  if (v.error) return res.status(400).json({ error: { code: 'VALIDATION', message: v.error } });
  const id = newId();
  db.prepare('INSERT INTO tasks (id, user_id, subject_id, title, description, category, due_date, priority, estimated_minutes) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, req.userId, v.out.subject_id, v.out.title, v.out.description, v.out.category, v.out.due_date, v.out.priority, v.out.estimated_minutes);
  res.status(201).json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
});
router.put('/tasks/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Task not found.' } });
  const merged = { ...existing, ...req.body };
  const v = validateTaskFor(req.userId, merged);
  if (v.error) return res.status(400).json({ error: { code: 'VALIDATION', message: v.error } });
  const status = merged.status === 'done' ? 'done' : 'pending';
  const completed_at = status === 'done' ? (existing.status === 'done' ? existing.completed_at : nowIso()) : null;
  db.prepare(`UPDATE tasks SET subject_id=?, title=?, description=?, category=?, due_date=?, priority=?, estimated_minutes=?, status=?, completed_at=?, updated_at=? WHERE id=?`)
    .run(v.out.subject_id, v.out.title, v.out.description, v.out.category, v.out.due_date, v.out.priority, v.out.estimated_minutes, status, completed_at, nowIso(), existing.id);
  if (status === 'done' && existing.status !== 'done') runAchievementCheck(req.userId);
  res.json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(existing.id));
});
router.delete('/tasks/:id', (req, res) => {
  const r = db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(req.params.id, req.userId);
  if (r.changes === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Task not found.' } });
  res.json({ ok: true });
});

// ========================================================= TIMETABLE =======
const overlaps = (a, b) => {
  if (a.recurrence === 'weekly' && b.recurrence === 'weekly' && a.day_of_week !== b.day_of_week) return false;
  if (a.recurrence === 'once' && b.recurrence === 'once' && a.once_date !== b.once_date) return false;
  if (a.recurrence === 'once' && b.recurrence === 'weekly' && weekdayOf(a.once_date) !== b.day_of_week) return false;
  if (b.recurrence === 'once' && a.recurrence === 'weekly' && weekdayOf(b.once_date) !== a.day_of_week) return false;
  return a.start_time < b.end_time && b.start_time < a.end_time;
};

const validateEntry = (b, userId) => {
  const title = trimTo(b.title, 120);
  if (!title) return { error: 'Please enter a class title.' };
  const day = clampInt(b.day_of_week, 0, 6, NaN);
  if (Number.isNaN(day)) return { error: 'Day of week must be 0 (Sunday) through 6 (Saturday).' };
  if (!isTime(b.start_time) || !isTime(b.end_time)) return { error: 'Times must be in 24-hour HH:MM format.' };
  if (b.start_time >= b.end_time) return { error: 'Start time must be before end time.' };
  const recurrence = b.recurrence === 'once' ? 'once' : 'weekly';
  let once_date = null;
  if (recurrence === 'once') {
    if (!isDate(b.once_date)) return { error: 'One-time classes need a valid date (YYYY-MM-DD).' };
    once_date = b.once_date;
  }
  const subjectId = b.subject_id ? String(b.subject_id) : null;
  const subject_id = subjectId && isUUID(subjectId) && db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId) ? subjectId : null;
  if (subjectId && !subject_id) return { error: 'That subject does not exist.' };
  return { out: { title, day_of_week: day, start_time: b.start_time, end_time: b.end_time, recurrence, once_date, subject_id, location: trimTo(b.location, 120), teacher: trimTo(b.teacher, 120) } };
};

const findConflicts = (userId, entry, excludeId = null) => {
  const all = db.prepare('SELECT * FROM timetable_entries WHERE user_id = ?').all(userId);
  return all.filter((e) => e.id !== excludeId && overlaps(entry, e));
};

router.get('/timetable', (req, res) => {
  const entries = db.prepare(`
    SELECT e.*, sub.name AS subject_name, sub.color AS subject_color FROM timetable_entries e
    LEFT JOIN subjects sub ON sub.id = e.subject_id WHERE e.user_id = ? ORDER BY e.day_of_week, e.start_time`).all(req.userId);
  const exceptions = db.prepare('SELECT * FROM timetable_exceptions WHERE user_id = ?').all(req.userId);
  res.json({ entries, exceptions });
});

router.post('/timetable', (req, res) => {
  const v = validateEntry(req.body ?? {}, req.userId);
  if (v.error) return res.status(400).json({ error: { code: 'VALIDATION', message: v.error } });
  const conflicts = findConflicts(req.userId, v.out);
  if (conflicts.length && !req.body?.allow_overlap) {
    return res.status(409).json({
      error: { code: 'OVERLAP', message: `This overlaps with "${conflicts[0].title}" (${conflicts[0].start_time}–${conflicts[0].end_time}).` },
      conflicts: conflicts.map((c) => ({ id: c.id, title: c.title, start_time: c.start_time, end_time: c.end_time })),
    });
  }
  const id = newId();
  db.prepare(`INSERT INTO timetable_entries (id, user_id, subject_id, title, day_of_week, start_time, end_time, location, teacher, recurrence, once_date)
              VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, req.userId, v.out.subject_id, v.out.title, v.out.day_of_week, v.out.start_time, v.out.end_time, v.out.location, v.out.teacher, v.out.recurrence, v.out.once_date);
  res.status(201).json(db.prepare('SELECT * FROM timetable_entries WHERE id = ?').get(id));
});

router.put('/timetable/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM timetable_entries WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Class not found.' } });
  const v = validateEntry({ ...existing, ...req.body }, req.userId);
  if (v.error) return res.status(400).json({ error: { code: 'VALIDATION', message: v.error } });
  const conflicts = findConflicts(req.userId, v.out, existing.id);
  if (conflicts.length && !req.body?.allow_overlap) {
    return res.status(409).json({
      error: { code: 'OVERLAP', message: `This overlaps with "${conflicts[0].title}" (${conflicts[0].start_time}–${conflicts[0].end_time}).` },
      conflicts: conflicts.map((c) => ({ id: c.id, title: c.title, start_time: c.start_time, end_time: c.end_time })),
    });
  }
  db.prepare(`UPDATE timetable_entries SET subject_id=?, title=?, day_of_week=?, start_time=?, end_time=?, location=?, teacher=?, recurrence=?, once_date=?, updated_at=? WHERE id=?`)
    .run(v.out.subject_id, v.out.title, v.out.day_of_week, v.out.start_time, v.out.end_time, v.out.location, v.out.teacher, v.out.recurrence, v.out.once_date, nowIso(), existing.id);
  res.json(db.prepare('SELECT * FROM timetable_entries WHERE id = ?').get(existing.id));
});

router.delete('/timetable/:id', (req, res) => {
  const r = db.prepare('DELETE FROM timetable_entries WHERE id = ? AND user_id = ?').run(req.params.id, req.userId);
  if (r.changes === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Class not found.' } });
  res.json({ ok: true });
});

router.post('/timetable/:id/cancel-date', (req, res) => {
  const entry = db.prepare('SELECT * FROM timetable_entries WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!entry) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Class not found.' } });
  const date = String(req.body?.date ?? '');
  if (!isDate(date)) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Please provide a valid date (YYYY-MM-DD).' } });
  db.prepare('INSERT OR IGNORE INTO timetable_exceptions (id, user_id, entry_id, exception_date, action) VALUES (?,?,?,?, \'cancel\')')
    .run(newId(), req.userId, entry.id, date);
  res.status(201).json({ ok: true });
});
router.delete('/timetable/:id/cancel-date', (req, res) => {
  const date = String(req.query.date ?? '');
  db.prepare('DELETE FROM timetable_exceptions WHERE entry_id = ? AND user_id = ? AND exception_date = ?').run(req.params.id, req.userId, date);
  res.json({ ok: true });
});

// --- Timetable extraction: draft only, saved after explicit confirmation ----
router.post('/timetable/extract', uploadSingle(upload, 'file'), asyncHandler(async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Please upload a PDF or image of your timetable.' } });
  const isPdf = file.mimetype === 'application/pdf' || /\.pdf$/i.test(file.originalname);
  const isImage = /^image\/(png|jpe?g|webp)$/.test(file.mimetype);
  if (!isPdf && !isImage) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Upload a PDF or a PNG/JPEG/WebP image.' } });

  // Persist the upload for the record (never the extracted data).
  const stored = `${newId()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60)}`;
  fs.writeFileSync(path.join(uploadsDir(), stored), file.buffer);
  const uploadId = newId();
  db.prepare('INSERT INTO uploaded_files (id, user_id, kind, original_name, stored_name, mime, size) VALUES (?,?,?,?,?,?,?)')
    .run(uploadId, req.userId, 'timetable', trimTo(file.originalname, 200), stored, file.mimetype, file.size);

  if (!aiConfigured()) {
    return res.status(503).json({
      error: {
        code: 'AI_NOT_CONFIGURED',
        message: 'AI timetable extraction is not configured on this server (GEMINI_API_KEY is missing). You can still enter your timetable manually — every feature below works without AI.',
      },
      uploadId,
    });
  }

  let text = null;
  const imageParts = [];
  if (isPdf) {
    try {
      const pdfParse = (await import('pdf-parse')).default;
      const parsed = await pdfParse(file.buffer);
      text = parsed.text || '';
    } catch {
      return res.status(422).json({ error: { code: 'PDF_PARSE', message: 'Could not read that PDF. Try a clearer file or a photo of the timetable.' } });
    }
    if (!text.trim()) {
      return res.status(422).json({ error: { code: 'PDF_EMPTY', message: 'That PDF has no extractable text (it may be a scan). Try uploading a photo/screenshot instead.' } });
    }
  } else {
    imageParts.push({ inlineData: { mimeType: file.mimetype, data: file.buffer.toString('base64') } });
  }

  let drafts;
  try {
    drafts = await extractTimetableDraft({ text, imageParts });
  } catch (err) {
    err.status = err.status || 502;
    err.message = `Timetable extraction failed: ${err.message}`;
    throw err;
  }
  res.json({ uploadId, drafts });
}));

router.post('/timetable/bulk-save', (req, res) => {
  const entries = Array.isArray(req.body?.entries) ? req.body.entries.slice(0, 100) : [];
  if (entries.length === 0) return res.status(400).json({ error: { code: 'VALIDATION', message: 'No entries to save.' } });
  const force = Boolean(req.body?.force);
  const validated = [];
  for (const [i, raw] of entries.entries()) {
    const v = validateEntry(raw, req.userId);
    if (v.error) return res.status(400).json({ error: { code: 'VALIDATION', message: `Entry ${i + 1}: ${v.error}` } });
    validated.push(v.out);
  }
  const allConflicts = [];
  if (!force) {
    const existing = db.prepare('SELECT * FROM timetable_entries WHERE user_id = ?').all(req.userId);
    for (const [i, entry] of validated.entries()) {
      const againstExisting = existing.filter((e) => overlaps(entry, e));
      for (const c of againstExisting) allConflicts.push({ index: i, title: entry.title, conflict_with: c.title });
      for (let j = 0; j < i; j++) if (overlaps(entry, validated[j])) allConflicts.push({ index: i, title: entry.title, conflict_with: validated[j].title });
    }
    if (allConflicts.length) {
      return res.status(409).json({ error: { code: 'OVERLAP', message: 'Some extracted classes overlap. Review or allow overlapping classes.' }, conflicts: allConflicts });
    }
  }
  const ids = [];
  db.exec('BEGIN');
  try {
    for (const e of validated) {
      const id = newId();
      db.prepare(`INSERT INTO timetable_entries (id, user_id, subject_id, title, day_of_week, start_time, end_time, location, teacher, recurrence, once_date)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, req.userId, e.subject_id, e.title, e.day_of_week, e.start_time, e.end_time, e.location, e.teacher, e.recurrence, e.once_date);
      ids.push(id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.status(201).json({ saved: ids.length });
});

export default router;
