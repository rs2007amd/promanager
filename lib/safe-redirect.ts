import { homeFor, needsTwoStep, type Role } from "./roles";

// Turns a user-supplied "come back here after login" value into a safe,
// same-site path. Anything else (absolute URLs, protocol-relative "//evil",
// backslash tricks, non-strings) falls back to "/".
export function safeRedirectPath(raw: unknown, fallback = "/"): string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;

  const base = "http://internal.invalid";
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return fallback;
  }
  if (url.origin !== base) return fallback;

  const path = url.pathname + url.search + url.hash;
  // Sending people back to the login page would just loop
  if (path === "/login" || path.startsWith("/login?") || path.startsWith("/login/")) return fallback;
  return path;
}

// Each role has its own area. A path inside another role's area falls back
// to "/", which sends the user to their own home.
export function pathForRole(path: string, role: Role | undefined): string {
  const inArea = (area: string) => path === area || path.startsWith(`${area}/`) || path.startsWith(`${area}?`);
  for (const owner of ["ADMIN", "MANAGER", "TENANT"] as const) {
    if (inArea(homeFor(owner)) && role !== owner) return "/";
  }
  return path;
}

// Where to go after the password or emailed link. Admins and managers still
// have the second step ahead of them, which then sends them on to `path`.
export function pathAfterFirstStep(path: string, role: Role | undefined): string {
  const target = pathForRole(path, role);
  if (!needsTwoStep(role)) return target;
  return target === "/" ? "/two-step" : `/two-step?callbackUrl=${encodeURIComponent(target)}`;
}
