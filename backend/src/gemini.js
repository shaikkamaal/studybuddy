// Optional Gemini integration. If GEMINI_API_KEY is not set the app keeps
// working — AI endpoints respond with a clear "not configured" message and we
// never pretend canned text is genuine AI output.
//
// Model availability rots over time, so we call a fallback chain: the
// configured GEMINI_MODEL first, then known-good defaults. Only "model not
// found / deprecated" errors advance the chain — key/quota/safety failures throw.
const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';

// Google retires model ids aggressively; prefer current GA ids, keep a couple of
// fallbacks so a future retirement degrades to a warning, not an outage.
const MODEL_CHAIN = [...new Set([
  process.env.GEMINI_MODEL,
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-2.5-flash',
].filter(Boolean))];

export const aiConfigured = () => Boolean(process.env.GEMINI_API_KEY);

export function aiNotConfigured() {
  const err = new Error('AI is not configured on this server. Set GEMINI_API_KEY in the backend environment to enable Buddy AI. All other features keep working.');
  err.status = 503;
  err.code = 'AI_NOT_CONFIGURED';
  return err;
}

const isModelNotFound = (status, message) =>
  status === 404 || /not found|not (found|supported)|no longer available|deprecated|does not exist/i.test(message || '');

// POST :generateContent against the first working model in the chain.
// Never put the key in error messages.
async function generateContent(body, { timeoutMs = 45_000 } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw aiNotConfigured();

  let lastMessage = 'no models attempted';
  for (const model of MODEL_CHAIN) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(`${API_ROOT}/${model}:generateContent`, {
        method: 'POST',
        // Key in a header, not the URL — URLs end up in logs.
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok) return { data, model };
      const message = data?.error?.message || `Gemini request failed (HTTP ${resp.status})`;
      lastMessage = `${model}: ${message}`;
      if (!isModelNotFound(resp.status, message)) {
        const err = new Error(`Gemini error (${model}): ${message}`);
        err.status = resp.status === 429 ? 429 : 502;
        err.code = 'AI_UPSTREAM_ERROR';
        throw err;
      }
      console.warn(`[ai] model ${model} unavailable, trying next in chain…`);
    } finally {
      clearTimeout(timeout);
    }
  }
  const err = new Error(`None of the configured Gemini models are available (${MODEL_CHAIN.join(', ')}). Last error — ${lastMessage}. Set GEMINI_MODEL to a model your API key supports.`);
  err.status = 502;
  err.code = 'AI_UPSTREAM_ERROR';
  throw err;
}

async function callGemini({ system, messages, json = false, temperature = 0.6 }) {
  const body = {
    contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    generationConfig: {
      temperature,
      maxOutputTokens: 1024,
      ...(json ? { responseMimeType: 'application/json' } : {}),
    },
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };

  const { data } = await generateContent(body, { timeoutMs: 30_000 });
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text).join('').trim();
  if (!text) {
    const err = new Error('The AI returned an empty response. Please try again.');
    err.status = 502; err.code = 'AI_EMPTY_RESPONSE';
    throw err;
  }
  return text;
}

// Build a privacy-conscious academic context (no email/personal contact data).
export function studentContext(db, userId) {
  const profile = db.prepare('SELECT daily_hours, preferred_time, semester, year, degree FROM profiles WHERE user_id = ?').get(userId);
  const subjects = db.prepare('SELECT name, difficulty, understanding, importance FROM subjects WHERE user_id = ? ORDER BY name').all(userId);
  const exams = db.prepare(`SELECT e.name, e.exam_date, e.exam_type, e.prep_status, COALESCE(s.name,'') AS subject
                            FROM examinations e LEFT JOIN subjects s ON s.id = e.subject_id
                            WHERE e.user_id = ? AND e.exam_date >= date('now') ORDER BY e.exam_date LIMIT 8`).all(userId);
  const dueTasks = db.prepare(`SELECT t.title, t.due_date, t.priority, COALESCE(s.name,'') AS subject
                               FROM tasks t LEFT JOIN subjects s ON s.id = t.subject_id
                               WHERE t.user_id = ? AND t.status = 'pending' ORDER BY t.due_date IS NULL, t.due_date LIMIT 8`).all(userId);
  const todayPlan = db.prepare(`SELECT title, start_time, end_time, status FROM study_sessions
                                WHERE user_id = ? AND session_date = date('now') ORDER BY start_time`).all(userId);
  return {
    profile: { dailyHours: profile?.daily_hours, preferredTime: profile?.preferred_time, semester: profile?.semester, year: profile?.year, degree: profile?.degree },
    subjects, exams, dueTasks, todayPlan,
    today: new Date().toISOString().slice(0, 10),
  };
}

