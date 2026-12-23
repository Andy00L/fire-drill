import { describe, expect, test } from "bun:test";
import { readClauses } from "@/lib/shared/policy/outline";
import { readPolicy } from "@/lib/shared/policy/reading";
import { CAR_POLICY, EVERY_CAUSE_POLICY, LISTED_CAUSES_POLICY } from "./example-policies";

const readOrFail = (pages: string[]) => {
  const reading = readPolicy(pages);
  if (!reading.ok) throw new Error(reading.detail);
  return reading.value;
};

describe("a policy that lists the causes it covers", () => {
  const reading = readOrFail(LISTED_CAUSES_POLICY);

  test("finds each covered cause, across a page break and a glued number", () => {
    expect(reading.fire?.quote).toBe("Fire or lightning.");
    expect(reading.theft?.quote).toStartWith("Theft, including attempted theft");
    expect(reading.theft?.quote).toEndWith("likely that the property has been stolen.");
    expect(reading.pipe).toMatchObject({ stance: "covers", page: 3 });
    expect(reading.pipe?.introduction).toStartWith("We insure for direct physical loss");
    expect(reading.everything).toBeNull();
  });

  test("knows that a flood sits in the list of exclusions", () => {
    expect(reading.flood).toMatchObject({
      stance: "excludes",
      quote: "flood, surface water, waves or overflow of a body of water;",
    });
  });

  test("reads the amounts of the special limits", () => {
    expect(reading.cash?.cents).toBe(200_00);
    expect(reading.stolenJewelry?.cents).toBe(1_500_00);
    expect(reading.jewelry).toBeNull();
    expect(reading.workAtHome?.cents).toBe(2_500_00);
    expect(reading.workAway?.cents).toBe(500_00);
  });

  test("finds what the customer has to show and what is taken off", () => {
    expect(reading.proof?.quote).toStartWith("Attach all bills, receipts");
    expect(reading.usedPrice?.quote).toContain("settled at actual cash value");
    expect(reading.deductible?.quote).toContain("exceeds the deductible");
    expect(reading.lost).toBeNull();
  });
});

describe("a policy that covers every cause except the excluded ones", () => {
  const reading = readOrFail(EVERY_CAUSE_POLICY);

  test("finds the sentence that covers every cause, and what it leaves out", () => {
    expect(reading.fire).toBeNull();
    expect(reading.everything?.quote).toStartWith("We insure against risk of direct physical loss");
    expect(reading.lost).toMatchObject({ stance: "excludes", quote: "caused by mysterious disappearance;" });
  });

  test("leaves the amount empty when the policy prints it on the first page", () => {
    expect(reading.cash).toMatchObject({ quote: "Money, bank notes and coins.", cents: null });
    expect(reading.stolenJewelry?.cents).toBeNull();
  });
});

test("a car policy is refused, although it covers fire and theft", () => {
  expect(readPolicy(CAR_POLICY)).toMatchObject({ ok: false, reason: "not-a-home-policy" });
  expect(readPolicy([])).toMatchObject({ ok: false, reason: "not-a-home-policy" });
});

describe("the outline of a policy", () => {
  test("goes back to the introduction when the sentence ends after its list", () => {
    const clauses = readClauses(["We settle losses to:\na. awnings;\nb. carpets;\nat actual cash value.\nWe pay in dollars."]);
    expect(clauses.map(({ text }) => text)).toEqual([
      "awnings;",
      "carpets;",
      "We settle losses to: \u2026 at actual cash value.",
      "We pay in dollars.",
    ]);
  });

  test("keeps the introduction after a passage in capitals, and drops it after a heading in capitals", () => {
    const list = "We do not cover loss from the following:\n1. Earthquake.\nTHIS INCLUDES A LOSS\nFROM A LANDSLIDE.\n2. Flood.";
    const clauses = readClauses([`${list}\nCONDITIONS\nYou must call us.`]);
    expect(clauses.find(({ text }) => text === "Flood.")?.leads).toEqual(["We do not cover loss from the following:"]);
    expect(clauses.find(({ text }) => text === "You must call us.")?.leads).toEqual([]);
  });
});
