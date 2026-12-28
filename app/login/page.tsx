import type { Metadata } from "next";
import Link from "next/link";
import { AlertIcon, CheckIcon, LogoIcon } from "@/components/icons";
import { isLoginLinkEnabled } from "@/lib/login-link";
import { signupOpen } from "@/lib/signup";
import { maintenanceOn } from "@/lib/maintenance";
import { turnstileSiteKey } from "@/lib/turnstile";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in",
};

const features = [
  "Track properties, units and occupancy at a glance",
  "Automatic monthly rent charges and email reminders",
  "Online rent payments and maintenance requests for tenants",
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[]; reset?: string | string[] }>;
}) {
  const { callbackUrl, reset } = await searchParams;
  const isDev = process.env.NODE_ENV !== "production";
  // Seed-script accounts, offered as one-click fill-ins during development only
  const devAccounts = isDev
    ? [
        { label: "Admin", email: "admin@example.com", password: "ChangeMe123!" },
        { label: "Manager", email: "manager@example.com", password: "ChangeMe123!" },
        { label: "Tenant", email: "avery@example.com", password: "ChangeMe123!" },
      ]
    : [];

  return (
    <main className="grid min-h-screen flex-1 lg:grid-cols-2">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-25 [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:28px_28px]"
        />
        <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-white/15 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-20 size-96 rounded-full bg-indigo-300/25 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-white/15 ring-1 ring-white/25 backdrop-blur">
            <LogoIcon className="size-5" />
          </span>
          <span className="text-lg font-semibold tracking-tight">PropManager</span>
        </div>

        <div className="relative max-w-md space-y-8">
          <div className="space-y-4">
            <h2 className="text-4xl leading-tight font-semibold tracking-tight">
              Property management, without the paperwork.
            </h2>
            <p className="text-base text-white/80">
              One place for managers and tenants to handle leases, rent and repairs.
            </p>
          </div>
          <ul className="space-y-3">
            {features.map((f) => (
              <li key={f} className="flex items-start gap-3 text-sm text-white/90">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-white/20">
                  <CheckIcon className="size-3" />
                </span>
                {f}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/60">© {new Date().getFullYear()} PropManager</p>
      </section>

      {/* Form panel */}
      <section className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm space-y-8">
          <div className="space-y-6">
            <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30 lg:hidden">
              <LogoIcon className="size-5" />
            </span>
            <div className="space-y-1.5">
              <h1 className="text-3xl font-semibold tracking-tight">Welcome back</h1>
              <p className="text-sm text-muted">Sign in to your PropManager account to continue.</p>
            </div>
          </div>

          {maintenanceOn() && (
            <p
              role="status"
              className="flex items-center gap-4 rounded-2xl bg-red-600 p-5 text-xl leading-snug font-bold text-white shadow-lg shadow-red-600/30 sm:text-2xl"
            >
              <AlertIcon className="size-9 shrink-0" />
              PropManager is down for maintenance, back soon
            </p>
          )}

          <LoginForm
            devAccounts={devAccounts}
            emailLinkEnabled={isLoginLinkEnabled()}
            turnstileSiteKey={turnstileSiteKey()}
            notice={reset === "done" ? "Password changed. Sign in with your new one." : undefined}
            callbackUrl={typeof callbackUrl === "string" ? callbackUrl : undefined}
          />

          {signupOpen() && (
            <p className="text-center text-sm text-muted">
              Manage properties?{" "}
              <Link href="/signup" className="font-medium text-brand hover:underline">
                Start free trial
              </Link>
            </p>
          )}

          <p className="text-center text-xs text-muted">
            Tenant without a login? Ask your property manager for an invite.
          </p>
        </div>
      </section>
    </main>
  );
}
