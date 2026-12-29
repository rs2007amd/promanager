import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { compressPhoto } from "./photos";
import { guessTrade, nearbyUrl } from "./trades";
import { formatVisit, insuranceWarning, jobStatus, linkExpiry, readVisit, visitOf } from "./visits";

const now = new Date("2027-01-10T15:00:00Z");
const visit = { date: new Date("2027-01-12T00:00:00Z"), start: 540, end: 690 };
const job = { visitDate: visit.date, visitStart: 540, visitEnd: 690 };
const noVisit = { visitDate: null, visitStart: null, visitEnd: null };

describe("statuses", () => {
  it("come from the request and its visit, and old ones in progress are assigned", () => {
    expect(jobStatus("OPEN", null)).toBe("OPEN");
    expect(jobStatus("IN_PROGRESS", null)).toBe("ASSIGNED");
    expect(jobStatus("IN_PROGRESS", noVisit)).toBe("ASSIGNED");
    expect(jobStatus("IN_PROGRESS", job)).toBe("SCHEDULED");
    expect(jobStatus("RESOLVED", job)).toBe("COMPLETED");
  });
});

describe("visits", () => {
  it("are read and shown exactly as typed", () => {
    const { visit: read } = readVisit("2027-01-12", "09:00", "11:30", now) as { visit: typeof visit };
    expect(read).toEqual(visit);
    expect(visitOf(job)).toEqual(visit);
    expect(formatVisit(read)).toBe("Tue, Jan 12, 2027, 9:00 AM to 11:30 AM");
    expect(formatVisit({ ...visit, start: 0, end: 750 })).toContain("12:00 AM to 12:30 PM");
  });

  it("need a real date and window, all or nothing", () => {
    expect(readVisit("", "", "", now)).toEqual({ visit: null });
    const wrong = [["2027-01-12", "", ""], ["", "09:00", "10:00"], ["2027-02-30", "09:00", "10:00"], ["2027-01-08", "09:00", "10:00"], ["2029-01-12", "09:00", "10:00"], ["2027-01-12", "10:00", "10:00"], ["2027-01-12", "11:00", "10:00"], ["2027-01-12", "25:00", "26:00"]];
    for (const [d, s, e] of wrong) expect([d, s, e, "error" in readVisit(d, s, e, now)]).toEqual([d, s, e, true]);
    // Still yesterday somewhere
    expect(readVisit("2027-01-09", "09:00", "10:00", now)).toHaveProperty("visit.start", 540);
  });

  it("keep the link working for 14 days after, or 30 days without one", () => {
    expect(linkExpiry(visit, now).toISOString()).toBe("2027-01-28T00:00:00.000Z");
    expect(linkExpiry(null, now).toISOString()).toBe("2027-02-09T15:00:00.000Z");
  });
});

it("warns about insurance that expired, or will have by the visit", () => {
  expect(insuranceWarning(null, "2027-01-10")).toBeNull();
  expect(insuranceWarning("2027-01-10", "2027-01-10")).toBeNull();
  expect(insuranceWarning("2027-01-09", "2027-01-10")).toBe("Insurance expired");
  expect(insuranceWarning("2027-01-11", "2027-01-10", "2027-01-12")).toBe("Insurance expires before the visit");
  expect(insuranceWarning("2027-01-12", "2027-01-10", "2027-01-12")).toBeNull();
});

describe("finding someone nearby", () => {
  it("guesses the trade", () => {
    const guesses = {
      "Kitchen faucet dripping": "PLUMBER", "AC not cooling": "HVAC", "Outlet sparks": "ELECTRICIAN", "Dishwasher leaks": "APPLIANCE_REPAIR",
      "Front door lock is stuck": "LOCKSMITH", "Mice in the attic": "PEST_CONTROL", "Broken bedroom blind": "HANDYMAN", "Something is odd": "GENERAL_MAINTENANCE",
    };
    for (const [title, trade] of Object.entries(guesses)) expect([title, guessTrade(title, "Please help")]).toEqual([title, trade]);
    expect(guessTrade("Help please", "The toilet is clogged")).toBe("PLUMBER");
    expect(guessTrade("Heater is broken", "Water is fine")).toBe("HVAC");
  });

  it("only gives Google the trade and the address", () => {
    const url = new URL(nearbyUrl("PLUMBER", "1 Main & 2nd #3, Town, AL 36104"));
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/search/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ api: "1", query: "Plumber near 1 Main & 2nd #3, Town, AL 36104" });
  });
});

describe("photos", () => {
  const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#336699" } });

  it("are made smaller, turned upright, and lose what the camera hid in them", async () => {
    const original = await picture(4000, 2000).jpeg().withExif({ IFD0: { Make: "SecretCam" }, IFD3: { GPSLatitude: "32/1 22/1 0/1" } }).withMetadata({ orientation: 6 }).toBuffer();
    expect((await sharp(original).metadata()).exif).toBeTruthy();
    const small = await compressPhoto(new Blob([new Uint8Array(original)]));
    const after = await sharp(small!).metadata();
    expect(after).toMatchObject({ format: "jpeg", width: 800, height: 1600 });
    expect(after.exif).toBeUndefined();
  });

  it("are refused if they aren't photos", async () => {
    expect(await compressPhoto(new Blob(["<script>alert(1)</script>"], { type: "image/png" }))).toBeNull();
    expect(await compressPhoto(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'], { type: "image/png" }))).toBeNull();
    expect(await compressPhoto(new Blob([new Uint8Array(await picture(9, 9).gif().toBuffer())], { type: "image/png" }))).toBeNull();
    expect(await compressPhoto(new Blob([new Uint8Array(await picture(9, 9).webp().toBuffer())]))).toBeTruthy();
  });
});
