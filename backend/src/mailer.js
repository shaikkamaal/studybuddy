// Minimal mailer. If RESEND_API_KEY is set we send via the Resend HTTP API.
// Otherwise we log the message to the server console (self-hosted/dev mode) so
// password resets still work end-to-end without pretending email was sent.
export async function sendMail({ to, subject, text }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM || 'StudyBuddy <no-reply@studybuddy.app>';
  if (!key) {
    console.log(`\n[mail] RESEND_API_KEY not set — logging instead of sending:\n  To: ${to}\n  Subject: ${subject}\n  ${text}\n`);
    return { delivered: false, via: 'log' };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      console.error('[mail] Resend failed:', resp.status, body.slice(0, 300));
      return { delivered: false, via: 'resend' };
    }
    return { delivered: true, via: 'resend' };
  } finally {
    clearTimeout(timeout);
  }
}
