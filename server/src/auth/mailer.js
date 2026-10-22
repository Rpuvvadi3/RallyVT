const nodemailer = require('nodemailer');

// Sender settings come from .env, so switching to another account or domain later needs no code changes
const { SMTP_HOST = 'smtp.gmail.com', SMTP_PORT = '465', SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;

const transporter =
  SMTP_USER && SMTP_PASS
    ? nodemailer.createTransport({
        host: SMTP_HOST,
        port: Number(SMTP_PORT),
        secure: Number(SMTP_PORT) === 465,
        auth: { user: SMTP_USER, pass: SMTP_PASS },
      })
    : null;

if (!transporter) {
  console.warn('[auth] SMTP_USER/SMTP_PASS not set: verification codes will be printed here instead of emailed.');
}

// Emails the 6-digit sign up code. Throws if sending fails so the app doesn't say "code sent" when it wasn't.
async function sendCodeEmail(email, code, ttlMinutes) {
  if (!transporter) {
    console.log(`[auth] Verification code for ${email}: ${code}`);
    return;
  }

  await transporter.sendMail({
    from: MAIL_FROM || `RallyVT <${SMTP_USER}>`,
    to: email,
    subject: `Your RallyVT code: ${code}`,
    text: `Your RallyVT verification code is ${code}. It expires in ${ttlMinutes} minutes.\n\nIf you didn't request this, you can ignore this email.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:420px;margin:0 auto;color:#222">
        <h2 style="color:#861F41;margin-bottom:4px">Verify your VT email</h2>
        <p>Enter this code in the RallyVT app to finish creating your account:</p>
        <p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:24px 0">${code}</p>
        <p style="color:#666;font-size:14px">This code expires in ${ttlMinutes} minutes. If you didn't request it, you can ignore this email.</p>
      </div>`,
  });
}

module.exports = { sendCodeEmail };
