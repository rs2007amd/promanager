// What the Terms (/terms) and Privacy Policy (/privacy) have in common.
// Before customers sign up: fill in every [PLACEHOLDER], have a lawyer review
// both pages, then set LEGAL_DRAFT to false. lib/legal.test.tsx fails if the
// draft notice is gone while a placeholder is left.
//
// Both pages also promise things that the app doesn't do by itself. Someone has
// to do these by hand, or the text has to change:
// - email owners before a new price, or an important change to either page
// - email the owner about a breach of their company's data
// - send a company its data, or delete it, when the owner asks by email
// - delete a removed contractor's details when the company asks, and pass
//   requests from tenants and contractors on to the company
// And these are settings in the Stripe Dashboard, see "Plans and billing" in the
// README: cancelling at the end of the period, retrying failed payments and then
// ending the subscription.

export const LEGAL_DRAFT: boolean = true;

// Change this whenever either text changes. It is kept with each sign-up.
export const LEGAL_UPDATED = "December 31, 2026";

export const legal = {
  business: "[BUSINESS LEGAL NAME]",
  email: "[CONTACT EMAIL]",
  address: "[MAILING ADDRESS]",
  state: "[GOVERNING STATE]",
};
