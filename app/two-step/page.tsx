import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { renderSVG } from "uqr";
import { auth, signOut } from "@/auth";
import { LogoIcon } from "@/components/icons";
import { base32, totpUri } from "@/lib/totp";
import { hasTwoStep, newSetup } from "@/lib/two-step";
import { CodeForm, SetupForm } from "./two-step-forms";

export const metadata: Metadata = {
  title: "Two-step login",
};

export default async function TwoStepPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
}) {
  const session = await auth();
  if (!session) redirect("/login");
  if (session.user.role !== "TWO_STEP_PENDING") redirect("/");

  const { id, email } = session.user;
  const { callbackUrl: raw } = await searchParams;
  const callbackUrl = typeof raw === "string" ? raw : undefined;

  return (
    <main className="flex min-h-screen flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-8">
        <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
          <LogoIcon className="size-5" />
        </span>

        {(await hasTwoStep(id)) ? <CodeForm callbackUrl={callbackUrl} /> : <Setup userId={id} email={email ?? ""} callbackUrl={callbackUrl} />}

        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
          className="text-center text-xs text-muted"
        >
          Signing in as <span className="font-medium break-all text-foreground">{email}</span>.{" "}
          <button className="cursor-pointer font-medium text-brand hover:underline">Use another account</button>
        </form>
      </div>
    </main>
  );
}

function Setup({ userId, email, callbackUrl }: { userId: string; email: string; callbackUrl?: string }) {
  const { secret, sealed } = newSetup(userId);
  const uri = totpUri(secret, email);
  return (
    <SetupForm
      initial={{ sealed, uri, qrSvg: renderSVG(uri, { border: 2 }), key: base32(secret).match(/.{4}/g)!.join(" ") }}
      callbackUrl={callbackUrl}
    />
  );
}
