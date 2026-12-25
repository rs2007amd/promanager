import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  takeAttempt: vi.fn(),
  refundAttempt: vi.fn(),
  clearAttempts: vi.fn(),
  passesTurnstile: vi.fn(),
  isDisabled: vi.fn(),
}));
vi.mock("./accounts", () => ({ isDisabled: mocks.isDisabled }));
vi.mock("./prisma", () => ({ prisma: { user: { findUnique: mocks.findUnique } } }));
vi.mock("./rate-limit", () => ({
  takeAttempt: mocks.takeAttempt,
  refundAttempt: mocks.refundAttempt,
  clearAttempts: mocks.clearAttempts,
}));
vi.mock("./turnstile", () => ({ passesTurnstile: mocks.passesTurnstile }));

import { PASSWORD_IP_LIMIT, PASSWORD_LIMIT, checkPasswordLogin } from "./password-login";

const user = {
  id: "u1",
  name: "Pat",
  email: "pat@example.com",
  role: "TENANT",
  passwordHash: bcrypt.hashSync("right", 4),
};
const login = (over = {}) =>
  checkPasswordLogin({ email: " Pat@Example.com ", password: "right", turnstileToken: "t", ip: "1.1.1.1", ...over });

beforeEach(() => {
  vi.restoreAllMocks();
  mocks.findUnique.mockReset().mockResolvedValue(user);
  mocks.takeAttempt.mockReset().mockResolvedValue(true);
  mocks.passesTurnstile.mockReset().mockResolvedValue(true);
  mocks.isDisabled.mockReset().mockResolvedValue(false);
  mocks.refundAttempt.mockReset();
  mocks.clearAttempts.mockReset();
});

describe("checkPasswordLogin", () => {
  it("signs in, leaves out the password hash and forgets earlier failures", async () => {
    expect(await login()).toEqual({
      ok: true,
      user: { id: "u1", name: "Pat", email: "pat@example.com", role: "TENANT" },
    });
    expect(mocks.clearAttempts).toHaveBeenCalledWith(PASSWORD_LIMIT, "pat@example.com|1.1.1.1");
    expect(mocks.refundAttempt).toHaveBeenCalledWith(PASSWORD_IP_LIMIT, "1.1.1.1");
  });

  it("keeps counting after a wrong password", async () => {
    expect(await login({ password: "wrong" })).toEqual({ ok: false, reason: "invalid" });
    expect(mocks.clearAttempts).not.toHaveBeenCalled();
    expect(mocks.refundAttempt).not.toHaveBeenCalled();
  });

  it("does the same password work when the email has no account", async () => {
    mocks.findUnique.mockResolvedValue(null);
    const compare = vi.spyOn(bcrypt, "compare");
    expect(await login()).toEqual({ ok: false, reason: "invalid" });
    expect(bcrypt.getRounds(compare.mock.calls[0][1] as string)).toBe(12);
  });

  it("says an account is disabled only after the right password", async () => {
    mocks.isDisabled.mockResolvedValue(true);
    expect(await login()).toEqual({ ok: false, reason: "disabled" });
    expect(await login({ password: "wrong" })).toEqual({ ok: false, reason: "invalid" });
    expect(mocks.clearAttempts).not.toHaveBeenCalled();
  });

  it("refuses even the right password once either limit is reached", async () => {
    for (const blocked of [PASSWORD_IP_LIMIT, PASSWORD_LIMIT]) {
      mocks.takeAttempt.mockImplementation(async (limit) => limit !== blocked);
      expect(await login()).toEqual({ ok: false, reason: "rate_limited" });
    }
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("refuses the right password when the bot check fails", async () => {
    mocks.passesTurnstile.mockResolvedValue(false);
    expect(await login()).toEqual({ ok: false, reason: "bot_check" });
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });
});
