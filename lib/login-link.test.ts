import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildLoginLinkEmail,
  buildLoginLinkUrl,
  buildResetEmail,
  generateLoginToken,
  hashLoginToken,
  isLoginLinkEnabled,
  isWellFormedLoginToken,
} from "./login-link";

describe("login tokens", () => {
  it("generates a well-formed token whose hash matches", () => {
    const { token, tokenHash } = generateLoginToken();
    expect(isWellFormedLoginToken(token)).toBe(true);
    expect(tokenHash).toBe(hashLoginToken(token));
    expect(tokenHash).not.toContain(token);
  });

  it("keeps sign-in and reset tokens apart", () => {
    const { token, tokenHash } = generateLoginToken("reset");
    expect(tokenHash).toBe(hashLoginToken(token, "reset"));
    expect(tokenHash).not.toBe(hashLoginToken(token));
    expect(buildLoginLinkUrl(token, undefined, "reset")).toContain("/login/reset?token=");
    expect(buildResetEmail({ name: "<b>", url: "https://x.test" }).html).toContain("&lt;b&gt;");
  });

  it("never generates the same token twice", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => generateLoginToken().token));
    expect(tokens.size).toBe(50);
  });

  it("rejects malformed tokens", () => {
    for (const bad of [undefined, null, 42, "", "short", "a".repeat(44), `${"a".repeat(42)}!`]) {
      expect(isWellFormedLoginToken(bad)).toBe(false);
    }
  });
});

describe("buildLoginLinkUrl", () => {
  const original = process.env.NEXT_PUBLIC_APP_URL;
  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = original;
  });

  it("uses the configured site and carries the return path", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com/";
    const url = new URL(buildLoginLinkUrl("tok", "/tenant/payments?x=1"));
    expect(url.origin).toBe("https://app.example.com");
    expect(url.pathname).toBe("/login/verify");
    expect(url.searchParams.get("token")).toBe("tok");
    expect(url.searchParams.get("callbackUrl")).toBe("/tenant/payments?x=1");
  });

  it("leaves out a plain home return path", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
    expect(new URL(buildLoginLinkUrl("tok", "/")).searchParams.has("callbackUrl")).toBe(false);
  });
});

describe("buildLoginLinkEmail", () => {
  it("includes the link and escapes the name in HTML", () => {
    const email = buildLoginLinkEmail({ name: "<b>Pat</b>", url: "https://x.test/login/verify?token=a&b=c" });
    expect(email.text).toContain("https://x.test/login/verify?token=a&b=c");
    expect(email.html).toContain("&lt;b&gt;Pat&lt;/b&gt;");
    expect(email.html).toContain("token=a&amp;b=c");
    expect(email.text).toContain("15 minutes");
  });
});

describe("isLoginLinkEnabled", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is always on in development, so it can be tested locally", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("EMAIL_FROM", "");
    expect(isLoginLinkEnabled()).toBe(true);
  });

  it("is off in production until EMAIL_FROM is set", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_FROM", "");
    expect(isLoginLinkEnabled()).toBe(false);
    vi.stubEnv("EMAIL_FROM", "   ");
    expect(isLoginLinkEnabled()).toBe(false);
    vi.stubEnv("EMAIL_FROM", "PropManager <no-reply@example.com>");
    expect(isLoginLinkEnabled()).toBe(true);
  });
});
