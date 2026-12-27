import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkSession } from "./accounts";
import { fakeDevice } from "./fake-device";
import {
  addPasskey,
  checkPasskey,
  confirmOptions,
  deviceName,
  getMethods,
  listPasskeys,
  newPasskeyOptions,
  removePasskey,
  setUpWithPasskey,
} from "./passkeys";
import { prisma } from "./prisma";
import type { Role } from "./roles";
import { testCompany } from "./test-company";
import { totpCode, totpStep } from "./totp";
import { addApp, checkTwoStepCode, finishSetup, newSetup, removeApp, removeTwoStep } from "./two-step";

const site = { origin: "https://real.test", rpID: "real.test" };

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "test-secret");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://real.test");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("names devices so people recognise them", () => {
  expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)")).toBe("iPhone");
  expect(deviceName("Mozilla/5.0 (Linux; Android 16; Pixel) Mobile Safari")).toBe("Android phone");
  expect(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Windows computer");
  expect(deviceName(null)).toBe("Device");
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("passkeys (database)", () => {
  const domain = `${randomUUID()}.test`;
  const add = async (role: Role = "MANAGER") => {
    const email = `${randomUUID()}@${domain}`;
    const { id } = await prisma.user.create({
      data: { name: "Pat", email, passwordHash: "x", role, companyId: await testCompany(domain, role) },
    });
    return { id, email };
  };
  type User = Awaited<ReturnType<typeof add>>;
  const setUp = async (user: User, signedInAt?: number) => {
    const device = fakeDevice(site);
    const { challenge } = await newPasskeyOptions(user, "SETUP");
    const result = await setUpWithPasskey(user.id, device.create(challenge), "Mac", signedInAt);
    if (!result.ok) throw new Error(result.reason);
    return { device, codes: result.recoveryCodes };
  };
  const enrolled = async (role?: Role) => {
    const user = await add(role);
    return { ...user, ...(await setUp(user)) };
  };
  const ask = async (userId: string) => (await confirmOptions(userId))!.challenge;

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.company.deleteMany({ where: { name: domain } });
    await prisma.rateLimit.deleteMany({ where: { key: { startsWith: "two-step:" } } });
    await prisma.$disconnect();
  });

  it("sets up with a device and recovery codes, and signs in with either", async () => {
    const { id, device, codes } = await enrolled();
    expect(codes).toHaveLength(10);
    expect(await getMethods(id)).toEqual({ passkey: true, app: false });
    expect(await checkPasskey(id, device.confirm(await ask(id)))).toBe(true);
    expect((await listPasskeys(id))[0]).toMatchObject({ name: "Mac", lastUsedAt: expect.any(Date) });
    expect(await checkTwoStepCode(id, codes[0])).toBe("ok");
    // There is no app, so no app code can be right
    expect(await checkTwoStepCode(id, "123456")).toBe("invalid");
  });

  it("asks every device to check the person", async () => {
    const user = await add();
    expect((await newPasskeyOptions(user, "SETUP")).authenticatorSelection?.userVerification).toBe("required");
    await setUp(user);
    expect((await confirmOptions(user.id))?.userVerification).toBe("required");
    expect(await confirmOptions((await add()).id)).toBeNull();
  });

  it("only asks for kinds of key that every Windows computer can sign with", async () => {
    const user = await add();
    for (const purpose of ["SETUP", "ADD"] as const) {
      expect((await newPasskeyOptions(user, purpose)).pubKeyCredParams.map((p) => p.alg)).toEqual([-7, -257]);
    }
  });

  it("accepts each answer once, even when sent many times at once", async () => {
    const { id, device } = await enrolled();
    const answer = device.confirm(await ask(id));
    const results = await Promise.all(Array.from({ length: 5 }, () => checkPasskey(id, answer)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await checkPasskey(id, answer)).toBe(false);
  });

  it("refuses answers for another site, person, device or purpose, or without checking the person", async () => {
    const [a, b] = [await enrolled(), await enrolled()];
    const stranger = fakeDevice(site);
    expect(await checkPasskey(a.id, a.device.confirm(await ask(a.id), { origin: "https://fake.test" }))).toBe(false);
    expect(await checkPasskey(a.id, a.device.confirm(await ask(a.id), { rpID: "fake.test" }))).toBe(false);
    expect(await checkPasskey(a.id, a.device.confirm(await ask(a.id), { checkedPerson: false }))).toBe(false);
    // Made up, or meant for someone else
    expect(await checkPasskey(a.id, a.device.confirm("bWFkZSB1cA"))).toBe(false);
    expect(await checkPasskey(a.id, a.device.confirm(await ask(b.id)))).toBe(false);
    expect(await checkPasskey(a.id, b.device.confirm(await ask(a.id)))).toBe(false);
    // Another key that claims to be a's
    const forged = JSON.parse(stranger.confirm(await ask(a.id)));
    expect(await checkPasskey(a.id, JSON.stringify({ ...forged, id: a.device.id, rawId: a.device.id }))).toBe(false);
    // Asked for when adding a device, not for confirming
    expect(await checkPasskey(a.id, a.device.confirm((await newPasskeyOptions(a, "ADD")).challenge))).toBe(false);
    for (const junk of [undefined, "", "{", "null", "[]", "{}", 7, "x".repeat(30_000)]) expect(await checkPasskey(a.id, junk)).toBe(false);
    expect(await checkPasskey(a.id, a.device.confirm(await ask(a.id)))).toBe(true);
  });

  it("refuses an answer that comes too late", async () => {
    const { id, device } = await enrolled();
    const challenge = await ask(id);
    await prisma.passkeyChallenge.update({ where: { challenge }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await checkPasskey(id, device.confirm(challenge))).toBe(false);
  });

  it("notices a copied key by its count", async () => {
    const { id, device } = await enrolled();
    expect(await checkPasskey(id, device.confirm(await ask(id), { counter: 5 }))).toBe(true);
    expect(await checkPasskey(id, device.confirm(await ask(id), { counter: 5 }))).toBe(false);
    expect(await checkPasskey(id, device.confirm(await ask(id), { counter: 6 }))).toBe(true);
  });

  it("never replaces an existing setup, and only adds a device that was asked for", async () => {
    const { device, codes, ...user } = await enrolled();
    const other = fakeDevice(site);
    // With only the password, someone could get this far
    const setup = other.create((await newPasskeyOptions(user, "SETUP")).challenge);
    expect(await addPasskey(user.id, other.create((await newPasskeyOptions(user, "SETUP")).challenge), "PC")).toBe("invalid");
    expect(await setUpWithPasskey(user.id, setup, "PC")).toEqual({ ok: false, reason: "exists" });
    expect(await listPasskeys(user.id)).toHaveLength(1);
    expect(await checkTwoStepCode(user.id, codes[0])).toBe("ok");

    const { challenge, excludeCredentials } = await newPasskeyOptions(user, "ADD");
    expect(excludeCredentials?.map((c) => c.id)).toEqual([device.id]);
    expect(await addPasskey(user.id, other.create(challenge, { checkedPerson: false }), "PC")).toBe("invalid");
    expect(await addPasskey(user.id, other.create((await newPasskeyOptions(user, "ADD")).challenge), "PC")).toBe("ok");
    expect(await addPasskey(user.id, other.create((await newPasskeyOptions(user, "ADD")).challenge), "PC")).toBe("exists");
    expect(await checkPasskey(user.id, other.confirm(await ask(user.id)))).toBe(true);
  });

  it("never removes the last way to sign in, even when two are removed at once", async () => {
    const { device, ...user } = await enrolled();
    expect(await removePasskey(user.id, device.id)).toBe("last");
    const other = fakeDevice(site);
    await addPasskey(user.id, other.create((await newPasskeyOptions(user, "ADD")).challenge), "PC");
    expect(await removePasskey((await enrolled()).id, other.id)).toBe("not_found");
    expect((await Promise.all([device.id, other.id].map((id) => removePasskey(user.id, id)))).sort()).toEqual(["last", "ok"]);
    expect(await listPasskeys(user.id)).toHaveLength(1);
  });

  it("lets people with an app add a device and remove it again", async () => {
    const user = await add();
    const { secret, sealed } = newSetup(user.id);
    await finishSetup(user.id, sealed, totpCode(secret, totpStep() - 1));
    expect(await getMethods(user.id)).toEqual({ passkey: false, app: true });
    const device = fakeDevice(site);
    expect(await addPasskey(user.id, device.create((await newPasskeyOptions(user, "ADD")).challenge), "Mac")).toBe("ok");
    expect(await getMethods(user.id)).toEqual({ passkey: true, app: true });
    expect(await checkTwoStepCode(user.id, totpCode(secret, totpStep()))).toBe("ok");
    expect(await removePasskey(user.id, device.id)).toBe("ok");
  });

  it("lets people with a device connect an app, and keeps everything else", async () => {
    const { device, codes, ...user } = await enrolled();
    const { secret, sealed } = newSetup(user.id, Date.now(), "add-app");
    const code = (shift = 0) => totpCode(secret, totpStep() + shift);
    // Only a QR code given for this, to this person, and only with a right code
    const first = newSetup(user.id);
    expect(await addApp(user.id, first.sealed, totpCode(first.secret, totpStep()))).toBe("expired");
    expect(await addApp((await enrolled()).id, sealed, code())).toBe("expired");
    expect(await addApp(user.id, sealed, totpCode(secret, totpStep() + 50))).toBe("invalid");
    expect(await getMethods(user.id)).toEqual({ passkey: true, app: false });

    expect(await addApp(user.id, sealed, code(-1))).toBe("ok");
    expect(await getMethods(user.id)).toEqual({ passkey: true, app: true });
    // The code that connected it doesn't sign in as well, the next one does
    expect(await checkTwoStepCode(user.id, code(-1))).toBe("invalid");
    expect(await checkTwoStepCode(user.id, code())).toBe("ok");
    expect(await checkTwoStepCode(user.id, codes[0])).toBe("ok");
    expect(await checkPasskey(user.id, device.confirm(await ask(user.id)))).toBe(true);
    const other = newSetup(user.id, Date.now(), "add-app");
    expect(await addApp(user.id, other.sealed, totpCode(other.secret, totpStep()))).toBe("exists");
  });

  it("never removes the app and the last device both, even at once", async () => {
    const { device, ...user } = await enrolled();
    const { secret, sealed } = newSetup(user.id, Date.now(), "add-app");
    await addApp(user.id, sealed, totpCode(secret, totpStep()));
    expect((await Promise.all([removeApp(user.id), removePasskey(user.id, device.id)])).sort()).toEqual(["last", "ok"]);
    const { passkey, app } = await getMethods(user.id);
    expect(passkey).not.toBe(app);
  });

  it("asks tenants for the second step only once they turn it on, and ends their other sessions", async () => {
    const tenant = await add("TENANT");
    const at = (signedInAt: number, twoStep = false) => checkSession(tenant.id, "TENANT", { twoStep, signedInAt });
    const [here, elsewhere] = [Date.now() - 60_000, Date.now() - 50_000];
    expect([await at(here), await at(elsewhere)]).toEqual(["signed_in", "signed_in"]);

    await setUp(tenant, here);
    expect([await at(here), await at(elsewhere)]).toEqual(["signed_in", "ended"]);
    const later = Date.now() + 1000;
    expect([await at(later), await at(later, true)]).toEqual(["pending", "signed_in"]);

    await removeTwoStep(tenant.id);
    expect(await at(later)).toBe("signed_in");
    // Managers and admins always need it, set up or not
    expect(await checkSession((await add()).id, "MANAGER", { twoStep: false, signedInAt: later })).toBe("pending");
    expect(await checkSession((await add("ADMIN")).id, "ADMIN", { twoStep: false, signedInAt: later })).toBe("pending");
  });
});
