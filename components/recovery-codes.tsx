"use client";

import { useState } from "react";

// Shown once, right after the codes are made
export function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-3 rounded-2xl border border-line bg-surface p-4">
      <p className="text-sm">
        <span className="font-semibold">Save these recovery codes now.</span>{" "}
        <span className="text-muted">
          Each one signs you in once if you lose your phone. Keep them in a password manager or on paper; they
          won&apos;t be shown again.
        </span>
      </p>
      <ul aria-label="Recovery codes" className="grid gap-x-4 gap-y-1 font-mono text-sm sm:grid-cols-2">
        {codes.map((code) => (
          <li key={code} className="whitespace-nowrap">
            {code}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(codes.join("\n")).then(() => setCopied(true), () => {})}
        className="btn btn-secondary btn-sm"
      >
        {copied ? "Copied" : "Copy all"}
      </button>
    </div>
  );
}
