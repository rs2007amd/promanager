// The visitor's address, used only to count sign-in attempts. Vercel sets
// these headers itself and overwrites anything the visitor sends, so they
// can be trusted there. Behind another proxy, make sure it does the same.
export function clientIp(headers: Headers): string | null {
  const raw =
    headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for") ?? headers.get("x-real-ip");
  const ip = raw?.split(",")[0].trim().toLowerCase();
  return ip ? groupIp(ip) : null;
}

// One IPv6 customer usually controls a whole /64 block, so count the block;
// otherwise a bot could switch address for every attempt.
function groupIp(ip: string): string {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  if (!ip.includes(":")) return ip;

  const [head, tail] = ip.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - start.length - end.length);
  const groups = [...start, ...Array<string>(zeros).fill("0"), ...end];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
