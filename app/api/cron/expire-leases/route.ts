import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { expireLeases } from "@/lib/expire-leases";
import { deleteExpiredLimits } from "@/lib/rate-limit";

export async function GET(req: Request) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ended = await expireLeases();

  // Daily tidy-up of old sign-in counters; never fails the lease job
  try {
    await deleteExpiredLimits();
  } catch (error) {
    console.error("Expired rate limits could not be deleted", error);
  }

  return NextResponse.json({ ended });
}
