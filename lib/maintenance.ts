// Maintenance mode: only admins get in, everyone else sees one simple page.

export function maintenanceOn(value = process.env.MAINTENANCE_MODE): boolean {
  return value === "true";
}

// What signing in needs. The Stripe webhook and the scheduled jobs aren't
// here because proxy.ts never sees them.
const signInPaths = ["/login", "/two-step", "/api/auth"];

export function openDuringMaintenance(path: string): boolean {
  return signInPaths.some((open) => path === open || path.startsWith(`${open}/`));
}

// Whole page in one response, so it works even if the rest of the app doesn't.
// 503 tells search engines and other callers that this is temporary. It
// doesn't say that admins can still sign in at /login, so nobody asks to get around it.
// Signed-in visitors can sign out, so they aren't stuck here.
export function maintenancePage({ signedIn }: { signedIn: boolean }): Response {
  return new Response(html(signedIn ? signOutForm : ""), {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "600" },
  });
}

const signOutForm = `<form method="post" action="/login/sign-out"><button>Sign out</button></form>
`;

const html = (form: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Down for maintenance · PropManager</title>
<style>
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 1.5rem; background: linear-gradient(135deg, #4f46e5, #7c3aed 55%, #c026d3); color: #0f172a; font-family: system-ui, sans-serif; text-align: center; }
main { width: 100%; max-width: 44rem; padding: clamp(2rem, 7vw, 4rem) clamp(1.25rem, 6vw, 3.5rem); background: #fff; border-top: .75rem solid #f59e0b; border-radius: 1.5rem; box-shadow: 0 25px 60px rgb(15 23 42 / .35); }
svg { width: 5.5rem; height: 5.5rem; padding: 1.25rem; border-radius: 50%; background: #fef3c7; color: #b45309; }
h1 { margin: 1.5rem 0 0; font-size: clamp(1.9rem, 6.5vw, 3.25rem); line-height: 1.15; font-weight: 800; letter-spacing: -.02em; text-wrap: balance; }
form { margin: 2rem 0 0; }
button { padding: .8rem 2rem; border: 0; border-radius: .75rem; background: #4f46e5; color: #fff; font: 600 1rem system-ui, sans-serif; cursor: pointer; }
button:hover { background: #4338ca; }
button:focus-visible { outline: 3px solid #f59e0b; outline-offset: 3px; }
</style>
</head>
<body>
<main>
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
<h1>PropManager is down for maintenance, back soon</h1>
${form}</main>
</body>
</html>
`;
