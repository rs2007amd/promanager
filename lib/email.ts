export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

// Under every email. Added here, so no email can be without it.
function withLegalLinks({ text, html }: EmailMessage) {
  const site = (process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "http://localhost:3000").replace(/\/+$/, "");
  const link = (path: string, label: string) => `<a href="${site}${path}" style="color: #4338ca;">${label}</a>`;
  return {
    text: `${text}\n\nTerms: ${site}/terms\nPrivacy: ${site}/privacy`,
    html: `${html}
<div style="font-family: Arial, sans-serif; max-width: 520px; margin-top: 24px; padding-top: 12px; border-top: 1px solid #d5dae3; font-size: 13px; color: #555;">${link("/terms", "Terms")} · ${link("/privacy", "Privacy")}</div>`,
  };
}

// Sends through Resend's HTTP API. With no RESEND_API_KEY it only logs, so
// the app and the tests can run safely without a mail account.
export async function sendEmail(message: EmailMessage): Promise<{ sent: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    console.log(
      `[email NOT sent, RESEND_API_KEY is not set] to=${message.to} subject="${message.subject}"`
    );
    return { sent: false };
  }

  const from = process.env.EMAIL_FROM || "PropManager <onboarding@resend.dev>";
  

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [message.to],
      subject: message.subject,
      ...withLegalLinks(message),
    }),
  });

  if (!response.ok) {
    throw new Error(`Email provider returned status ${response.status}`);
  }

  return { sent: true };
}
