"use client";

import { startRegistration } from "@simplewebauthn/browser";
import { useActionState, useState } from "react";
import { finishDeviceSetup, setUpApp, startDeviceSetup, verifyTwoStep } from "@/app/two-step/actions";
import type { SetupInfo } from "@/lib/two-step";
import { CodeInput, ConfirmForm, deviceError, type Methods } from "./confirm-form";
import { FormMessage, SubmitButton } from "./form-status";
import { RecoveryCodes } from "./recovery-codes";

function Heading({ step, title, children }: { step?: string; title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      {step && <p className="text-xs font-medium text-brand">{step}</p>}
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-muted">{children}</p>
    </div>
  );
}

// Second step of signing in
export function SignInStep({ methods, callbackUrl, afterSetup = false }: { methods: Methods; callbackUrl?: string; afterSetup?: boolean }) {
  const [error, action, pending] = useActionState(verifyTwoStep, undefined);

  return (
    <div className="space-y-6">
      {afterSetup ? (
        <Heading step="Step 3 of 3" title="Check that it works">
          {methods.passkey ? "Confirm once more to finish signing in." : "Enter the next code from your app to finish signing in."}
        </Heading>
      ) : (
        <Heading title="Confirm it's you">One quick check, and you&apos;re in.</Heading>
      )}
      <ConfirmForm
        name="Confirm it's you"
        methods={methods}
        action={action}
        pending={pending}
        error={error}
        label="Sign in"
        className="btn btn-primary w-full py-3"
        autoFocus
      >
        {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
      </ConfirmForm>
      {!afterSetup && (
        <p className="text-xs text-muted">Lost your device and your recovery codes? Ask an administrator to reset your two-step login.</p>
      )}
    </div>
  );
}

// Turning two-step login on: choose a way, save the recovery codes, done.
// `onDone` is for people who are signed in already; the others still have to
// sign in with what they just set up.
export function SetupSteps({ initial, callbackUrl, onDone }: { initial: SetupInfo; callbackUrl?: string; onDone?: () => void }) {
  // Kept from the first render, so a refresh in the background can't swap the
  // QR code after it was scanned
  const [setup] = useState(initial);
  const [useApp, setUseApp] = useState(false);
  const [codes, setCodes] = useState<{ list: string[]; methods: Methods }>();
  const [codesSaved, setCodesSaved] = useState(false);
  const steps = onDone ? 2 : 3;

  if (codes && codesSaved) return <SignInStep methods={codes.methods} callbackUrl={callbackUrl} afterSetup />;
  if (codes) {
    return (
      <div className="space-y-6">
        <Heading step={`Step 2 of ${steps}`} title="Save your recovery codes">
          They are your way back in if you lose your {codes.methods.app ? "phone" : "device"}.
        </Heading>
        <RecoveryCodes codes={codes.list} savedLabel={onDone ? "Done" : "Continue"} onSaved={onDone ?? (() => setCodesSaved(true))} />
      </div>
    );
  }
  if (useApp) {
    return (
      <AppSetup
        setup={setup}
        step={`Step 1 of ${steps}`}
        onCodes={(list) => setCodes({ list, methods: { passkey: false, app: true } })}
        onBack={() => setUseApp(false)}
      />
    );
  }
  return (
    <div className="space-y-6">
      <Heading step={`Step 1 of ${steps}`} title="Protect your account">
        After signing in, you&apos;ll do one quick check that it&apos;s really you. That keeps others out, even if they
        know your password. Choose how:
      </Heading>
      <DeviceSetup setup={setup} onCodes={(list) => setCodes({ list, methods: { passkey: true, app: false } })} />
      <div className="card space-y-3 p-5">
        <div className="space-y-1">
          <h2 className="font-semibold">An authenticator app</h2>
          <p className="text-sm text-muted">Type a 6-digit code from an app on your phone each time you sign in.</p>
        </div>
        <button type="button" onClick={() => setUseApp(true)} className="btn btn-secondary w-full">
          Use an app
        </button>
      </div>
    </div>
  );
}

function DeviceSetup({ setup, onCodes }: { setup: SetupInfo; onCodes: (codes: string[]) => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function setUpDevice() {
    setError(undefined);
    setPending(true);
    try {
      const start = await startDeviceSetup(setup.sealed);
      if ("error" in start) return setError(start.error);
      const passkey = await startRegistration({ optionsJSON: start.options });
      const result = await finishDeviceSetup(JSON.stringify(passkey));
      if (result.recoveryCodes) onCodes(result.recoveryCodes);
      else setError(result.error);
    } catch (error) {
      setError(deviceError(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="card space-y-3 p-5">
      <div className="space-y-1">
        <h2 className="font-semibold">This device (easiest)</h2>
        <p className="text-sm text-muted">
          Use your fingerprint, your face or the PIN you unlock it with. Nothing to install and no codes to type.
        </p>
      </div>
      <FormMessage error={error} />
      <SubmitButton pending={pending} onClick={setUpDevice} label="Use this device" pendingLabel="Follow your device..." className="btn btn-primary w-full" />
      <p className="text-xs text-muted">Your fingerprint or face stays on your device. We never see it.</p>
    </div>
  );
}

function AppSetup({ setup, step, onCodes, onBack }: { setup: SetupInfo; step: string; onCodes: (codes: string[]) => void; onBack: () => void }) {
  const [state, action, pending] = useActionState(async (prev: { error?: string }, formData: FormData) => {
    const result = await setUpApp(prev, formData);
    if (result.recoveryCodes) onCodes(result.recoveryCodes);
    return result;
  }, {});

  return (
    <div className="space-y-6">
      <Heading step={step} title="Connect your app">
        {SCAN_THIS}
      </Heading>
      <AppCode setup={setup} action={action} pending={pending} error={state.error} />
      <button type="button" onClick={onBack} className="cursor-pointer text-sm font-medium text-brand hover:underline">
        Back
      </button>
    </div>
  );
}

export const SCAN_THIS = "Scan this with an authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password.";

// The QR code, and the first code from the app to prove that it worked
export function AppCode({ setup, action, pending, error }: { setup: SetupInfo; action: (formData: FormData) => void; pending: boolean; error?: string }) {
  return (
    <div className="space-y-6">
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
        <CodeInput label="6-digit code from the app" invalid={!!error} autoFocus />
        <FormMessage error={error} />
        <SubmitButton pending={pending} label="Continue" pendingLabel="Checking..." className="btn btn-primary w-full py-3" />
      </form>
    </div>
  );
}
