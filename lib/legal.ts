// What the Terms (/terms) and Privacy Policy (/privacy) have in common.
// Before customers sign up: fill in every [PLACEHOLDER], have a lawyer review
// both pages, then set LEGAL_DRAFT to false. lib/legal.test.tsx fails if the
// draft notice is gone while a placeholder is left.

export const LEGAL_DRAFT: boolean = true;

// Change this whenever either text changes. It is kept with each sign-up.
export const LEGAL_UPDATED = "December 28, 2026";

export const legal = {
  business: "[BUSINESS LEGAL NAME]",
  email: "[CONTACT EMAIL]",
  address: "[MAILING ADDRESS]",
  state: "[GOVERNING STATE]",
};
