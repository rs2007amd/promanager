import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";
import { LEGAL_DRAFT, legal } from "./legal";

const pages = { terms: renderToStaticMarkup(<TermsPage />), privacy: renderToStaticMarkup(<PrivacyPage />) };

it("says it is a draft for as long as it is one", () => {
  for (const html of Object.values(pages)) expect(html.includes("Draft, not yet reviewed by a lawyer")).toBe(LEGAL_DRAFT);
});

it("has no placeholder left once it isn't a draft", () => {
  const left = Object.values(legal).filter((value) => value.startsWith("["));
  if (!LEGAL_DRAFT) expect(left).toEqual([]);
  for (const value of left) expect(Object.values(pages).join()).toContain(value);
});
