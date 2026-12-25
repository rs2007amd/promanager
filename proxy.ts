import { auth } from "@/auth";
import { NextResponse } from "next/server";
import { homeFor } from "@/lib/roles";

export const proxy = auth((req) => {
  const session = req.auth;
  const path = req.nextUrl.pathname;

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
});

export const config = {
  matcher: ["/admin/:path*", "/manager/:path*", "/tenant/:path*"],
};
