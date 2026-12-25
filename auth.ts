import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { clientIp } from "@/lib/client-ip";
import { hashLoginToken, isWellFormedLoginToken } from "@/lib/login-link";
import { checkPasswordLogin } from "@/lib/password-login";
import { TURNSTILE_FIELD } from "@/lib/turnstile";

// Turned away before the password was checked; `code` says why
class LoginBlocked extends CredentialsSignin {
  constructor(public code: "rate_limited" | "bot_check") {
    super();
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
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
        return row?.user ?? null;
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.id as string;
      session.user.role = token.role as "MANAGER" | "TENANT";
      return session;
    },
  },
});
