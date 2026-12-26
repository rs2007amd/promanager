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
// 503 tells search engines and other callers that this is temporary.
export function maintenancePage(): Response {
  return new Response(html, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "600" },
  });
}

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Down for maintenance · PropManager</title>
<style>
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f6f7fb; color: #0f172a; font-family: system-ui, sans-serif; text-align: center; }
main { padding: 2rem; }
h1 { font-size: 1.5rem; margin: 0 0 1.5rem; }
a { color: #4f46e5; font-size: .875rem; }
@media (prefers-color-scheme: dark) { body { background: #0b0f19; color: #e6e9f2; } a { color: #818cf8; } }
</style>
</head>
<body>
<main>
<h1>PropManager is down for maintenance, back soon</h1>
<a href="/login">Admin sign in</a>
</main>
</body>
</html>
`;
