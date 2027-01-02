// What was typed in the New lease form, kept in this browser tab while they go
// and invite a tenant. Never in the address, which ends up in the browser's
// history and in server logs. Gone when the tab closes or the lease is saved.

const fields = ["tenantId", "unitId", "startDate", "endDate", "rentAmount", "securityDeposit", "dueDay"] as const;

// Per person, so someone else who signs in on this tab doesn't get it
const keyFor = (userId: string) => `new-lease:${userId}`;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// The browser can refuse storage altogether. The form then works as it would
// without a draft.
function quietly<T>(work: (store: Store) => T, store?: Store): T | undefined {
  try {
    return work(store ?? window.sessionStorage);
  } catch {
    return undefined;
  }
}

export function saveLeaseDraft(userId: string, form: FormData, store?: Store): void {
  const draft = Object.fromEntries(fields.map((name) => [name, String(form.get(name) ?? "")]));
  quietly((s) => s.setItem(keyFor(userId), JSON.stringify(draft)), store);
}

export function readLeaseDraft(userId: string, store?: Store): Partial<Record<(typeof fields)[number], string>> {
  const saved = quietly((s) => JSON.parse(s.getItem(keyFor(userId)) ?? "{}") as Record<string, unknown> | null, store);
  return Object.fromEntries(fields.flatMap((name) => (typeof saved?.[name] === "string" ? [[name, saved[name]]] : [])));
}

export function clearLeaseDraft(userId: string, store?: Store): void {
  quietly((s) => s.removeItem(keyFor(userId)), store);
}
