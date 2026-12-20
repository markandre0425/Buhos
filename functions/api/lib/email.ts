import { Resend } from 'resend';

interface SendVerificationEmailInput {
  apiKey: string;
  from: string;
  to: string;
  recipientName: string;
  verifyUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendVerificationEmail(
  input: SendVerificationEmailInput
): Promise<{ ok: true } | { ok: false; error: string }> {
  const safeName = escapeHtml(input.recipientName);
  const safeUrl = escapeHtml(input.verifyUrl);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #14171c;">
      <h2 style="margin: 0 0 12px; font-size: 20px;">Verify your Buhos account</h2>
      <p style="margin: 0 0 16px; line-height: 1.5;">Hi ${safeName},</p>
      <p style="margin: 0 0 20px; line-height: 1.5;">
        Click the button below to confirm your email address and activate your Buhos workspace. This link expires in 24 hours.
      </p>
      <p style="margin: 0 0 24px;">
        <a href="${safeUrl}" style="display: inline-block; background: #14171c; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 8px; font-weight: 600;">
          Verify Email Address
        </a>
      </p>
      <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
        Or paste this link into your browser:<br />
        <a href="${safeUrl}" style="color: #334155;">${safeUrl}</a>
      </p>
    </div>
  `.trim();

  const text = [
    `Hi ${input.recipientName},`,
    '',
    'Confirm your email address to activate your Buhos workspace (expires in 24 hours):',
    input.verifyUrl,
  ].join('\n');

  const resend = new Resend(input.apiKey);
  const { error } = await resend.emails.send({
    from: input.from,
    to: [input.to],
    subject: 'Verify your Buhos account',
    html,
    text,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || 'Email delivery failed.',
    };
  }

  return { ok: true };
}

interface SendPasswordResetEmailInput {
  apiKey: string;
  from: string;
  to: string;
  recipientName: string;
  resetUrl: string;
}

export async function sendPasswordResetEmail(
  input: SendPasswordResetEmailInput
): Promise<{ ok: true } | { ok: false; error: string }> {
  const safeName = escapeHtml(input.recipientName);
  const safeUrl = escapeHtml(input.resetUrl);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #14171c;">
      <h2 style="margin: 0 0 12px; font-size: 20px;">Reset your Buhos password</h2>
      <p style="margin: 0 0 16px; line-height: 1.5;">Hi ${safeName},</p>
      <p style="margin: 0 0 20px; line-height: 1.5;">
        We received a request to reset your Buhos password. Click the button below to choose a new password. This link expires in 1 hour.
      </p>
      <p style="margin: 0 0 24px;">
        <a href="${safeUrl}" style="display: inline-block; background: #14171c; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 8px; font-weight: 600;">
          Reset Password
        </a>
      </p>
      <p style="margin: 0 0 12px; font-size: 12px; color: #64748b; line-height: 1.5;">
        If you didn't request this, you can safely ignore this email.
      </p>
      <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
        Or paste this link into your browser:<br />
        <a href="${safeUrl}" style="color: #334155;">${safeUrl}</a>
      </p>
    </div>
  `.trim();

  const text = [
    `Hi ${input.recipientName},`,
    '',
    'Reset your Buhos password using this link (expires in 1 hour):',
    input.resetUrl,
    '',
    "If you didn't request this, you can ignore this email.",
  ].join('\n');

  const resend = new Resend(input.apiKey);
  const { error } = await resend.emails.send({
    from: input.from,
    to: [input.to],
    subject: 'Reset your Buhos password',
    html,
    text,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || 'Email delivery failed.',
    };
  }

  return { ok: true };
}
