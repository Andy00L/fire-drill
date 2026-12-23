import { describe, expect, test } from "bun:test";
import { stampHome, type Disaster, type FirstPage, type Thing } from "@/lib/shared/claim/stamp-home";
import { readPolicy } from "@/lib/shared/policy/reading";
import { EVERY_CAUSE_POLICY, LISTED_CAUSES_POLICY } from "../policy/example-policies";

const FIRST_PAGE: FirstPage = {
  contentsLimitCents: 30_000_00,
  deductibleCents: 500_00,
  hasReplacementCost: false,
  limitCents: {},
};

const describeThing = (id: string, details: Partial<Thing>): Thing => ({
  id,
  type: "furniture",
  priceCents: 1_000_00,
  ageYears: 0,
  isBorrowed: false,
  isForWork: false,
  hasProof: true,
  isNamedInPolicy: false,
  ...details,
});

const RING = describeThing("ring", { type: "jewelry", priceCents: 5_200_00, ageYears: 6 });
const CASH = describeThing("cash", { type: "cash", priceCents: 600_00 });
const SOFA = describeThing("sofa", { priceCents: 1_400_00, ageYears: 5 });

const claim = (disaster: Disaster, things: Thing[], pages = LISTED_CAUSES_POLICY, firstPage: Partial<FirstPage> = {}) => {
  const reading = readPolicy(pages);
  if (!reading.ok) throw new Error(reading.detail);
  return stampHome({ disaster, things, reading: reading.value, firstPage: { ...FIRST_PAGE, ...firstPage } });
};

const summarize = ({ stamps }: ReturnType<typeof claim>) =>
  stamps.map(({ thing, verdict, cents, reasons: [decisive] }) => [thing.id, verdict, cents, decisive.rule]);

describe("a fire", () => {
  test("pays the used price of the sofa and the full price of the ring, less the deductible", () => {
    const result = claim("fire", [SOFA, RING]);
    expect(summarize(result)).toEqual([
      ["sofa", "paid", 700_00, "used price"],
      ["ring", "paid", 5_200_00, "cause covered"],
    ]);
    expect(result).toMatchObject({ priceNewCents: 6_600_00, paidCents: 5_900_00, checkCents: 5_400_00 });
  });

  test("pays the price new when the first page says so, and never more than the limit for all belongings", () => {
    expect(claim("fire", [SOFA], LISTED_CAUSES_POLICY, { hasReplacementCost: true }).checkCents).toBe(900_00);
    expect(claim("fire", [SOFA, RING], LISTED_CAUSES_POLICY, { contentsLimitCents: 2_000_00 }).checkCents).toBe(2_000_00);
  });

  test("shares one limit between the things used for work", () => {
    const camera = describeThing("camera", { type: "camera", priceCents: 1_600_00, isForWork: true });
    const desk = describeThing("desk", { priceCents: 1_200_00, isForWork: true });
    expect(summarize(claim("fire", [camera, desk]))).toEqual([
      ["camera", "paid", 1_600_00, "cause covered"],
      ["desk", "paid", 900_00, "limit"],
    ]);
  });
});

describe("a burglary", () => {
  test("cuts the ring and the cash to their limits, with the sentence that sets them", () => {
    const { stamps } = claim("burglary", [RING, CASH]);
    expect(stamps[0]).toMatchObject({ verdict: "paid", cents: 1_500_00 });
    expect(stamps[0]?.reasons[0].sentence?.quote).toBe("$1,500 for loss by theft of jewelry, watches and furs.");
    expect(stamps[1]).toMatchObject({ verdict: "paid", cents: 200_00 });
  });

  test("gives nothing for a second ring, and pays the one with a proof first", () => {
    const secondRing = { ...RING, id: "second ring" };
    expect(summarize(claim("burglary", [{ ...RING, hasProof: false }, secondRing]))).toEqual([
      ["ring", "denied", 0, "limit used up"],
      ["second ring", "paid", 1_500_00, "limit"],
    ]);
  });

  test("becomes a fight without a proof, and pays in full once the ring is named in the policy", () => {
    const withoutProof = claim("burglary", [{ ...RING, hasProof: false }]);
    expect(summarize(withoutProof)).toEqual([["ring", "fight", 1_500_00, "no proof"]]);
    expect(withoutProof).toMatchObject({ paidCents: 0, foughtCents: 1_500_00, checkCents: 0 });
    expect(summarize(claim("burglary", [{ ...RING, isNamedInPolicy: true }]))).toEqual([
      ["ring", "paid", 5_200_00, "named in the policy"],
    ]);
  });

  test("asks for the amount that the policy prints on its first page", () => {
    expect(summarize(claim("burglary", [RING], EVERY_CAUSE_POLICY))).toEqual([
      ["ring", "fight", 5_200_00, "limit amount missing"],
    ]);
    expect(summarize(claim("burglary", [RING], EVERY_CAUSE_POLICY, { limitCents: { stolenJewelry: 3_000_00 } }))).toEqual([
      ["ring", "paid", 3_000_00, "limit"],
    ]);
  });
});

test("a flood is denied with the exclusion, unless the thing is named in the policy", () => {
  const { stamps, checkCents } = claim("flood", [SOFA]);
  expect(stamps[0]).toMatchObject({ verdict: "denied", cents: 0 });
  expect(stamps[0]?.reasons[0].sentence?.quote).toStartWith("flood, surface water");
  expect(checkCents).toBe(0);
});

test("a lost suitcase is a fight when the policy pays for likely theft, and denied when it excludes lost things", () => {
  expect(summarize(claim("lost suitcase", [SOFA]))).toEqual([["sofa", "fight", 700_00, "may count as stolen"]]);
  expect(summarize(claim("lost suitcase", [SOFA], EVERY_CAUSE_POLICY))).toEqual([["sofa", "denied", 0, "cause excluded"]]);
});
