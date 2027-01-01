import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";
import { LEGAL_DRAFT, legal } from "./legal";
import { DAYS_AFTER_VISIT } from "./visits";

const pages = { terms: renderToStaticMarkup(<TermsPage />), privacy: renderToStaticMarkup(<PrivacyPage />) };

it("says it is a draft for as long as it is one", () => {
  for (const html of Object.values(pages)) expect(html.includes("Draft, not yet reviewed by a lawyer")).toBe(LEGAL_DRAFT);
});

it("covers contractors", () => {
  for (const html of Object.values(pages)) expect(html).toContain("ontractor");
  expect(pages.privacy).toContain("Google Maps");
  expect(pages.privacy).toContain(`for about ${DAYS_AFTER_VISIT} days after the visit`);
});

it("has no placeholder left once it isn't a draft", () => {
  const left = Object.values(legal).filter((value) => value.startsWith("["));
  if (!LEGAL_DRAFT) expect(left).toEqual([]);
  for (const value of left) expect(Object.values(pages).join()).toContain(value);
});
