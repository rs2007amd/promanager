import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { passesTurnstile, turnstileSiteKey } from "./turnstile";

const fetchMock = vi.fn();
const reply = (body: unknown) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body)));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("TURNSTILE_SITE_KEY", "site");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "secret");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("turnstile", () => {
  it("is off unless both keys are set", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    expect(turnstileSiteKey()).toBeUndefined();
    expect(await passesTurnstile(undefined)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts a token Cloudflare confirms", async () => {
    reply({ success: true });
    expect(turnstileSiteKey()).toBe("site");
    expect(await passesTurnstile("token")).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ secret: "secret", response: "token" });
  });

  it("rejects missing or oversized tokens without asking Cloudflare", async () => {
    for (const bad of [undefined, null, "", 42, "x".repeat(2049)]) {
      expect(await passesTurnstile(bad)).toBe(false);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a token Cloudflare refuses", async () => {
    reply({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect(await passesTurnstile("token")).toBe(false);
  });

  it("rejects when Cloudflare can't be reached or replies with nonsense", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(await passesTurnstile("token")).toBe(false);
    fetchMock.mockResolvedValueOnce(new Response("<html>"));
    expect(await passesTurnstile("token")).toBe(false);
  });
});
