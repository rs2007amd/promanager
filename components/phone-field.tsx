"use client";

import { useState } from "react";
import { PHONE_ERROR, PHONE_PATTERN, formatPhone, parsePhone } from "@/lib/phone";
import { FormField } from "./form-field";

// `saved` is the number on record, `typed` what was sent if the server refused it
export function PhoneField({ saved = "", typed, errors, required }: { saved?: string; typed?: string; errors?: string[]; required?: boolean }) {
  // Set once they have worked on the field: null means it's fine now
  const [error, setError] = useState<string | null>();
  const unusable = saved !== "" && !parsePhone(saved) ? [`The saved number isn't valid. ${PHONE_ERROR}`] : undefined;

  return (
    <FormField
      label="Phone"
      name="phone"
      type="tel"
      required={required}
      placeholder="(614) 555-1234"
      pattern={PHONE_PATTERN}
      defaultValue={typed ?? formatPhone(saved)}
      errors={error === undefined ? (errors ?? unusable) : error ? [error] : undefined}
      // Cleared while typing, not on leaving: the form would move under a click on Save
      onChange={(e) => e.target.validity.valid && setError(null)}
      onBlur={(e) => e.target.validity.patternMismatch && setError(PHONE_ERROR)}
      onInvalid={(e) => {
        const input = e.currentTarget;
        if (!input.validity.patternMismatch) return;
        // Our message under the field instead of the browser's bubble
        e.preventDefault();
        setError(PHONE_ERROR);
        if (input.form?.querySelector("input:invalid, select:invalid") === input) input.focus();
      }}
    />
  );
}
