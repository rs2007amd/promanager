import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { hashLoginToken, isWellFormedLoginToken } from "@/lib/login-link";

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      async authorize(credentials) {
        // Emails are stored lowercase; accept "Pat@Gmail.com" too
        const email = String(credentials?.email ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) return null;
        const ok = await bcrypt.compare(password, user.passwordHash);
        return ok
          ? { id: user.id, name: user.name, email: user.email, role: user.role }
          : null;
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
