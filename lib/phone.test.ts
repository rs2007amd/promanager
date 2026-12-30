import { describe, expect, it } from "vitest";
import { PHONE_PATTERN, formatPhone, parsePhone } from "./phone";

const good = ["(614) 555-1234", "(614)555-1234", "614-555-1234", "614.555.1234", "614 555 1234", "6145551234", "+1 614 555 1234", "+16145551234", "1-614-555-1234", "+1 (614) 555-1234", "  614-555-1234 "];
const bad = ["", " ", "Miller", "614-555-123", "614-555-12345", "555-1234", "1234567", "2 614 555 1234", "+44 20 7946 0958", "614-555-CALL", "614-555-1234 x5", "(614 555-1234", "614) 555-1234", "014-555-1234", "614-155-1234", "+614-555-1234", "614-555-1234\n614-555-1234"];

describe("phone numbers", () => {
  it.each(good)("accepts %j and stores it in one format", (text) => {
    expect(parsePhone(text)).toBe("+16145551234");
    expect(formatPhone(text)).toBe("(614) 555-1234");
  });

  it.each(bad)("rejects %j and shows it unchanged", (text) => {
    expect(parsePhone(text)).toBeNull();
    expect(formatPhone(text)).toBe(text);
  });

  // Browsers read `pattern` with the v flag, which is stricter about escapes
  it("works the same as a browser pattern", () => {
    const pattern = new RegExp(`^(?:${PHONE_PATTERN})$`, "v");
    for (const text of good) expect(pattern.test(text)).toBe(true);
    for (const text of bad) expect(pattern.test(text)).toBe(false);
  });
});
