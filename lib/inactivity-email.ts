import { escapeHtml } from "./reminder-email";

export function buildInactivityEmail(input: { name: string; disableDateLabel: string; loginUrl: string }) {
  const subject = `Sign in by ${input.disableDateLabel} to keep your PropManager account`;
  const intro = `You haven't used your PropManager account for a while. To keep it on, sign in before ${input.disableDateLabel}.`;
  const after =
    "If you don't, we'll turn the account off to keep it safe. Nothing is deleted, and it can be turned on again if you need it later.";

  const text = [`Hello ${input.name},`, "", intro, "", `Sign in: ${input.loginUrl}`, "", after].join("\n");
  const html = `<div style="font-family: Arial, sans-serif; max-width: 520px; line-height: 1.5;">
<p>Hello ${escapeHtml(input.name)},</p>
<p>${escapeHtml(intro)}</p>
<p><a href="${escapeHtml(input.loginUrl)}">Sign in</a></p>
<p style="color: #555;">${escapeHtml(after)}</p>
</div>`;

  return { subject, text, html };
}
