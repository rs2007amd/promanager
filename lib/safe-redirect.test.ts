import { describe, expect, it } from "vitest";
import { pathAfterFirstStep, pathForRole, safeRedirectPath } from "./safe-redirect";

describe("safeRedirectPath", () => {
  it("keeps same-site paths with query and hash", () => {
    expect(safeRedirectPath("/manager/leases/abc")).toBe("/manager/leases/abc");
    expect(safeRedirectPath("/tenant/payments?x=1#top")).toBe("/tenant/payments?x=1#top");
  });

  it.each([
    undefined,
    null,
    123,
    "",
    "manager",
    "https://evil.example/x",
    "//evil.example/x",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "/login",
    "/login?callbackUrl=/manager",
  ])("falls back to / for %s", (raw) => {
    expect(safeRedirectPath(raw)).toBe("/");
  });

  it("uses a custom fallback", () => {
    expect(safeRedirectPath("https://evil.example", "/home")).toBe("/home");
  });
});

describe("pathForRole", () => {
  it("keeps a path inside the user's own area", () => {
    expect(pathForRole("/manager/leases?x=1", "MANAGER")).toBe("/manager/leases?x=1");
    expect(pathForRole("/tenant/payments", "TENANT")).toBe("/tenant/payments");
    expect(pathForRole("/", "TENANT")).toBe("/");
  });

  it("sends users away from the other role's area", () => {
    expect(pathForRole("/manager/properties", "TENANT")).toBe("/");
    expect(pathForRole("/manager", "TENANT")).toBe("/");
    expect(pathForRole("/tenant", "MANAGER")).toBe("/");
    expect(pathForRole("/tenant/payments", undefined)).toBe("/");
  });

  it("does not confuse similar-looking paths", () => {
    expect(pathForRole("/managers-guide", "TENANT")).toBe("/managers-guide");
  });
});

describe("pathAfterFirstStep", () => {
  it("sends managers to the second step and remembers the page", () => {
    expect(pathAfterFirstStep("/", "MANAGER")).toBe("/two-step");
    expect(pathAfterFirstStep("/tenant", "MANAGER")).toBe("/two-step");
    expect(pathAfterFirstStep("/manager/leases?x=1", "MANAGER")).toBe("/two-step?callbackUrl=%2Fmanager%2Fleases%3Fx%3D1");
  });

  it("leaves tenants as they were", () => {
    expect(pathAfterFirstStep("/tenant/payments", "TENANT")).toBe("/tenant/payments");
    expect(pathAfterFirstStep("/manager", "TENANT")).toBe("/");
  });
});

describe("admin area", () => {
  it("is only for admins, who also have a second step", () => {
    expect(pathForRole("/admin/history", "ADMIN")).toBe("/admin/history");
    expect(pathForRole("/admin", "MANAGER")).toBe("/");
    expect(pathForRole("/admin?q=a", "TENANT")).toBe("/");
    expect(pathForRole("/manager", "ADMIN")).toBe("/");
    expect(pathAfterFirstStep("/admin/history", "ADMIN")).toBe("/two-step?callbackUrl=%2Fadmin%2Fhistory");
  });
});
