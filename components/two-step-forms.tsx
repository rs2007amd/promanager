"use client";

import { startRegistration } from "@simplewebauthn/browser";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import {
  beginSetup,
  finishAddDevice,
  makeRecoveryCodes,
  removeDevice,
  removeEverything,
  startAddDevice,
  type BeginState,
} from "@/app/security-actions";
import { ConfirmForm, deviceError, type Methods } from "./confirm-form";
import { FormField } from "./form-field";
import { FormMessage, SubmitButton } from "./form-status";
import { RecoveryCodes } from "./recovery-codes";
import { SetupSteps } from "./two-step-setup";

// Keeps the question out of sight until they choose to do this
function Reveal({ label, danger = false, children }: { label: string; danger?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`btn ${danger ? "btn-danger" : "btn-secondary"}`}>
        {label}
      </button>
    );
  }
  return (
    <div className="space-y-3">
      {children}
      <button type="button" onClick={() => setOpen(false)} className="cursor-pointer text-sm text-muted hover:underline">
        Cancel
      </button>
    </div>
  );
}

export function RecoveryCodesForm({ methods }: { methods: Methods }) {
  const [state, action, pending] = useActionState(makeRecoveryCodes, {});
  if (state.recoveryCodes) return <RecoveryCodes codes={state.recoveryCodes} />;
  return (
    <Reveal label="Make new codes">
      <ConfirmForm name="Make new recovery codes" methods={methods} action={action} pending={pending} error={state.error} label="Confirm and make new codes" />
    </Reveal>
  );
}

export function AddDeviceForm({ methods }: { methods: Methods }) {
  const [state, action, pending] = useActionState(startAddDevice, {});
  // Which options were used, so confirming again starts over
  const [used, setUsed] = useState<{ options: unknown; error?: string }>();
  const [adding, setAdding] = useState(false);
  const { options } = state;

  if (used && used.options === options && !used.error) return <FormMessage success="This device was added." />;
  // A click of its own: some browsers only open their window right after one
  if (options && used?.options !== options) {
    const add = async () => {
      setAdding(true);
      try {
        const passkey = await startRegistration({ optionsJSON: options });
        setUsed({ options, error: (await finishAddDevice(JSON.stringify(passkey))).error });
      } catch (error) {
        setUsed({ options, error: deviceError(error) });
      } finally {
        setAdding(false);
      }
    };
    return (
      <div className="space-y-3">
        <p className="text-sm">Thanks, that&apos;s you. Now add the device you&apos;re using.</p>
        <SubmitButton pending={adding} onClick={add} label="Add this device" pendingLabel="Follow your device..." />
      </div>
    );
  }
  return (
    <Reveal label="Add this device">
      <ConfirmForm
        name="Add this device"
        methods={methods}
        action={action}
        pending={pending}
        error={state.error ?? used?.error}
        label="Confirm it's you"
      />
    </Reveal>
  );
}

export function RemoveDeviceForm({ id, device, methods }: { id: string; device: string; methods: Methods }) {
  const [state, action, pending] = useActionState(removeDevice.bind(null, id), {});
  return (
    <Reveal label="Remove">
      <ConfirmForm name={`Remove ${device}`} methods={methods} action={action} pending={pending} error={state.error} label="Confirm and remove" className="btn btn-danger" />
    </Reveal>
  );
}

export function RemoveEverythingForm({ methods, label }: { methods: Methods; label: string }) {
  const [state, action, pending] = useActionState(removeEverything, {});
  return (
    <Reveal label={label} danger>
      <ConfirmForm name={label} methods={methods} action={action} pending={pending} error={state.error} label={`Confirm: ${label.toLowerCase()}`} className="btn btn-danger" />
    </Reveal>
  );
}

// For tenants, who can choose. `children` are the settings once it is on. The
// steps are kept here, so the page updating behind them can't hide the
// recovery codes before they are saved.
export function OptionalTwoStep({ on, children }: { on: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const [closed, setClosed] = useState<BeginState["setup"]>();
  const [state, action, pending] = useActionState(beginSetup, {});

  if (state.setup && state.setup !== closed) {
    return (
      <SetupSteps
        initial={state.setup}
        onDone={() => {
          setClosed(state.setup);
          router.refresh();
        }}
      />
    );
  }
  if (on) return children;
  return (
    <section className="card space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="font-semibold">Two-step login (optional)</h2>
        <p className="text-sm text-muted">
          Adds a quick check with your fingerprint, face, PIN or an app when you sign in, so your password alone
          isn&apos;t enough. Turning it on signs you out on your other devices.
        </p>
      </div>
      <form action={action} aria-label="Turn on two-step login" className="space-y-4">
        <FormField
          label="Your password"
          name="password"
          type="password"
          autoComplete="current-password"
          hint={'Don\'t have one? Sign out and choose "Forgot password?" to make it.'}
        />
        <FormMessage error={state.error} />
        <SubmitButton pending={pending} label="Turn on" pendingLabel="Checking..." />
      </form>
    </section>
  );
}
