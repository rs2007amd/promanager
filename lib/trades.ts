import type { Trade } from "./generated/prisma/enums";

// Safe to use in the browser

export const trades: Record<Trade, string> = {
  PLUMBER: "Plumber",
  ELECTRICIAN: "Electrician",
  HVAC: "HVAC",
  HANDYMAN: "Handyman",
  APPLIANCE_REPAIR: "Appliance repair",
  LOCKSMITH: "Locksmith",
  PEST_CONTROL: "Pest control",
  GENERAL_MAINTENANCE: "General maintenance",
  OTHER: "Other",
};

export const tradeOptions = (Object.keys(trades) as Trade[]).map((value) => ({ value, label: trades[value] }));
// "Other" is nothing to search a map for
export const searchTrades = tradeOptions.filter((t) => t.value !== "OTHER");

export const isTrade = (value: unknown): value is Trade => typeof value === "string" && Object.hasOwn(trades, value);

// The first match wins, so the more particular ones come first: a dishwasher
// that leaks is for appliance repair, and a water heater for a plumber
const clues: [Trade, RegExp][] = [
  ["PEST_CONTROL", /\b(pests?|roach(es)?|cockroach(es)?|ants?|mouse|mice|rats?|rodents?|bed ?bugs?|termites?|wasps?|bugs?|insects?|spiders?)\b/],
  ["LOCKSMITH", /\b(locks?|locked|deadbolts?|keys?|locksmith)\b/],
  ["APPLIANCE_REPAIR", /\b(refrigerators?|fridges?|freezer|ovens?|stoves?|dishwashers?|washers?|washing machine|dryers?|microwaves?|appliances?|garbage disposal)\b/],
  ["PLUMBER", /\b(leak(s|ing|y)?|water|faucets?|taps?|pipes?|toilets?|sinks?|drains?|showers?|bathtubs?|tub|clog(ged)?|sewage|plumb(er|ing))\b/],
  ["HVAC", /\b(hvac|ac|a\/c|air condition(er|ing)|heat(ing|er)?|furnace|thermostat|boiler|vents?)\b/],
  ["ELECTRICIAN", /\b(electric(al|ity|ian)?|outlets?|sockets?|breakers?|lights?|lighting|wir(es?|ing)|sparks?|sparking|power|light switch(es)?)\b/],
  ["HANDYMAN", /\b(doors?|windows?|blinds?|shel(f|ves)|cabinets?|walls?|holes?|paint(ing)?|tiles?|screens?|fence|handles?|hinges?)\b/],
];

// The title says more than the details
export function guessTrade(title: string, description: string): Trade {
  for (const text of [title, description]) {
    const found = clues.find(([, words]) => words.test(text.toLowerCase()));
    if (found) return found[0];
  }
  return "GENERAL_MAINTENANCE";
}

// Google's documented address for a search. Holds the property's address, but
// never the unit or the tenant.
export function nearbyUrl(trade: Trade, address: string): string {
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: `${trades[trade]} near ${address}` })}`;
}
