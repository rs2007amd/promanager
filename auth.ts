import NextAuth, { CredentialsSignin, type NextAuthResult, type Session } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { isDisabled, sessionStillValid } from "@/lib/accounts";
import { clientIp } from "@/lib/client-ip";
import { hashLoginToken, isWellFormedLoginToken } from "@/lib/login-link";
import { checkPasswordLogin } from "@/lib/password-login";
import { needsTwoStep, type Role } from "@/lib/roles";
import { TURNSTILE_FIELD } from "@/lib/turnstile";
import { TWO_STEP_MINUTES, checkTwoStepCode } from "@/lib/two-step";

// Turned away for a reason other than a wrong password; `code` says which
class LoginBlocked extends CredentialsSignin {
  constructor(public code: "rate_limited" | "bot_check" | "disabled") {
    super();
  }
}

export const { handlers, auth, signIn, signOut }: NextAuthResult = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      // Sign-in requests can also be sent straight to /api/auth, without our
      // form, so the bot check and attempt limits have to live here.
      async authorize(credentials, request) {
        const result = await checkPasswordLogin({
          email: String(credentials?.email ?? ""),
          password: String(credentials?.password ?? ""),
          turnstileToken: credentials?.[TURNSTILE_FIELD],
          ip: clientIp(request.headers),
        });
        if (result.ok) return result.user;
        if (result.reason === "invalid") return null;
        throw new LoginBlocked(result.reason);
      },
    }),
    // Passwordless sign-in through a one-time link emailed to the user
    Credentials({
      id: "email-link",
      name: "Email link",
      credentials: { token: {} },
      async authorize(credentials) {
        const token = credentials?.token;
        if (!isWellFormedLoginToken(token)) return null;
        const tokenHash = hashLoginToken(token);
        const now = new Date();

        // Marks the token used only if it is still unused and unexpired, in
        // one statement, so two clicks at once can't both sign in.
        const claimed = await prisma.loginToken.updateMany({
          where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) return null;

        const row = await prisma.loginToken.findUnique({
          where: { tokenHash },
          select: { user: { select: { id: true, name: true, email: true, role: true } } },
        });
        if (!row || (await isDisabled(row.user.id))) return null;
        return row.user;
      },
    }),
    // Second step for admins and managers. Who is signing in comes from the session the
    // first step made, never from the request.
    Credentials({
      id: "two-step",
      name: "Two-step code",
      credentials: { code: {} },
      async authorize(credentials) {
        const session = await auth();
        if (session?.user.role !== "TWO_STEP_PENDING") return null;
        const { id } = session.user;

        const result = await checkTwoStepCode(id, credentials?.code);
        if (result === "rate_limited") throw new LoginBlocked("rate_limited");
        if (result !== "ok") return null;

        const user = await prisma.user.findUnique({
          where: { id },
          select: { id: true, name: true, email: true, role: true },
        });
        return user && needsTwoStep(user.role) ? { ...user, twoStep: true } : null;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.twoStep = user.twoStep === true;
        token.signedInAt = Date.now();
      }
      // The first step alone is only good for a few minutes. This also signs
      // out managers whose session is from before two-step login existed.
      if (needsTwoStep(token.role) && token.twoStep !== true) {
        const age = Date.now() - Number(token.signedInAt ?? 0);
        if (age > TWO_STEP_MINUTES * 60_000) return null;
      }
      // Checked on every request, so disabling an account or changing the
      // password ends sessions at once. If the database can't answer, this throws and access is refused.
      const signedIn = !needsTwoStep(token.role) || token.twoStep === true;
      if (!(await sessionStillValid(String(token.id), token.role, { signedIn, signedInAt: Number(token.signedInAt ?? 0) }))) return null;
      return token;
    },
    session({ session, token }) {
      session.user.id = token.id as string;
      session.user.signedInAt = Number(token.signedInAt ?? 0);
      const role = token.role as Role;
      const { user }: Session = session;
      user.role = needsTwoStep(role) && token.twoStep !== true ? "TWO_STEP_PENDING" : role;
      return session;
    },
  },
});
