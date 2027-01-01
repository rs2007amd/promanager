"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ArrowLeftIcon, EyeIcon, EyeOffIcon, LockIcon, MailIcon } from "@/components/icons";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { useTurnstile } from "@/components/turnstile";
import { authenticate, requestLoginLink, requestPasswordReset } from "./actions";

type DevAccount = { label: string; email: string; password: string };
type Mode = "password" | "link" | "reset";

export function LoginForm({
  devAccounts = [],
  callbackUrl,
  emailLinkEnabled = false,
  turnstileSiteKey,
  notice,
}: {
  devAccounts?: DevAccount[];
  // Off in production until EMAIL_FROM is set; then only passwords are offered
  emailLinkEnabled?: boolean;
  // Bot check; left out when Turnstile isn't set up
  turnstileSiteKey?: string;
  // Where to go after signing in; checked again on the server
  callbackUrl?: string;
  notice?: string;
}) {
  const [mode, setMode] = useState<Mode>("password");
  // Shared by both modes, so switching keeps what was typed
  const [email, setEmail] = useState("");

  const [password, setPassword] = useState("");

  const fill = (account: DevAccount) => {
    setMode("password");
    setEmail(account.email);
    setPassword(account.password);
  };

  return (
    <div className="space-y-6">
      {mode === "password" && <FormMessage success={notice} />}
      {emailLinkEnabled && mode !== "reset" && (
        <div role="tablist" aria-label="Sign-in method" className="grid grid-cols-2 gap-1 rounded-xl bg-surface-muted p-1">
          <ModeTab active={mode === "password"} onClick={() => setMode("password")} icon={<LockIcon />}>
            Password
          </ModeTab>
          <ModeTab active={mode === "link"} onClick={() => setMode("link")} icon={<MailIcon />}>
            Email link
          </ModeTab>
        </div>
      )}

      {mode === "password" || !emailLinkEnabled ? (
        <PasswordForm
          email={email}
          setEmail={setEmail}
          callbackUrl={callbackUrl}
          password={password}
          setPassword={setPassword}
          turnstileSiteKey={turnstileSiteKey}
          onForgot={emailLinkEnabled ? () => setMode("reset") : undefined}
        />
      ) : (
        <LinkForm
          key={mode}
          reset={mode === "reset"}
          email={email}
          setEmail={setEmail}
          callbackUrl={callbackUrl}
          turnstileSiteKey={turnstileSiteKey}
        />
      )}

      {mode === "reset" && (
        <button
          type="button"
          onClick={() => setMode("password")}
          className="flex cursor-pointer items-center gap-1.5 text-sm font-medium text-muted hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" />
          Back to sign in
        </button>
      )}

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
          <p className="text-xs text-muted">Click to fill in. Password for all: ChangeMe123!</p>
        </div>
      )}
    </div>
  );
}

// In a new tab, so what they typed isn't lost
function AgreeNote() {
  return (
    <p className="text-center text-sm">
      By signing in, you agree to our{" "}
      <Link href="/terms" target="_blank" className="link underline">
        Terms
      </Link>{" "}
      and{" "}
      <Link href="/privacy" target="_blank" className="link underline">
        Privacy Policy
      </Link>
      .
    </p>
  );
}

