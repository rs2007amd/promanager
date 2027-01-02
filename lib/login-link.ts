import { createHash, randomBytes } from "node:crypto";
import type { Limit } from "./rate-limit";
import { escapeHtml } from "./reminder-email";

// How long an emailed sign-in link works, and how many can be requested
// inside that window for one email and from one address.
export const LOGIN_LINK_TTL_MINUTES = 15;
export const LOGIN_LINK_LIMIT: Limit = { name: "link", max: 3, windowMinutes: LOGIN_LINK_TTL_MINUTES };
export const LOGIN_LINK_IP_LIMIT: Limit = { name: "link-ip", max: 15, windowMinutes: LOGIN_LINK_TTL_MINUTES };

// Emailed sign-in links are offered only once a sender address is set up.
// Development always offers them; the link is printed to the server console.
export function isLoginLinkEnabled(): boolean {
  return process.env.NODE_ENV !== "production" || !!process.env.EMAIL_FROM?.trim();
}

// "sign-in" links sign someone in; "reset" links let them choose a new
// password; "invite" links let them join a company as a manager, "join" links
// as a tenant, "signup" links let them start one, and "job" links show a contractor one job. The kind is part of the
// hash, so none works in place of another.
export type LinkKind = "sign-in" | "reset" | "invite" | "join" | "signup" | "job";

// 32 random bytes: the token goes in the email link, and only its hash is
// stored in the database.
export function generateLoginToken(kind: LinkKind = "sign-in"): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashLoginToken(token, kind) };
}

export function hashLoginToken(token: string, kind: LinkKind = "sign-in"): string {
  return createHash("sha256").update(kind === "sign-in" ? token : `${kind}:${token}`).digest("hex");
}

// Rejects anything that can't be a token we issued before it reaches the
// database (base64url of 32 bytes is 43 characters).
export function isWellFormedLoginToken(raw: unknown): raw is string {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{43}$/.test(raw);
}

// The link always points at the configured site, never at the Host header
// of the request, so a forged request can't make us email a link to
// someone else's server.
export function buildLoginLinkUrl(token: string, callbackUrl?: string, kind: "sign-in" | "reset" = "sign-in"): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "http://localhost:3000").replace(
    /\/+$/,
    ""
  );
  const url = new URL(`${base}/login/${kind === "reset" ? "reset" : "verify"}`);
  url.searchParams.set("token", token);
  if (callbackUrl && callbackUrl !== "/") url.searchParams.set("callbackUrl", callbackUrl);
  return url.toString();
}

export function buildLoginLinkEmail(input: { name: string; url: string; minutes?: number }) {
  const minutes = input.minutes ?? LOGIN_LINK_TTL_MINUTES;
  const subject = "Your PropManager sign-in link";
  const text = [
    `Hello ${input.name},`,
    "",
    "Use this link to sign in to PropManager:",
    input.url,
    "",
    `It works once and expires in ${minutes} minutes.`,
    "If you didn't ask to sign in, you can ignore this email.",
  ].join("\n");

  const html = `<div style="font-family: Arial, sans-serif; max-width: 520px; line-height: 1.5;">
<p>Hello ${escapeHtml(input.name)},</p>
<p>Use the button below to sign in to PropManager.</p>
<p><a href="${escapeHtml(input.url)}" style="display: inline-block; background: #4f46e5; color: #ffffff; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: bold;">Sign in to PropManager</a></p>
<p style="color: #555;">It works once and expires in ${minutes} minutes. If you didn't ask to sign in, you can ignore this email.</p>
<p style="color: #888; font-size: 12px;">Button not working? Paste this into your browser:<br>${escapeHtml(input.url)}</p>
</div>`;

  return { subject, text, html };
}

// Instead of a link, for an account that may not sign in. Has no link at all.
export function buildDisabledEmail(input: { name: string; kind: "sign-in" | "reset" }) {
  const subject = "Your PropManager account is turned off";
  const asked = `Someone asked for a link to ${input.kind === "reset" ? "choose a new password" : "sign in"} with this email address.`;
  const off = "Your account is turned off, so you can't sign in. If you think this is a mistake, contact your property manager or administrator.";
  const note = "If you didn't ask for this, you can ignore this email.";
  const text = [`Hello ${input.name},`, "", asked, off, "", note].join("\n");

  const html = `<div style="font-family: Arial, sans-serif; max-width: 520px; line-height: 1.5;">
<p>Hello ${escapeHtml(input.name)},</p>
<p>${escapeHtml(asked)}</p>
<p>${escapeHtml(off)}</p>
<p style="color: #555;">${escapeHtml(note)}</p>
</div>`;

  return { subject, text, html };
}

// `from` is the manager who sent it, when the tenant didn't ask for it themselves
export function buildResetEmail(input: { name: string; url: string; from?: { manager: string; company: string; hours: number } }) {
  const subject = "Choose a new PropManager password";
  const { from } = input;
  const note = from
    ? `${from.manager} from ${from.company} sent you this link. It works once and expires in ${from.hours} hours. Your password stays the same until you choose a new one. If you don't need one, you can ignore this email.`
    : `It works once and expires in ${LOGIN_LINK_TTL_MINUTES} minutes. If you didn't ask for this, you can ignore this email; your password stays the same.`;
  const text = [`Hello ${input.name},`, "", "Use this link to choose a new password:", input.url, "", note].join("\n");

  const html = `<div style="font-family: Arial, sans-serif; max-width: 520px; line-height: 1.5;">
<p>Hello ${escapeHtml(input.name)},</p>
<p>Use the button below to choose a new password.</p>
<p><a href="${escapeHtml(input.url)}" style="display: inline-block; background: #4f46e5; color: #ffffff; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: bold;">Choose a new password</a></p>
<p style="color: #555;">${escapeHtml(note)}</p>
<p style="color: #888; font-size: 12px;">Button not working? Paste this into your browser:<br>${escapeHtml(input.url)}</p>
</div>`;

  return { subject, text, html };
}
