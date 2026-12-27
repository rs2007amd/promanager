"use client";

import { WebAuthnError, startAuthentication } from "@simplewebauthn/browser";
import { startTransition, useId, useState } from "react";
import { getConfirmOptions } from "@/app/two-step/actions";
import { FormMessage, SubmitButton } from "./form-status";

export type Methods = { passkey: boolean; app: boolean };
type Mode = "passkey" | "app" | "recovery";

// The browser gives the same answer for "cancelled", "took too long" and
// "no matching key here"
export function deviceError(error: unknown): string {
  const name = error instanceof WebAuthnError || error instanceof Error ? error.name : "";
  if (name === "InvalidStateError") return "This device is already added.";
  if (name === "NotAllowedError" || name === "AbortError") return "Your device didn't confirm it. Please try again, or use another way.";
  return "This device or browser can't do this. Please use another way.";
}

const modeLabels: Record<Mode, string> = {
  passkey: "Use my device",
  app: "Use my authenticator app",
  recovery: "Use a recovery code",
};

export function CodeInput({ label, recovery = false, invalid, autoFocus }: { label: string; recovery?: boolean; invalid: boolean; autoFocus: boolean }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        name="code"
        required
        autoFocus={autoFocus}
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

// Asks for whichever proof this person has, then runs `action` with it
export function ConfirmForm({
  methods,
  action,
  pending,
  error,
  name,
  label,
  className = "btn btn-secondary",
  autoFocus = false,
  children,
}: {
  methods: Methods;
  action: (formData: FormData) => void;
  pending: boolean;
  error?: string;
  // What this form is for, to people using a screen reader
  name: string;
  label: string;
  className?: string;
  autoFocus?: boolean;
  // Hidden fields
  children?: React.ReactNode;
}) {
  const modes: Mode[] = [...(methods.passkey ? (["passkey"] as const) : []), ...(methods.app ? (["app"] as const) : []), "recovery"];
  const [mode, setMode] = useState(modes[0]);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function askDevice(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setProblem(undefined);
    setAsking(true);
    try {
      const optionsJSON = await getConfirmOptions();
      if (!optionsJSON) return setProblem("This page is out of date. Reload it to continue.");
      formData.set("passkey", JSON.stringify(await startAuthentication({ optionsJSON })));
      startTransition(() => action(formData));
    } catch (error) {
      setProblem(deviceError(error));
    } finally {
      setAsking(false);
    }
  }

  const shown = problem ?? error;
  return (
    <div className="space-y-4">
      <form
        key={mode}
        aria-label={name}
        className="space-y-4"
        {...(mode === "passkey" ? { onSubmit: askDevice } : { action })}
      >
        {children}
        {mode === "passkey" ? (
          <p className="text-sm text-muted">Your device will ask for your fingerprint, face or PIN.</p>
        ) : (
          <CodeInput
            label={mode === "app" ? "6-digit code from your app" : "Recovery code"}
            recovery={mode === "recovery"}
            invalid={!!shown}
            autoFocus={autoFocus}
          />
        )}
        <FormMessage error={shown} />
        <SubmitButton pending={asking || pending} label={label} pendingLabel="Checking..." className={className} />
      </form>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {modes
          .filter((m) => m !== mode)
          .map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setProblem(undefined);
              }}
              className="cursor-pointer text-sm font-medium text-brand hover:underline"
            >
              {modeLabels[m]}
            </button>
          ))}
      </div>
    </div>
  );
}
