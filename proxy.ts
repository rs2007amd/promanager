import { auth } from "@/auth";
import { NextResponse } from "next/server";

export const proxy = auth((req) => {
  const session = req.auth;
  const path = req.nextUrl.pathname;

  if (!session) {
    // Remember where they were going so login can send them back
    const login = new URL("/login", req.nextUrl);
    login.searchParams.set("callbackUrl", path + req.nextUrl.search);
    return NextResponse.redirect(login);
  }

  if (session.user.role === "MANAGER_PENDING") {
    const twoStep = new URL("/two-step", req.nextUrl);
    twoStep.searchParams.set("callbackUrl", path + req.nextUrl.search);
    return NextResponse.redirect(twoStep);
  }

  if (path.startsWith("/manager") && session.user.role !== "MANAGER") {
    return NextResponse.redirect(new URL("/tenant", req.nextUrl));
  }

  if (path.startsWith("/tenant") && session.user.role !== "TENANT") {
    return NextResponse.redirect(new URL("/manager", req.nextUrl));
  }
});

export const config = {
  matcher: ["/manager/:path*", "/tenant/:path*"],
};
