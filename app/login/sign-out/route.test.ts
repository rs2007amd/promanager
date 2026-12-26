import { expect, it, vi } from "vitest";
import { POST } from "./route";

const signOut = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ signOut }));

const post = (from?: string) =>
  POST(new Request("https://x.test/login/sign-out", { method: "POST", headers: from ? { "sec-fetch-site": from } : {} }));

it("signs out from our own pages, but not from another site", async () => {
  for (const from of ["cross-site", "same-site", "none"]) expect((await post(from)).status).toBe(403);
  expect(signOut).not.toHaveBeenCalled();

  for (const from of ["same-origin", undefined]) {
    const res = await post(from);
    expect([res.status, res.headers.get("location")]).toEqual([303, "/login"]);
  }
  expect(signOut).toHaveBeenCalledTimes(2);
});
