import { signOut } from "@/auth";

// For the maintenance page, which is plain HTML and can't use a Server Action.
// Under /login so that it stays open during maintenance.
export async function POST(req: Request) {
  // Only from our own pages, so another site can't sign people out. Older
  // browsers don't send this header; let them through.
  const from = req.headers.get("sec-fetch-site");
  if (from && from !== "same-origin") return new Response("Forbidden", { status: 403 });

  await signOut({ redirect: false });
  // 303 so the browser opens the next page normally instead of posting again
  return new Response(null, { status: 303, headers: { location: "/login" } });
}
