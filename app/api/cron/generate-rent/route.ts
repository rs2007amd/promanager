import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { generateRent } from "@/lib/generate-rent";

export async function GET(req: Request) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return NextResponse.json(await generateRent());
}
