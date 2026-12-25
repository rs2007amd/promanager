import { describe, expect, it } from "vitest";
import { clientIp } from "./client-ip";

const ip = (headers: Record<string, string>) => clientIp(new Headers(headers));

describe("clientIp", () => {
  it("prefers Vercel's own header and takes the first address", () => {
    expect(ip({ "x-vercel-forwarded-for": "1.1.1.1", "x-forwarded-for": "2.2.2.2" })).toBe("1.1.1.1");
    expect(ip({ "x-forwarded-for": "2.2.2.2, 3.3.3.3" })).toBe("2.2.2.2");
  });

  it("returns null when there is no address", () => {
    expect(ip({})).toBeNull();
    expect(ip({ "x-forwarded-for": "" })).toBeNull();
  });

  it("groups IPv6 addresses by /64", () => {
    expect(ip({ "x-forwarded-for": "2001:db8:1:2:aaaa::1" })).toBe("2001:db8:1:2::/64");
    expect(ip({ "x-forwarded-for": "2001:0DB8:1:2:bbbb:0:0:9" })).toBe("2001:db8:1:2::/64");
    expect(ip({ "x-forwarded-for": "2001:db8::1" })).toBe("2001:db8:0:0::/64");
    expect(ip({ "x-forwarded-for": "::1" })).toBe("0:0:0:0::/64");
  });

  it("treats an IPv4 address written as IPv6 as IPv4", () => {
    expect(ip({ "x-forwarded-for": "::ffff:1.2.3.4" })).toBe("1.2.3.4");
  });
});