function ModeTab({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
        active ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

function EmailField({
  email,
  setEmail,
  invalid,
}: {
  email: string;
  setEmail: (v: string) => void;
  invalid: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor="email" className="label">
        Email
      </label>
      <div className="relative">
        <MailIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          autoFocus
          placeholder="you@gmail.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={invalid ? true : undefined}
          className="input py-3 pl-10"
        />
      </div>
    </div>
  );
}

function PasswordForm({
  email,
  setEmail,
  callbackUrl,
  password,
  setPassword,
  turnstileSiteKey,
  onForgot,
}: {
  email: string;
  setEmail: (v: string) => void;
  callbackUrl?: string;
  password: string;
  setPassword: (v: string) => void;
  turnstileSiteKey?: string;
  onForgot?: () => void;
}) {
  const [error, action, pending] = useActionState(authenticate, undefined);
  const botCheck = useTurnstile(turnstileSiteKey, pending);
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form action={action} className="space-y-5">
      {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
      <EmailField email={email} setEmail={setEmail} invalid={!!error} />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="password" className="label">
            Password
          </label>
          {onForgot && (
            <button
              type="button"
              onClick={onForgot}
              className="cursor-pointer text-xs font-medium text-brand hover:underline"
            >
              Forgot password?
            </button>
          )}
        </div>
        <div className="relative">
          <LockIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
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

      {botCheck.widget}
      <FormMessage error={error} />

      <SubmitButton
        pending={pending}
        disabled={!botCheck.ready}
        label="Sign in"
        pendingLabel="Signing in..."
        className="btn btn-primary w-full py-3"
      />
      <AgreeNote />
    </form>
  );
}

// Asks for an emailed link: to sign in, or to choose a new password
function LinkForm({
  reset,
  email,
  setEmail,
  callbackUrl,
  turnstileSiteKey,
}: {
  reset: boolean;
  email: string;
  setEmail: (v: string) => void;
  callbackUrl?: string;
  turnstileSiteKey?: string;
}) {
  const [state, action, pending] = useActionState(reset ? requestPasswordReset : requestLoginLink, undefined);
  const [editing, setEditing] = useState(false);

  if (state?.sentTo && !editing) {
    return (
      <div className="space-y-5">
        <div className="space-y-3 rounded-2xl border border-line bg-surface p-5 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-brand-soft text-brand">
            <MailIcon className="size-5" />
          </span>
          <div className="space-y-1">
            <p className="font-semibold">Check your inbox</p>
            <p className="text-sm text-muted">
              If <span className="font-medium break-all text-foreground">{state.sentTo}</span> has a PropManager
              account, {reset ? "a link to choose a new password" : "a sign-in link"} is on its way. It expires in 15 minutes.
            </p>
          </div>
          <p className="text-xs text-muted">Not there? Check your spam or promotions folder.</p>
        </div>
        <ResendForm
          action={action}
          pending={pending}
          email={state.sentTo}
          callbackUrl={callbackUrl}
          turnstileSiteKey={turnstileSiteKey}
          onChangeEmail={() => setEditing(true)}
        />
      </div>
    );
  }

  return (
    <RequestLinkForm
      reset={reset}
      action={(fd) => {
        setEditing(false);
        action(fd);
      }}
      pending={pending}
      email={email}
      setEmail={setEmail}
      error={state?.error}
      callbackUrl={callbackUrl}
      turnstileSiteKey={turnstileSiteKey}
    />
  );
}

// These two are separate components so each gets its own bot check widget
function RequestLinkForm({
  reset,
  action,
  pending,
  email,
  setEmail,
  error,
  callbackUrl,
  turnstileSiteKey,
}: {
  reset: boolean;
  action: (formData: FormData) => void;
  pending: boolean;
  email: string;
  setEmail: (v: string) => void;
  error?: string;
  callbackUrl?: string;
  turnstileSiteKey?: string;
}) {
  const botCheck = useTurnstile(turnstileSiteKey, pending);

  return (
    <form action={action} className="space-y-5">
      {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
      <EmailField email={email} setEmail={setEmail} invalid={!!error} />
      <p className="text-sm text-muted">
        {reset
          ? "Forgot your password? We'll email you a one-time link to choose a new one."
          : "We'll email you a one-time link to sign in, no password needed. Works with Gmail, Yahoo, Outlook, iCloud or any other address."}
      </p>

      {botCheck.widget}
      <FormMessage error={error} />

      <SubmitButton
        pending={pending}
        disabled={!botCheck.ready}
        label={reset ? "Email me a reset link" : "Email me a sign-in link"}
        pendingLabel="Sending..."
        className="btn btn-primary w-full py-3"
      />
      {!reset && <AgreeNote />}
    </form>
  );
}

function ResendForm({
  action,
  pending,
  email,
  callbackUrl,
  turnstileSiteKey,
  onChangeEmail,
}: {
  action: (formData: FormData) => void;
  pending: boolean;
  email: string;
  callbackUrl?: string;
  turnstileSiteKey?: string;
  onChangeEmail: () => void;
}) {
  const botCheck = useTurnstile(turnstileSiteKey, pending);

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="email" value={email} />
      {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
      {botCheck.widget}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onChangeEmail} className="btn btn-secondary">
          <ArrowLeftIcon />
          Change email
        </button>
        <SubmitButton
          pending={pending}
          disabled={!botCheck.ready}
          label="Resend link"
          pendingLabel="Sending..."
          className="btn btn-secondary"
        />
      </div>
    </form>
  );
}
