import { expect, it, vi } from "vitest";
import { clearLeaseDraft, readLeaseDraft, saveLeaseDraft } from "./lease-draft";

function memory() {
  const kept = new Map<string, string>();
  return { kept, getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
}
const typed = { tenantId: "t1", unitId: "u1", startDate: "2027-02-01", endDate: "", rentAmount: "912.5", securityDeposit: "300", dueDay: "7" };
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};

it("keeps what was typed for the same person until the lease is saved", () => {
  const store = memory();
  saveLeaseDraft("ann", form({ ...typed, $ACTION_ID: "internal" }), store);
  expect(readLeaseDraft("ann", store)).toEqual(typed);
  expect(readLeaseDraft("bob", store)).toEqual({});
  clearLeaseDraft("ann", store);
  expect(store.kept.size).toBe(0);
  expect(readLeaseDraft("ann", store)).toEqual({});
});

it("does without when the browser has no storage, or something else is in it", () => {
  const refuse = () => {
    throw new Error("denied");
  };
  const blocked = { getItem: refuse, setItem: refuse, removeItem: refuse };
  saveLeaseDraft("ann", form(typed), blocked);
  expect(readLeaseDraft("ann", blocked)).toEqual({});
  clearLeaseDraft("ann", blocked);
  for (const odd of ["not json", "null", "[]", '{"dueDay":5,"other":"x"}']) expect(readLeaseDraft("ann", { ...memory(), getItem: vi.fn(() => odd) })).toEqual({});
});
