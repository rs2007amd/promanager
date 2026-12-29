"use server";

import { AuthError } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { signIn } from "@/auth";
import { checkNewPassword } from "@/lib/change-password";
import { clientIp } from "@/lib/client-ip";
import type { FormState } from "@/lib/form-state";
import { takeAttempt } from "@/lib/rate-limit";
import { SIGNUP_IP_LIMIT, SIGNUP_LIMIT, createTrialCompany, getSignup, sendSignupLink, signupOpen } from "@/lib/signup";
import { TURNSTILE_FIELD, passesTurnstile } from "@/lib/turnstile";
import { managerSchema } from "@/lib/validation/tenant-lease";

const CLOSED = "New sign-ups aren't open right now.";
const FIX = "Please fix the highlighted fields.";

// The reply is the same whether or not the address has an account
export async function requestSignup(_prev: FormState, formData: FormData): Promise<FormState> {
  const agreed = formData.get("agree") === "on";
  const values = { email: String(formData.get("email") ?? ""), agree: agreed ? "on" : "" };
  if (!signupOpen()) return { error: CLOSED, values };
  const parsed = managerSchema.shape.email.safeParse(values.email);
  if (!parsed.success || !agreed) {
    return {
      error: FIX,
      fieldErrors: {
        ...(!parsed.success && { email: ["Enter a valid email address"] }),
        ...(!agreed && { agree: ["You need to agree before you can start a trial"] }),
      },
      values,
    };
  }
  const email = parsed.data;

  const tooMany = { error: "Too many tries. Use the newest email, or try again in an hour.", values };
  const ip = clientIp(await headers());
  if (ip && !(await takeAttempt(SIGNUP_IP_LIMIT, ip))) return tooMany;
  if (!(await passesTurnstile(formData.get(TURNSTILE_FIELD)))) return { error: "We couldn't confirm you're not a bot. Please try again.", values };
  if (!(await takeAttempt(SIGNUP_LIMIT, email))) return tooMany;

  after(() => sendSignupLink(email));
  return { ok: true, values: { email } };
}

const companySchema = z.string().trim().min(2, "At least 2 characters").max(100, "Too long");

export async function startTrialCompany(_prev: FormState, formData: FormData): Promise<FormState> {
  const token = formData.get("token");
  const read = (name: string) => String(formData.get(name) ?? "");
  const values = { name: read("name"), company: read("company") };
  if (!signupOpen()) return { error: CLOSED, values };
  const expired = { error: "This link has expired or was already used. Start again from the sign-up page.", values };
  if (!(await getSignup(token))) return expired;

  const name = managerSchema.shape.name.safeParse(values.name);
  const company = companySchema.safeParse(values.company);
  const problem = checkNewPassword(null, read("next"), read("confirm"));
  if (!name.success || !company.success || problem) {
    return {
      error: FIX,
      fieldErrors: {
        ...(!name.success && { name: [name.error.issues[0].message] }),
        ...(!company.success && { company: [company.error.issues[0].message] }),
        ...(problem?.field && { [problem.field]: [problem.error] }),
      },
      values,
    };
  }

  const result = await createTrialCompany({ token, name: name.data, company: company.data, password: read("next") });
  if (!result.ok) {
    if (result.reason === "taken") return { error: FIX, fieldErrors: { company: ["Another company already uses this name. Add your city, for example."] }, values };
    if (result.reason === "has_account") return { error: "This email address already has a PropManager account. Sign in instead.", values };
    return expired;
  }

  try {
    await signIn("email-link", { token: result.loginToken, redirect: false });
  } catch (error) {
    // Everything was created, so the usual way in works from here
    if (error instanceof AuthError) return { error: "Your company is ready. Go to the sign-in page and use your new password.", values };
    throw error;
  }
  redirect("/two-step");
}
