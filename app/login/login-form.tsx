"use client";

import { useActionState, useRef, useState } from "react";
import { EyeIcon, EyeOffIcon, LockIcon, MailIcon } from "@/components/icons";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { authenticate } from "./actions";

type DevAccount = { label: string; email: string; password: string };

export function LoginForm({
  devAccounts = [],
  callbackUrl,
}: {
  devAccounts?: DevAccount[];
  // Where to go after signing in; checked again on the server
  callbackUrl?: string;
}) {
  const [error, action, pending] = useActionState(authenticate, undefined);
  const [showPassword, setShowPassword] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const fill = (account: DevAccount) => {
    if (emailRef.current) emailRef.current.value = account.email;
    if (passwordRef.current) passwordRef.current.value = account.password;
  };

  return (
    <div className="space-y-6">
      <form action={action} className="space-y-5">
        {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
        <div className="space-y-1.5">
          <label htmlFor="email" className="label">
            Email
          </label>
          <div className="relative">
            <MailIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
            <input
              ref={emailRef}
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              autoFocus
              placeholder="you@example.com"
              aria-invalid={error ? true : undefined}
              className="input py-3 pl-10"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="password" className="label">
            Password
          </label>
          <div className="relative">
            <LockIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
            <input
              ref={passwordRef}
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              placeholder="••••••••"
              aria-invalid={error ? true : undefined}
              className="input py-3 pr-11 pl-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-muted transition hover:bg-surface-muted hover:text-foreground"
            >
              {showPassword ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </div>
        </div>

        <FormMessage error={error} />

        <SubmitButton
          pending={pending}
          label="Sign in"
          pendingLabel="Signing in..."
          className="btn btn-primary w-full py-3"
        />
      </form>

      {devAccounts.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-dashed border-line bg-surface p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">Dev accounts</p>
            <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">
              Not shown in production
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {devAccounts.map((a) => (
              <button
                key={a.email}
                type="button"
                onClick={() => fill(a)}
                className="btn btn-secondary btn-sm flex-col items-start gap-0 py-2 text-left"
              >
                <span className="font-semibold">{a.label}</span>
                <span className="max-w-full truncate font-normal text-muted">{a.email}</span>
              </button>
            ))}
          </div>
          <p className="text-xs text-muted">Click to fill in. Password for both: ChangeMe123!</p>
        </div>
      )}
    </div>
  );
}
