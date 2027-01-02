import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { LogoIcon } from "@/components/icons";
import { justChosePassword } from "@/lib/change-password";
import { TWO_STEP_MINUTES, hasTwoStep, newSetupInfo } from "@/lib/two-step";
import { OfferTwoStep } from "./offer-two-step";

export const metadata: Metadata = { title: "Two-step login" };

// Right after joining. Doesn't ask for the password again, so only while they
// have just chosen it; later they turn this on from the Security page.
export default async function JoinTwoStepPage() {
  const user = (await auth())?.user;
  if (!user) redirect("/login");
  if (user.role === "TWO_STEP_PENDING") redirect("/two-step");
  if (user.role !== "TENANT" || !(await justChosePassword(user.id, TWO_STEP_MINUTES))) redirect("/");
  // No redirect once it is on: the recovery codes are still on the screen then
  const setup = (await hasTwoStep(user.id)) ? null : newSetupInfo(user.id, user.email ?? "");

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-8">
        <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
          <LogoIcon className="size-5" />
        </span>
        <OfferTwoStep setup={setup} />
      </div>
    </main>
  );
}
