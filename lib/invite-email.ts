import { escapeHtml } from "./reminder-email";

type Message = { subject: string; text: string; html: string };

export function build(subject: string, lines: string[], button?: { label: string; url: string }, note?: string): Message {
  const text = ["Hello,", "", ...lines, ...(button ? ["", button.url] : []), ...(note ? ["", note] : [])].join("\n");
  const html = `<div style="font-family: Arial, sans-serif; max-width: 520px; line-height: 1.5;">
<p>Hello,</p>
${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("\n")}
${button ? `<p><a href="${escapeHtml(button.url)}" style="display: inline-block; background: #4f46e5; color: #ffffff; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: bold;">${escapeHtml(button.label)}</a></p>` : ""}
${note ? `<p style="color: #555;">${escapeHtml(note)}</p>` : ""}
${button ? `<p style="color: #888; font-size: 12px;">Button not working? Paste this into your browser:<br>${escapeHtml(button.url)}</p>` : ""}
</div>`;
  return { subject, text, html };
}

export function buildInviteEmail(input: { inviter: string; company: string; url: string; days: number }): Message {
  const { inviter, company, url, days } = input;
  return build(
    `Join ${company} on PropManager`,
    [`${inviter} invites you to manage properties for ${company} on PropManager.`],
    { label: "See the invitation", url },
    `The link works once, for ${days} days. If you don't know ${company}, you can ignore this email.`
  );
}

export function buildTenantInviteEmail(input: { inviter: string; company: string; url: string; days: number }): Message {
  const { inviter, company, url, days } = input;
  return build(
    `${company} invites you to PropManager`,
    [
      `${inviter} from ${company} invites you to set up your tenant account on PropManager.`,
      "There you can see your lease and your payments, and ask for repairs.",
    ],
    { label: "Set up your account", url },
    `The link works once, for ${days} days. If you don't know ${company}, you can ignore this email.`
  );
}

// Like the one for managers below
export function buildTenantHasAccountEmail(input: { inviter: string; company: string }): Message {
  const { inviter, company } = input;
  return build(`${company} invites you to PropManager`, [
    `${inviter} from ${company} invited you to set up a tenant account on PropManager.`,
    `This email address already has a PropManager account. If it is with ${company}, just sign in. Otherwise, ask them to invite you at another email address, because an account can't be in two companies.`,
    `If you don't know ${company}, you can ignore this email. Nothing about your account has changed.`,
  ]);
}

// The one who invited them isn't told, so invitations can't be used to find
// out who has an account
export function buildHasAccountEmail(input: { inviter: string; company: string }): Message {
  const { inviter, company } = input;
  return build(`Invitation to ${company} on PropManager`, [
    `${inviter} invited you to manage properties for ${company} on PropManager.`,
    "This email address already has a PropManager account, and an account can't be in two companies. To accept, ask them to invite you at another email address.",
    `If you don't know ${company}, you can ignore this email. Nothing about your account has changed.`,
  ]);
}
