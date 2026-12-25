"use client";

import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { RecoveryCodes } from "@/components/recovery-codes";
import { setUpTwoStep, verifyTwoStep } from "./actions";

function Heading({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-muted">{children}</p>
    </div>
  );
}

function CodeInput({ label, invalid, recovery = false }: { label: string; invalid: boolean; recovery?: boolean }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor="code" className="label">
        {label}
      </label>
      <input
        id="code"
        name="code"
        required
        autoFocus
        inputMode={recovery ? "text" : "numeric"}
        autoComplete={recovery ? "off" : "one-time-code"}
        autoCapitalize="characters"
        spellCheck={false}
        placeholder={recovery ? "XXXX-XXXX-XXXX-XXXX" : "123456"}
        aria-invalid={invalid ? true : undefined}
        className="input py-3 font-mono tracking-widest"
      />
    </div>
  );
}

export function CodeForm({ callbackUrl, justSetUp = false }: { callbackUrl?: string; justSetUp?: boolean }) {
  const [error, action, pending] = useActionState(verifyTwoStep, undefined);
  const [recovery, setRecovery] = useState(false);

  return (
    <div className="space-y-6">
      {!justSetUp && (
        <Heading title="Two-step login">
          {recovery
            ? "Enter one of the recovery codes you saved. It works once."
            : "Enter the 6-digit code from your authenticator app."}
        </Heading>
      )}
      <form action={action} className="space-y-5">
        {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
        <CodeInput
          key={String(recovery)}
          label={recovery ? "Recovery code" : justSetUp ? "To finish, enter the next code from your app" : "Code"}
          invalid={!!error}
          recovery={recovery}
        />
        <FormMessage error={error} />
        <SubmitButton
          pending={pending}
          label={justSetUp ? "I saved my codes, sign in" : "Sign in"}
          pendingLabel="Checking..."
          className="btn btn-primary w-full py-3"
        />
      </form>
      {!justSetUp && (
        <button
          type="button"
          onClick={() => setRecovery((v) => !v)}
          className="cursor-pointer text-sm font-medium text-brand hover:underline"
        >
          {recovery ? "Use my authenticator app" : "Lost your phone? Use a recovery code"}
        </button>
      )}
    </div>
  );
}

type SetupInfo = { sealed: string; uri: string; qrSvg: string; key: string };

export function SetupForm({ initial, callbackUrl }: { initial: SetupInfo; callbackUrl?: string }) {
  // Kept from the first render, so a refresh in the background can't swap the
  // QR code after it was scanned
  const [setup] = useState(initial);
  const [state, action, pending] = useActionState(setUpTwoStep, {});

  if (state.recoveryCodes) {
    return (
      <div className="space-y-6">
        <Heading title="Almost done">Your authenticator app is connected.</Heading>
        <RecoveryCodes codes={state.recoveryCodes} />
        <CodeForm callbackUrl={callbackUrl} justSetUp />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Heading title="Set up two-step login">
        Admin and manager accounts need a code from your phone as well. Scan this with an authenticator app such as Google
        Authenticator, Microsoft Authenticator or 1Password.
      </Heading>
      <div className="space-y-3 text-center">
        <div
          role="img"
          aria-label="QR code for your authenticator app"
          className="mx-auto size-48 overflow-hidden rounded-xl border border-line bg-white [&>svg]:size-full"
          dangerouslySetInnerHTML={{ __html: setup.qrSvg }}
        />
        <p className="text-xs text-muted">
          On your phone?{" "}
          <a href={setup.uri} className="font-medium text-brand hover:underline">
            Open your app
          </a>
          , or type in this key:
          <span className="mt-1 block font-mono text-foreground select-all">{setup.key}</span>
        </p>
      </div>
      <form action={action} className="space-y-5">
        <input type="hidden" name="setup" value={setup.sealed} />
        <CodeInput label="6-digit code from the app" invalid={!!state.error} />
        <FormMessage error={state.error} />
        <SubmitButton pending={pending} label="Continue" pendingLabel="Checking..." className="btn btn-primary w-full py-3" />
      </form>
    </div>
  );
}
