// Cloudflare Turnstile: tells people from bots on the sign-in forms.
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAX_TOKEN_LENGTH = 2048;

// Form field that carries the widget's token to the server
export const TURNSTILE_FIELD = "turnstileToken";

// On only when both keys are set, so the app still works without them
function turnstileKeys() {
  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim();
  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim();
  return siteKey && secretKey ? { siteKey, secretKey } : null;
}

// Safe to send to the browser; undefined when Turnstile is off
export function turnstileSiteKey(): string | undefined {
  return turnstileKeys()?.siteKey;
}

// Asks Cloudflare whether the token is real. Anything other than a clear yes
// is a no, including when Cloudflare can't be reached.
export async function passesTurnstile(token: unknown): Promise<boolean> {
  const keys = turnstileKeys();
  if (!keys) return true;
  if (typeof token !== "string" || !token || token.length > MAX_TOKEN_LENGTH) return false;

  try {
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: keys.secretKey, response: token }),
      signal: AbortSignal.timeout(5000),
    });
    const result = (await response.json()) as { success?: boolean; "error-codes"?: string[] };
    if (result.success === true) return true;
    console.warn("Turnstile rejected a sign-in", result["error-codes"]);
    return false;
  } catch (error) {
    console.error("Turnstile could not be reached", error);
    return false;
  }
}
