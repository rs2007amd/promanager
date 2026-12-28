import type { Session } from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { maintenanceOn, maintenancePage, openDuringMaintenance } from "@/lib/maintenance";
import { homeFor } from "@/lib/roles";

// The site also answers on the addresses Vercel gives it. Passkeys only work on
// the real one, so send people there. The matcher below leaves out the Stripe
// webhook and the scheduled jobs, which don't follow redirects.
function realAddress(req: NextRequest): URL | null {
  if (process.env.VERCEL_ENV !== "production" || !process.env.NEXT_PUBLIC_APP_URL) return null;
  const real = new URL(process.env.NEXT_PUBLIC_APP_URL);
  const host = (req.headers.get("host") ?? "").toLowerCase();
  if (!host.endsWith(".vercel.app") || real.hostname.endsWith(".vercel.app")) return null;
  // Set part by part: joined into one, a path like "//other.site" would lead there
  real.pathname = req.nextUrl.pathname;
  real.search = req.nextUrl.search;
  return real;
}

const inArea = (path: string) => /^\/(admin|manager|tenant)(\/|$)/.test(path);

type SignedInRequest = NextRequest & { auth: Session | null };

function checkArea(req: SignedInRequest) {
  const session = req.auth;
  const path = req.nextUrl.pathname;
  if (!inArea(path)) return;

  if (!session) {
    // Remember where they were going so login can send them back
    const login = new URL("/login", req.nextUrl);
    login.searchParams.set("callbackUrl", path + req.nextUrl.search);
    return NextResponse.redirect(login);
  }

  if (session.user.role === "TWO_STEP_PENDING") {
    const twoStep = new URL("/two-step", req.nextUrl);
    twoStep.searchParams.set("callbackUrl", path + req.nextUrl.search);
    return NextResponse.redirect(twoStep);
  }

  // Each role only has its own area
  const home = homeFor(session.user.role);
  if (path !== home && !path.startsWith(`${home}/`)) {
    return NextResponse.redirect(new URL(home, req.nextUrl));
  }
}

const withSession = auth((req) => {
  if (maintenanceOn() && req.auth?.user.role !== "ADMIN") return maintenancePage({ signedIn: !!req.auth });
  return checkArea(req);
}) as unknown as (req: NextRequest, event: NextFetchEvent) => Promise<Response>;

export async function proxy(req: NextRequest, event: NextFetchEvent) {
  const moved = realAddress(req);
  if (moved) return NextResponse.redirect(moved);
  const path = req.nextUrl.pathname;
  if (maintenanceOn()) {
    if (openDuringMaintenance(path)) return;
    try {
      return await withSession(req, event);
    } catch (error) {
      // For example when the database is what's being worked on
      console.error("Could not check who is signed in during maintenance", error);
      return maintenancePage({ signedIn: false });
    }
  }
  // Other pages look up the session themselves if they need it
  if (inArea(path)) return withSession(req, event);
}

export const config = {
  // Everything except the app's own files, and the Stripe webhooks and scheduled
  // jobs, which have to keep working during maintenance
  matcher: ["/((?!_next/static/|_next/image|favicon\\.ico$|api/webhooks/stripe(?:-billing)?$|api/cron/).*)"],
};
