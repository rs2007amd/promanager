import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unstable_doesMiddlewareMatch as doesMatch } from "next/experimental/testing/server";
import { NextRequest, type NextFetchEvent } from "next/server";
import { config, proxy } from "../proxy";

const visitor = vi.hoisted(() => ({ role: null as string | null, broken: false }));
vi.mock("@/auth", () => ({
  auth: (handler: (req: unknown) => unknown) => async (req: { auth?: unknown }) => {
    if (visitor.broken) throw new Error("database is down");
    req.auth = visitor.role ? { user: { id: "x", role: visitor.role } } : null;
    return handler(req);
  },
}));

const open = (path: string, method = "GET") =>
  proxy(new NextRequest(`https://x.test${path}`, { method }), {} as NextFetchEvent) as Promise<Response | undefined>;
const isMaintenance = async (res: Response | undefined) =>
  res?.status === 503 && (await res.text()).includes("PropManager is down for maintenance, back soon");

beforeEach(() => Object.assign(visitor, { role: null, broken: false }));
afterEach(() => vi.unstubAllEnvs());

describe("maintenance mode on", () => {
  beforeEach(() => vi.stubEnv("MAINTENANCE_MODE", "true"));

  it.each([null, "TENANT", "MANAGER", "TWO_STEP_PENDING"])("shows the maintenance page to %s", async (role) => {
    visitor.role = role;
    for (const path of ["/", "/tenant", "/manager/leases", "/admin", "/no-such-page", "/loginx"]) {
      expect(await isMaintenance(await open(path)), path).toBe(true);
    }
    // Forms on a page that was already open
    expect(await isMaintenance(await open("/tenant/maintenance", "POST"))).toBe(true);
  });

  it("doesn't hint that admins can get in", async () => {
    for (const role of [null, "TWO_STEP_PENDING", "MANAGER", "TENANT"]) {
      visitor.role = role;
      expect(await (await open("/"))!.text()).not.toMatch(/admin|sign in/i);
    }
  });

  it("offers signing out only to people who are signed in", async () => {
    for (const role of [null, "TWO_STEP_PENDING", "MANAGER", "TENANT"]) {
      visitor.role = role;
      expect((await (await open("/"))!.text()).includes("Sign out"), String(role)).toBe(role !== null);
    }
    expect(await open("/login/sign-out", "POST")).toBeUndefined();
  });

  it("lets admins in, but still only to their own area", async () => {
    visitor.role = "ADMIN";
    expect(await open("/")).toBeUndefined();
    expect(await open("/admin/history")).toBeUndefined();
    expect((await open("/manager"))?.headers.get("location")).toBe("https://x.test/admin");
  });

  it("leaves signing in open", async () => {
    for (const path of ["/login", "/login/verify", "/login/reset", "/two-step", "/api/auth/session"]) {
      expect(await open(path), path).toBeUndefined();
    }
  });

  it("shows the page when the session can't be checked", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    visitor.broken = true;
    expect(await isMaintenance(await open("/admin"))).toBe(true);
  });
});

it.each(["", "false", "1"])("is off when MAINTENANCE_MODE is %j", async (value) => {
  vi.stubEnv("MAINTENANCE_MODE", value);
  expect(await open("/")).toBeUndefined();
  expect((await open("/tenant?a=1"))?.headers.get("location")).toBe("https://x.test/login?callbackUrl=%2Ftenant%3Fa%3D1");
  visitor.role = "TENANT";
  expect(await open("/tenant")).toBeUndefined();
});

describe("the address Vercel gives the site", () => {
  const from = async (host: string, path = "/two-step?a=1") =>
    ((await proxy(new NextRequest(`https://${host}${path}`, { headers: { host } }), {} as NextFetchEvent)) as Response | undefined)?.headers.get("location");

  it("sends people to the same page on the real one, on the live site only", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://real.test");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await from("app-x.vercel.app")).toBeUndefined();
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await from("app-x.vercel.app")).toBe("https://real.test/two-step?a=1");
    expect(await from("app-x.vercel.app", "//evil.test/x")).toMatch(/^https:\/\/real\.test\//);
    expect(await from("real.test")).toBeUndefined();
    // Never in circles
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app-x.vercel.app");
    expect(await from("app-x.vercel.app")).toBeUndefined();
  });
});

it("never touches the Stripe webhook, scheduled jobs or the app's own files", () => {
  const matches = (path: string) => doesMatch({ config, nextConfig: {}, url: path });
  const untouched = ["/api/webhooks/stripe", "/api/webhooks/stripe-billing", "/api/cron/generate-rent", "/api/cron/send-reminders", "/_next/static/a.js", "/favicon.ico"];
  for (const path of untouched) expect(matches(path), path).toBe(false);
  for (const path of ["/", "/login", "/tenant", "/admin/accounts/1", "/api/auth/session", "/x"]) expect(matches(path), path).toBe(true);
});
