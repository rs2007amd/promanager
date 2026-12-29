import bcrypt from "bcryptjs";
import { sendEmail } from "./email";
import { Prisma } from "./generated/prisma/client";
import { LEGAL_UPDATED } from "./legal";
import { LOGIN_LINK_TTL_MINUTES, generateLoginToken, hashLoginToken, isLoginLinkEnabled, isWellFormedLoginToken } from "./login-link";
import { buildAlreadySignedUpEmail, buildSignupEmail, buildSignupUrl } from "./plan-email";
import { recordPlan, startTrial } from "./plans";
import { prisma } from "./prisma";
import { tablesMissing } from "./property-access";
import { refundAttempt, type Limit } from "./rate-limit";

// Starting a free trial: an emailed link first, then a company with its owner

export const SIGNUP_HOURS = 24;
export const SIGNUP_LIMIT: Limit = { name: "signup", max: 3, windowMinutes: 60, failClosed: true };
export const SIGNUP_IP_LIMIT: Limit = { name: "signup-ip", max: 10, windowMinutes: 60, failClosed: true };

export const signupOpen = () => process.env.SIGNUP_ENABLED === "true" && isLoginLinkEnabled();

// Runs after the page has answered, which says the same for every address
export async function sendSignupLink(email: string): Promise<void> {
  try {
    const exists = (await prisma.user.count({ where: { email } })) > 0;
    if (exists) {
      await sendEmail({ to: email, ...buildAlreadySignedUpEmail() });
      return;
    }
    const { token, tokenHash } = generateLoginToken("signup");
    const data = { tokenHash, expiresAt: new Date(Date.now() + SIGNUP_HOURS * 60 * 60_000), createdAt: new Date() };
    // Only the newest link works
    await prisma.signup.upsert({ where: { email }, create: { email, ...data }, update: data });
    const url = buildSignupUrl(token);
    // Lets you test locally without a mail account
    if (process.env.NODE_ENV === "development") console.log(`[dev] sign-up link for ${email}: ${url}`);
    await sendEmail({ to: email, ...buildSignupEmail(url, SIGNUP_HOURS) });
  } catch (error) {
    console.error("Sign-up email failed", error);
    await refundAttempt(SIGNUP_LIMIT, email);
  }
}

export async function deleteExpiredSignups(): Promise<void> {
  await prisma.signup.deleteMany({ where: { expiresAt: { lte: new Date() } } });
}

// For the page. Only looks; the link is used when they press the button.
export async function getSignup(token: unknown): Promise<{ email: string } | null> {
  if (!isWellFormedLoginToken(token)) return null;
  try {
    return await prisma.signup.findFirst({
      where: { tokenHash: hashLoginToken(token, "signup"), expiresAt: { gt: new Date() } },
      select: { email: true },
    });
  } catch (error) {
    if (tablesMissing(error)) return null;
    throw error;
  }
}

export type SignupResult = { ok: true; loginToken: string } | { ok: false; reason: "expired" | "taken" | "has_account" };

class Refused extends Error {
  constructor(public reason: "expired" | "taken" | "has_account") {
    super(reason);
  }
}

// Makes the company, its owner and the trial, all or nothing. The caller has
// checked the names and the password. Two-step login still comes after it.
export async function createTrialCompany(input: { token: unknown; name: string; company: string; password: string }): Promise<SignupResult> {
  const { token, name, company, password } = input;
  const found = await getSignup(token);
  if (!found) return { ok: false, reason: "expired" };
  const { email } = found;

  const passwordHash = await bcrypt.hash(password, 12);
  const chosenAt = new Date();
  const login = generateLoginToken();
  try {
    await prisma.$transaction(async (tx) => {
      // Used up in one statement, so it can't be used twice at once
      const { count } = await tx.signup.deleteMany({ where: { tokenHash: hashLoginToken(token as string, "signup"), expiresAt: { gt: new Date() } } });
      if (count !== 1) throw new Refused("expired");
      if ((await tx.user.count({ where: { email } })) > 0) throw new Refused("has_account");
      if ((await tx.company.count({ where: { name: { equals: company, mode: "insensitive" } } })) > 0) throw new Refused("taken");

      const { id: companyId } = await tx.company.create({ data: { name: company } });
      const passwordChange = { create: { changedAt: chosenAt, keptSignIn: new Date(-1) } };
      const { id: userId } = await tx.user.create({ data: { name, email, passwordHash, role: "MANAGER", companyId, passwordChange } });
      await tx.company.update({ where: { id: companyId }, data: { ownerId: userId } });
      // The link only comes from the form where they have to agree
      await recordPlan(tx, companyId, "CREATED", email, `Signed up for a free trial, agreed to the Terms and Privacy Policy of ${LEGAL_UPDATED}`);
      await startTrial(tx, companyId, email);
      await tx.loginToken.create({
        data: { userId, tokenHash: login.tokenHash, expiresAt: new Date(Date.now() + LOGIN_LINK_TTL_MINUTES * 60_000) },
      });
    });
  } catch (error) {
    if (error instanceof Refused) return { ok: false, reason: error.reason };
    // Someone else took the name or the address at the same moment
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false, reason: "taken" };
    throw error;
  }
  return { ok: true, loginToken: login.token };
}
