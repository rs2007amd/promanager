import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { disableUnused } from "@/lib/disable-unused";
import { expireLeases } from "@/lib/expire-leases";
import { deleteExpiredLimits } from "@/lib/rate-limit";
import { deleteExpiredSignups } from "@/lib/signup";

export async function GET(req: Request) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const leases = await expireLeases();

  // Daily tidy-up of old sign-in counters and sign-up links; never fails the lease job
  try {
    await deleteExpiredLimits();
    await deleteExpiredSignups();
  } catch (error) {
    console.error("Expired rate limits and sign-ups could not be deleted", error);
  }

  // After leases have ended, so a tenant's status is up to date
  let unused = null;
  try {
    unused = await disableUnused();
  } catch (error) {
    console.error("Unused accounts could not be checked", error);
  }

  return NextResponse.json({ ...leases, unused });
}
