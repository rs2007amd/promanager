import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL_DRAFT, LEGAL_UPDATED, legal } from "@/lib/legal";
import { AlertIcon } from "./icons";

// Search engines shouldn't pick up a draft
export const legalMetadata = (title: string): Metadata => ({ title, ...(LEGAL_DRAFT && { robots: { index: false } }) });

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="page-narrow flex-1">
      {LEGAL_DRAFT && (
        <p role="note" className="flex items-center gap-3 rounded-2xl border border-warning/40 bg-warning-soft p-4 font-semibold text-warning">
          <AlertIcon className="size-5 shrink-0" />
          Draft, not yet reviewed by a lawyer
        </p>
      )}
      <div className="space-y-1.5">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted">Last updated: {LEGAL_UPDATED}</p>
      </div>
      <div className="space-y-8 text-sm leading-relaxed">{children}</div>
      <p className="text-sm">
        <Link href="/" className="link">
          Back to PropManager
        </Link>
      </p>
    </main>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 [&_li]:pl-1 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

// A detail of the business, highlighted while it still has to be filled in
export function Detail({ name }: { name: keyof typeof legal }) {
  const value = legal[name];
  if (value.startsWith("[")) return <mark className="rounded bg-warning-soft px-1 font-medium text-warning">{value}</mark>;
  if (name !== "email") return value;
  return (
    <a href={`mailto:${value}`} className="link">
      {value}
    </a>
  );
}
