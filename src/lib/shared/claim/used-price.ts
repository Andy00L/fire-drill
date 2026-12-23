/**
 * How many years a thing keeps some value, from United Policyholders, a US non-profit for people with insurance claims.
 * Null means that it does not lose value with age.
 * https://uphelp.org/wp-content/uploads/2020/09/UP-Depreciation-Schedule.pdf
 */
const USEFUL_LIFE_YEARS = {
  clothes: 4,
  shoes: 3,
  computer: 5,
  "game console": 5,
  electronics: 10,
  appliance: 10,
  furniture: 10,
  "sports gear": 10,
  "power tool": 10,
  book: 10,
  camera: 20,
  instrument: 20,
  kitchenware: 20,
  "hand tool": 20,
  luggage: 20,
  antique: null,
  jewelry: null,
  cash: null,
} as const satisfies Record<string, number | null>;

export type ThingType = keyof typeof USEFUL_LIFE_YEARS;

type AgedThing = { type: ThingType; priceCents: number; ageYears: number };

/** The price new, minus an equal part for each year of use. Insurers use their own tables, so this is an estimate. */
export const estimateUsedPrice = ({ type, priceCents, ageYears }: AgedThing) => {
  const lifeYears = USEFUL_LIFE_YEARS[type];
  if (lifeYears === null) return priceCents;
  const shareLeft = Math.min(1, Math.max(0, 1 - ageYears / lifeYears));
  return Math.round(priceCents * shareLeft);
};
