-- StudyBuddy database schema (v1)
-- SQLite dialect. Column types/constraints map 1:1 onto PostgreSQL
-- (TEXT -> TEXT, INTEGER -> INTEGER, REAL -> REAL). Every student-owned
-- table carries user_id and every query in the backend is scoped by the
-- authenticated user's id (equivalent to PostgreSQL RLS policies).

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL CHECK (length(trim(name)) >= 2),
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_reset_tokens_user ON password_reset_tokens(user_id);

CREATE TABLE IF NOT EXISTS profiles (
  user_id               TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  college               TEXT NOT NULL DEFAULT '',
  degree                TEXT NOT NULL DEFAULT '',
  year                  TEXT NOT NULL DEFAULT '',
  semester              TEXT NOT NULL DEFAULT '',
  daily_hours           REAL NOT NULL DEFAULT 2 CHECK (daily_hours >= 0.5 AND daily_hours <= 16),
  preferred_time        TEXT NOT NULL DEFAULT 'evening' CHECK (preferred_time IN ('morning','afternoon','evening','night')),
  onboarding_completed  INTEGER NOT NULL DEFAULT 0,
  focus_minutes         INTEGER NOT NULL DEFAULT 25 CHECK (focus_minutes BETWEEN 5 AND 120),
  short_break_minutes   INTEGER NOT NULL DEFAULT 5  CHECK (short_break_minutes BETWEEN 1 AND 60),
  long_break_minutes    INTEGER NOT NULL DEFAULT 15 CHECK (long_break_minutes BETWEEN 1 AND 90),
  notify_exam           INTEGER NOT NULL DEFAULT 1,
  notify_task           INTEGER NOT NULL DEFAULT 1,
  notify_plan           INTEGER NOT NULL DEFAULT 1,
  notify_achievement    INTEGER NOT NULL DEFAULT 1,
  avatar_file_id        TEXT,
  created_at            TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS subjects (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL CHECK (length(trim(name)) >= 1),
  code          TEXT NOT NULL DEFAULT '',
  description   TEXT NOT NULL DEFAULT '',
  importance    INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  difficulty    INTEGER NOT NULL DEFAULT 3 CHECK (difficulty BETWEEN 1 AND 5),
  understanding INTEGER NOT NULL DEFAULT 3 CHECK (understanding BETWEEN 1 AND 5),
  color         TEXT NOT NULL DEFAULT '#5B8DEF',
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_subjects_user ON subjects(user_id);

CREATE TABLE IF NOT EXISTS examinations (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id  TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  name        TEXT NOT NULL CHECK (length(trim(name)) >= 1),
  exam_date   TEXT NOT NULL,           -- YYYY-MM-DD
  exam_type   TEXT NOT NULL DEFAULT 'exam' CHECK (exam_type IN ('exam','test','quiz','midterm','final','practical','other')),
  prep_status TEXT NOT NULL DEFAULT 'not_started' CHECK (prep_status IN ('not_started','in_progress','almost_ready','ready')),
  notes       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_exams_user_date ON examinations(user_id, exam_date);

CREATE TABLE IF NOT EXISTS timetable_entries (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id   TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  title        TEXT NOT NULL CHECK (length(trim(title)) >= 1),
  day_of_week  INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),  -- 0 = Sunday ... 6 = Saturday
  start_time   TEXT NOT NULL,          -- HH:MM
  end_time     TEXT NOT NULL,          -- HH:MM
  location     TEXT NOT NULL DEFAULT '',
  teacher      TEXT NOT NULL DEFAULT '',
  recurrence   TEXT NOT NULL DEFAULT 'weekly' CHECK (recurrence IN ('weekly','once')),
  once_date    TEXT,                   -- YYYY-MM-DD, only for recurrence = 'once'
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (start_time < end_time)
);
CREATE INDEX IF NOT EXISTS idx_timetable_user_day ON timetable_entries(user_id, day_of_week);

CREATE TABLE IF NOT EXISTS timetable_exceptions (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_id      TEXT NOT NULL REFERENCES timetable_entries(id) ON DELETE CASCADE,
  exception_date TEXT NOT NULL,        -- YYYY-MM-DD
  action        TEXT NOT NULL DEFAULT 'cancel' CHECK (action IN ('cancel')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (entry_id, exception_date)
);
CREATE INDEX IF NOT EXISTS idx_tt_exc_user_date ON timetable_exceptions(user_id, exception_date);

CREATE TABLE IF NOT EXISTS tasks (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id       TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  title            TEXT NOT NULL CHECK (length(trim(title)) >= 1),
  description      TEXT NOT NULL DEFAULT '',
  category         TEXT NOT NULL DEFAULT 'assignment' CHECK (category IN ('assignment','revision','exam_prep','project','reading','personal')),
  due_date         TEXT,                                 -- YYYY-MM-DD, nullable
  priority         TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  estimated_minutes INTEGER NOT NULL DEFAULT 30 CHECK (estimated_minutes > 0 AND estimated_minutes <= 24*60),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done')),
  completed_at     TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_user_due    ON tasks(user_id, due_date);

CREATE TABLE IF NOT EXISTS study_plans (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_date  TEXT NOT NULL,            -- YYYY-MM-DD
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, plan_date)
);

CREATE TABLE IF NOT EXISTS study_sessions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id      TEXT REFERENCES study_plans(id) ON DELETE SET NULL,
  task_id      TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  subject_id   TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  title        TEXT NOT NULL,
  session_date TEXT NOT NULL,
  start_time   TEXT NOT NULL,
  end_time     TEXT NOT NULL,
  minutes      INTEGER NOT NULL CHECK (minutes > 0 AND minutes <= 480),
  priority     TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  reason       TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','skipped')),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (start_time < end_time)
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_date ON study_sessions(user_id, session_date);
CREATE INDEX IF NOT EXISTS idx_sessions_user_status ON study_sessions(user_id, status);

CREATE TABLE IF NOT EXISTS focus_sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  label      TEXT NOT NULL DEFAULT '',
  minutes    INTEGER NOT NULL CHECK (minutes > 0 AND minutes <= 24*60),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_focus_user_date ON focus_sessions(user_id, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL DEFAULT 'info',
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  dedupe_key TEXT,
  read       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read, created_at);

CREATE TABLE IF NOT EXISTS chat_conversations (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT 'New conversation',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chat_conv_user ON chat_conversations(user_id, updated_at);

CREATE TABLE IF NOT EXISTS chat_messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content         TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chat_msg_conv ON chat_messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS achievement_definitions (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  title       TEXT NOT NULL,
  description TEXT NOT NULL,
  icon        TEXT NOT NULL DEFAULT 'trophy',
  kind        TEXT NOT NULL,          -- first_session | focus_minutes | sessions_done | tasks_done | streak | hours
  threshold   INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL REFERENCES achievement_definitions(id) ON DELETE CASCADE,
  earned_at      TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS uploaded_files (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL DEFAULT 'document',
  original_name TEXT NOT NULL DEFAULT '',
  stored_name   TEXT NOT NULL DEFAULT '',
  mime          TEXT NOT NULL DEFAULT '',
  size          INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_uploads_user ON uploaded_files(user_id);

INSERT OR IGNORE INTO achievement_definitions (id, code, title, description, icon, kind, threshold) VALUES
  ('ach-first-session', 'first_session', 'First Study Session', 'Complete your first study session or focus session', 'sparkles', 'sessions_done', 1),
  ('ach-7-day-streak',  'streak_7',      'Seven-Day Streak',    'Study on 7 consecutive days',                       'flame',    'streak', 7),
  ('ach-task-10',       'task_10',       'Assignment Finisher', 'Complete 10 tasks',                                  'check-circle', 'tasks_done', 10),
  ('ach-focus-500',     'focus_500',     'Focus Master',        'Accumulate 500 focused minutes',                     'timer',    'focus_minutes', 500),
  ('ach-hours-25',      'hours_25',      'Hour Grinder',        'Accumulate 25 total study hours',                    'clock',    'hours', 25),
  ('ach-sessions-25',   'sessions_25',   'Consistency Builder', 'Complete 25 study sessions',                         'calendar-check', 'sessions_done', 25),
  ('ach-exam-ready',    'exam_ready',    'Exam Ready',          'Mark an examination as fully prepared / ready',      'graduation-cap', 'exams_ready', 1);
