// US and Canadian phone numbers: typed in any common way, stored as
// "+16145551234", shown as "(614) 555-1234".

export const PHONE_ERROR = "Enter a valid phone number, like (614) 555-1234.";

// Also the browser's `pattern`, so both sides check the same thing.
// Area codes and the three digits after them never start with 0 or 1.
export const PHONE_PATTERN = String.raw`\s*(?:\+?1[\s.\-]*)?(?:\([2-9]\d{2}\)|[2-9]\d{2})[\s.\-]*[2-9]\d{2}[\s.\-]*\d{4}\s*`;
const valid = new RegExp(`^${PHONE_PATTERN}$`);

// The stored form, or null if it isn't a phone number
export function parsePhone(text: string): string | null {
  return valid.test(text) ? `+1${text.replace(/\D/g, "").slice(-10)}` : null;
}

// Numbers saved before they were checked can be anything: those stay as they are
export function formatPhone(text: string): string {
  const phone = parsePhone(text);
  return phone ? `(${phone.slice(2, 5)}) ${phone.slice(5, 8)}-${phone.slice(8)}` : text;
}
