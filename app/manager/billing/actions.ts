"use server";

import { redirect } from "next/navigation";
import { requireCompany } from "@/lib/authz";
import { openPortal, startSubscription, type LinkResult } from "@/lib/billing";
import type { FormState } from "@/lib/form-state";

const messages: Record<Extract<LinkResult, { refused: string }>["refused"], string> = {
  not_ready: "Subscriptions aren't available right now. Please try again later.",
  not_owner: "Only the company's owner can do this.",
  internal: "This company is never billed.",
  subscribed: "Your company is already subscribed. Reload the page.",
  no_customer: "There is nothing to manage yet. Subscribe first.",
};

async function open(link: (companyId: string, userId: string) => Promise<LinkResult>): Promise<FormState> {
  const { user, company } = await requireCompany();
  let result: LinkResult;
  try {
    result = await link(company.id, user.id);
  } catch (error) {
    console.error(`[billing] Stripe's page could not be opened for company ${company.id}`, error);
    return { error: "Stripe couldn't be reached. Please try again in a minute." };
  }
  if ("refused" in result) return { error: messages[result.refused] };
  redirect(result.url);
}

export async function subscribe(_prev: FormState): Promise<FormState> {
  return open(startSubscription);
}

export async function manageBilling(_prev: FormState): Promise<FormState> {
  return open(openPortal);
}
