import { getMethods, listPasskeys } from "@/lib/passkeys";
import { prisma } from "@/lib/prisma";
import { AddAppForm, AddDeviceForm, RecoveryCodesForm, RemoveAppForm, RemoveDeviceForm, RemoveEverythingForm } from "./two-step-forms";

const formatDate = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });

function Section({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <section className="card space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted">{text}</p>
      </div>
      {children}
    </section>
  );
}

// For someone who has two-step login on. `required`: they can't turn it off,
// only start again.
export async function TwoStepSettings({ userId, required }: { userId: string; required: boolean }) {
  const [methods, passkeys, left] = await Promise.all([
    getMethods(userId),
    listPasskeys(userId),
    prisma.recoveryCode.count({ where: { userId } }),
  ]);

  return (
    <>
      <Section title="Your devices" text="These confirm it's you with a fingerprint, face or PIN. Add every phone and computer you sign in on. An authenticator app is a good backup for other computers.">
        <ul className="space-y-3">
          {methods.app && (
            <li className="space-y-3 text-sm">
              <p className="font-medium">Authenticator app</p>
              {methods.passkey && <RemoveAppForm methods={methods} />}
            </li>
          )}
          {passkeys.map((p) => (
            <li key={p.id} className="space-y-3 border-t border-line pt-3 text-sm first:border-0 first:pt-0">
              <div>
                <p className="font-medium">{p.name}</p>
                <p className="text-xs text-muted">
                  Added {formatDate(p.createdAt)}
                  {p.lastUsedAt && `, last used ${formatDate(p.lastUsedAt)}`}
                </p>
              </div>
              {(methods.app || passkeys.length > 1) && <RemoveDeviceForm id={p.id} device={p.name} methods={methods} />}
            </li>
          ))}
        </ul>
        <AddDeviceForm methods={methods} />
        {!methods.app && <AddAppForm methods={methods} />}
      </Section>
      <Section
        title="Recovery codes"
        text={`You have ${left} unused ${left === 1 ? "code" : "codes"}. Making new ones cancels the old ones.`}
      >
        <RecoveryCodesForm methods={methods} />
      </Section>
      {required ? (
        <Section
          title="Start again"
          text="For a new phone, or to choose another way. Removes all your devices, your app and your recovery codes, and signs you out. You choose again when you sign in."
        >
          <RemoveEverythingForm methods={methods} label="Start again" />
        </Section>
      ) : (
        <Section title="Turn off two-step login" text="Removes your devices, your app and your recovery codes. Your password alone is then enough to sign in.">
          <RemoveEverythingForm methods={methods} label="Turn off" />
        </Section>
      )}
    </>
  );
}
