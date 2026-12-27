"use client";

import { useState } from "react";

export type PropertyOption = { id: string; name: string };

// "All properties" or a checklist. `current` null means all of them.
export function PropertyChoice({ properties, current }: { properties: PropertyOption[]; current: string[] | null }) {
  const [all, setAll] = useState(current === null);
  const [chosen, setChosen] = useState(() => new Set(current ?? properties.map((p) => p.id)));

  function toggle(id: string) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  }

  return (
    <fieldset className="space-y-3">
      <legend className="label mb-1.5">Which properties can they work with?</legend>
      <input type="hidden" name="access" value={all ? "all" : "selected"} />
      {properties.map((p) => (
        <input key={p.id} type="hidden" name="shown" value={p.id} />
      ))}
      {!all && [...chosen].map((id) => <input key={id} type="hidden" name="propertyId" value={id} />)}

      <label className="flex items-center gap-2 text-sm">
        <input type="radio" checked={all} onChange={() => setAll(true)} />
        All of their company&apos;s properties, including ones added later
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" checked={!all} onChange={() => setAll(false)} />
        Only selected properties
      </label>

      {!all && (
        <div className="space-y-2 rounded-xl border border-line p-4">
          {properties.length === 0 && <p className="text-sm text-muted">There are no properties yet.</p>}
          {properties.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={chosen.has(p.id)} onChange={() => toggle(p.id)} />
              <span className="min-w-0 break-words">{p.name}</span>
            </label>
          ))}
          <p className="pt-1 text-xs text-muted">They also get any property they add themselves.</p>
        </div>
      )}
    </fieldset>
  );
}
