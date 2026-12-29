import Link from "next/link";
import { AlertIcon } from "./icons";

// For what a read-only company can't save. The server refuses it as well;
// this only saves people from finding out after filling in a form.

export const LOCKED = "Your company is read-only, so this can't be changed.";

// Everything inside stays readable, but can't be changed or sent
export function LockedForm({ locked, note = LOCKED, children }: { locked: boolean; note?: string; children: React.ReactNode }) {
  if (!locked) return children;
  return (
    <fieldset disabled className="min-w-0 space-y-4">
      <p className="alert alert-info">
        <AlertIcon className="mt-0.5 size-4 shrink-0" />
        {note}
      </p>
      {children}
    </fieldset>
  );
}

// A link to a form, which turns into a button that does nothing
export function LockedLink({ locked, href, className, children }: { locked: boolean; href: string; className: string; children: React.ReactNode }) {
  if (locked) {
    return (
      <button type="button" disabled title={LOCKED} className={className}>
        {children}
      </button>
    );
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}
