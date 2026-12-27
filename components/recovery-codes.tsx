"use client";

import { useState } from "react";

// Shown once, right after the codes are made. `onSaved` adds a step where they
// say they saved them.
export function RecoveryCodes({ codes, onSaved, savedLabel }: { codes: string[]; onSaved?: () => void; savedLabel?: string }) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  function download() {
    const text = `PropManager recovery codes\nEach code works once. Keep them private.\n\n${codes.join("\n")}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "propmanager-recovery-codes.txt" });
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3 rounded-2xl border border-line bg-surface p-4">
        <p className="text-sm text-muted">
          Each code gets you in once if you lose your phone or computer. Print them, or keep them in a password
          manager. <span className="font-semibold text-foreground">You won&apos;t see them again.</span>
        </p>
        <ul aria-label="Recovery codes" className="grid gap-x-4 gap-y-1 font-mono text-sm sm:grid-cols-2">
          {codes.map((code) => (
            <li key={code} className="whitespace-nowrap">
              {code}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={download} className="btn btn-secondary btn-sm">
            Download
          </button>
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(codes.join("\n")).then(() => setCopied(true), () => {})}
            className="btn btn-secondary btn-sm"
          >
            {copied ? "Copied" : "Copy all"}
          </button>
        </div>
      </div>
      {onSaved && (
        <>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 size-4 shrink-0" />
            I saved my recovery codes somewhere safe
          </label>
          <button type="button" disabled={!saved} onClick={onSaved} className="btn btn-primary w-full py-3">
            {savedLabel}
          </button>
        </>
      )}
    </div>
  );
}
