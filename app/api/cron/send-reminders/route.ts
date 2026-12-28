import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runPlans } from "@/lib/run-plans";
import { sendReminders } from "@/lib/send-reminders";

export async function GET(req: Request) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await sendReminders();

  // Trials and subscriptions; never fails the rent reminders
  let plans = null;
  try {
    plans = await runPlans();
  } catch (error) {
    console.error("Plans could not be checked", error);
  }

  return NextResponse.json({ ...result, plans });
}
