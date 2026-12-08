import nodemailer from 'nodemailer';

const createEmailHtml = (otp: string) => `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
    <h2 style="color: #4f46e5; text-align: center;">TalkFlow</h2>
    <h3 style="color: #333;">Password Reset Request</h3>
    <p style="color: #555; font-size: 16px;">Hello,</p>
    <p style="color: #555; font-size: 16px;">We received a request to reset your TalkFlow password.</p>
    <p style="color: #555; font-size: 16px;">Your verification code is:</p>
    <div style="background-color: #f3f4f6; padding: 15px; text-align: center; border-radius: 5px; margin: 20px 0;">
      <span style="font-size: 32px; font-weight: bold; letter-spacing: 5px; color: #111827;">${otp}</span>
    </div>
    <p style="color: #555; font-size: 16px;">This OTP will expire in 10 minutes.</p>
    <p style="color: #555; font-size: 16px;">If you did not request a password reset, you can safely ignore this email.</p>
    <p style="color: #555; font-size: 14px; margin-top: 30px;">For security reasons, never share this OTP with anyone.</p>
    <p style="color: #777; font-size: 14px; text-align: center; margin-top: 40px;">Thanks,<br>TalkFlow Team</p>
  </div>
`;

const sendViaResend = async (to: string, subject: string, html: string) => {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return false;

  const from = process.env.MAIL_FROM || 'TalkFlow <onboarding@resend.dev>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to: [to], subject, html }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Resend API error (${res.status}): ${body}`) as Error & { code?: string };
    err.code = 'EMAIL_SEND_FAILED';
    throw err;
  }

  return true;
};

const sendViaBrevo = async (to: string, subject: string, html: string) => {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) return false;

  const senderEmail = process.env.MAIL_FROM || process.env.MAIL_USER;
  if (!senderEmail) {
    const err = new Error('BREVO_API_KEY requires MAIL_FROM or MAIL_USER to be set') as Error & { code?: string };
    err.code = 'EMAIL_SEND_FAILED';
    throw err;
  }

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender: { name: 'TalkFlow', email: senderEmail },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Brevo API error (${res.status}): ${body}`) as Error & { code?: string };
    err.code = 'EMAIL_SEND_FAILED';
    throw err;
  }

  return true;
};

// Create SMTP transporter using provided credentials
const createTransporter = () => {
  const user = process.env.MAIL_USER;
  const pass = process.env.MAIL_PASS || process.env.MAIL_PASSWORD;
  const host = process.env.MAIL_HOST || 'smtp.gmail.com';
  const port = parseInt(process.env.MAIL_PORT || '465');

  if (!user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: {
      user,
      pass,
    },
  });
};

export const sendPasswordResetEmail = async (email: string, otp: string) => {
  const subject = 'TalkFlow Password Reset OTP';
  const htmlContent = createEmailHtml(otp);

  // Prefer HTTPS-based email APIs when configured (required on platforms like Render free tier that block SMTP ports)
  if (await sendViaResend(email, subject, htmlContent)) return;
  if (await sendViaBrevo(email, subject, htmlContent)) return;

  const transporter = createTransporter();

  if (!transporter) {
    console.warn('\n=========================================');
    console.warn(`[DEV MODE] Password Reset OTP for ${email}`);
    console.warn(`OTP: ${otp}`);
    console.warn('Set RESEND_API_KEY / BREVO_API_KEY or MAIL_HOST, MAIL_USER, MAIL_PASS in .env to send real emails.');
    console.warn('=========================================\n');
    return;
  }

  try {
    const defaultFrom = process.env.MAIL_USER
      ? `"TalkFlow" <${process.env.MAIL_USER}>`
      : '"TalkFlow" <noreply@talkflow.com>';

    await transporter.sendMail({
      from: process.env.MAIL_FROM || defaultFrom,
      to: email,
      subject,
      html: htmlContent,
    });
  } catch (error: any) {
    console.error('Error sending password reset email:', error);
    const isTimeoutOrBlocked = ['ETIMEDOUT', 'ECONNREFUSED', 'ESOCKET', 'ENETUNREACH'].includes(error?.code);
    const renderHint =
      process.env.RENDER === 'true' && isTimeoutOrBlocked
        ? ' (Render free tier blocks outbound SMTP ports 25/465/587; set RESEND_API_KEY or BREVO_API_KEY instead.)'
        : '';
    const detail = error?.response || error?.message || 'Unknown mail error';
    const err = new Error(`Could not send email: ${detail}${renderHint}`) as Error & { code?: string };
    err.code = 'EMAIL_SEND_FAILED';
    throw err;
  }
};
