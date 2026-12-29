"use client";

import Link from "next/link";
import { useState } from "react";
import { PlusIcon } from "@/components/icons";
import type { Trade } from "@/lib/generated/prisma/enums";
import { nearbyUrl, searchTrades, trades } from "@/lib/trades";

// "HVAC" stays as it is, "Plumber" becomes "plumber"
const inSentence = (trade: Trade) => (trade === "HVAC" ? "HVAC" : trades[trade].toLowerCase());

export function FindNearby({ requestId, address, guess, known }: { requestId: string; address: string; guess: Trade; known: Trade[] }) {
  const [trade, setTrade] = useState(guess);

  return (
    <details open={!known.includes(guess)} className="card group">
      <summary className="section-title cursor-pointer">Find nearby</summary>
      <div className="mt-4 space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="nearby-trade" className="label">
            Trade
          </label>
          <select id="nearby-trade" value={trade} onChange={(e) => setTrade(e.target.value as Trade)} className="input">
            {searchTrades.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-3">
          <a href={nearbyUrl(trade, address)} target="_blank" rel="noopener noreferrer" className="btn btn-primary whitespace-normal">
            Find {/^[aeiou]/.test(inSentence(trade)) || trade === "HVAC" ? "an" : "a"} {inSentence(trade)}
            {["PLUMBER", "ELECTRICIAN", "HANDYMAN", "LOCKSMITH"].includes(trade) ? "" : " service"} near this property
          </a>
          <Link href={`/manager/contractors/new?trade=${trade}&request=${requestId}`} className="btn btn-secondary">
            <PlusIcon /> Add contractor
          </Link>
        </div>
        <p className="text-xs text-muted">
          These are public listings, not vetted by PropManager. Check licensing and insurance before hiring. Opens Google Maps in a new tab, with the
          property&apos;s address.
        </p>
      </div>
    </details>
  );
}
