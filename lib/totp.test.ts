import { describe, expect, it } from "vitest";
import { base32, matchTotpStep, totpCode, totpStep, totpUri } from "./totp";

const secret = Buffer.from("12345678901234567890");

describe("totp", () => {
  // Last 6 digits of the SHA-1 values in RFC 6238, appendix B
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ])("matches the standard at %i seconds", (seconds, code) => {
    expect(totpCode(secret, totpStep(seconds * 1000))).toBe(code);
  });

  it("allows one step either way and no more", () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    for (const offset of [-1, 0, 1]) {
      expect(matchTotpStep(secret, totpCode(secret, step + offset), now)).toBe(step + offset);
    }
    for (const offset of [-2, 2]) {
      expect(matchTotpStep(secret, totpCode(secret, step + offset), now)).toBeNull();
    }
  });

  it("rejects anything that isn't 6 digits", () => {
    for (const bad of ["", "12345", "1234567", "12345a", "１２３４５６"]) expect(matchTotpStep(secret, bad)).toBeNull();
  });

  it("encodes base32 as in RFC 4648", () => {
    expect(base32(Buffer.from("f"))).toBe("MY");
    expect(base32(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
  });

  it("builds the address for the QR code", () => {
    const uri = new URL(totpUri(secret, "pat+x@example.com"));
    expect(uri.href).toContain("otpauth://totp/PropManager:pat%2Bx%40example.com?");
    expect(uri.searchParams.get("secret")).toBe(base32(secret));
    expect(uri.searchParams.get("issuer")).toBe("PropManager");
  });
});