export async function chatWithBuddy(db, userId, history) {
  const ctx = studentContext(db, userId);
  const system = [
    'You are Buddy, a friendly, encouraging academic assistant inside the StudyBuddy app.',
    'Answer concisely (max ~180 words) with practical, specific advice for a college student.',
    "Base answers on the student's real data below. If data is missing, say so and suggest what to add in the app.",
    'Never invent grades, files, or events. Use short paragraphs or bullets.',
    '',
    `Today is ${ctx.today}.`,
    `Profile: ${JSON.stringify(ctx.profile)}`,
    `Subjects (name, difficulty/5, understanding/5, importance/5): ${JSON.stringify(ctx.subjects)}`,
    `Upcoming exams: ${JSON.stringify(ctx.exams)}`,
    `Pending tasks: ${JSON.stringify(ctx.dueTasks)}`,
    `Today's study plan sessions: ${JSON.stringify(ctx.todayPlan)}`,
  ].join('\n');
  return callGemini({ system, messages: history.map((m) => ({ role: m.role, content: m.content })), temperature: 0.7 });
}

// Vision/text extraction for timetable uploads. Returns draft rows only —
// they are NEVER saved automatically; the student reviews and confirms.
export async function extractTimetableDraft({ text, imageParts }) {
  const system = [
    'You extract timetable data from a student\'s class schedule document.',
    'Return ONLY JSON with shape {"entries":[{"title":string,"day_of_week":0-6 (0=Sunday),"start_time":"HH:MM","end_time":"HH:MM","subject_guess":string,"location":string,"teacher":string,"uncertain":[string]}]}',
    'If a field is unknown use "" and add its name to the "uncertain" array of that entry.',
    'Never invent classes that are not in the document.',
  ].join(' ');

  const parts = [];
  if (text) parts.push({ text: `Document text:\n${text.slice(0, 12000)}` });
  for (const img of imageParts || []) parts.push(img);

  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 4096 },
  };
  const { data } = await generateContent(body, { timeoutMs: 45_000 });
  const raw = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text).join('').trim();
  try {
    const parsed = JSON.parse(raw);
    const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
    return entries.map((e) => ({
      title: String(e.title || e.subject_guess || 'Class').slice(0, 120),
      day_of_week: Number.isInteger(e.day_of_week) ? Math.min(6, Math.max(0, e.day_of_week)) : 1,
      start_time: /^([01]\d|2[0-3]):[0-5]\d$/.test(e.start_time || '') ? e.start_time : '09:00',
      end_time: /^([01]\d|2[0-3]):[0-5]\d$/.test(e.end_time || '') ? e.end_time : '10:00',
      subject_guess: String(e.subject_guess || ''),
      location: String(e.location || ''),
      teacher: String(e.teacher || ''),
      uncertain: Array.isArray(e.uncertain) ? e.uncertain.map(String) : [],
    }));
  } catch {
    const err = new Error('The AI returned a response I could not parse as a timetable. Please try a clearer image or enter classes manually.');
    err.status = 502;
    err.code = 'AI_EMPTY_RESPONSE';
    throw err;
  }
}
