import type { Limit, Sentence } from "../policy/passages";
import type { PolicyReading } from "../policy/reading";
import { estimateUsedPrice, type ThingType } from "./used-price";

export type Disaster = "fire" | "burst pipe" | "burglary" | "lost suitcase" | "flood";

export type Thing = {
  id: string;
  type: ThingType;
  /** What the same thing costs new today. */
  priceCents: number;
  ageYears: number;
  isBorrowed: boolean;
  isForWork: boolean;
  hasProof: boolean;
  /** Listed in the policy with its own amount, which insurers sell as an add-on. */
  isNamedInPolicy: boolean;
};

type LimitName = {
  [Question in keyof PolicyReading]: PolicyReading[Question] extends Limit | null ? Question : never;
}[keyof PolicyReading];

/** The numbers printed on the first page of a policy, the declarations page. The customer types them in. */
export type FirstPage = {
  contentsLimitCents: number;
  deductibleCents: number;
  hasReplacementCost: boolean;
  /** For the policies that name a limit and print its amount on the first page. */
  limitCents: Partial<Record<LimitName, number>>;
};

type Rule =
  | "cause covered"
  | "cause excluded"
  | "cause not on the list"
  | "may count as stolen"
  | "no sentence found"
  | "named in the policy"
  | "cash refused"
  | "no proof"
  | "limit"
  | "limit used up"
  | "limit amount missing"
  | "used price";

/** The sentence is null when the policy has none for that rule. */
type Reason = { rule: Rule; sentence: Sentence | null };

/** The first reason is the one that decides. A thing they will fight over carries the amount at stake. */
type Stamp = { thing: Thing; reasons: [Reason, ...Reason[]] } & (
  | { verdict: "paid" | "fight"; cents: number }
  | { verdict: "denied"; cents: 0 }
);

type Claim = {
  stamps: Stamp[];
  priceNewCents: number;
  paidCents: number;
  foughtCents: number;
  /** What is left of the paid things after the deductible and the limit for all belongings. */
  checkCents: number;
};

type Decision = { verdict: Stamp["verdict"]; reason: Reason };
type LimitChoice = LimitName | "none" | "unknown";

const decide = (verdict: Decision["verdict"], rule: Rule, sentence: Sentence | null): Decision => ({
  verdict,
  reason: { rule, sentence },
});

const decideLostSuitcase = (reading: PolicyReading): Decision => {
  if (reading.lost) return decide("denied", "cause excluded", reading.lost);
  if (reading.everything) return decide("paid", "cause covered", reading.everything);
  if (reading.likelyStolen) return decide("fight", "may count as stolen", reading.likelyStolen);
  return decide("denied", "cause not on the list", reading.fire);
};

const decideFlood = ({ flood, everything, fire }: PolicyReading): Decision => {
  if (flood === null) return decide("fight", "no sentence found", everything ?? fire);
  return flood.stance === "covers"
    ? decide("paid", "cause covered", flood)
    : decide("denied", "cause excluded", flood);
};

const decideCause = (disaster: Disaster, reading: PolicyReading): Decision => {
  if (disaster === "flood") return decideFlood(reading);
  if (disaster === "lost suitcase") return decideLostSuitcase(reading);
  const named = { fire: reading.fire, "burst pipe": reading.pipe, burglary: reading.theft }[disaster];
  const covering = named ?? reading.everything;
  return covering
    ? decide("paid", "cause covered", covering)
    : decide("fight", "no sentence found", reading.fire);
};

const firstFound = (reading: PolicyReading, ...names: LimitName[]): LimitChoice =>
  names.find((name) => reading[name] !== null) ?? "unknown";

const chooseJewelryLimit = (disaster: Disaster, reading: PolicyReading): LimitChoice => {
  if (disaster === "burglary" || disaster === "lost suitcase") return firstFound(reading, "stolenJewelry", "jewelry");
  const limit = firstFound(reading, "jewelry", "stolenJewelry");
  return limit === "stolenJewelry" ? "none" : limit;
};

const chooseWorkLimit = (thing: Thing, disaster: Disaster, reading: PolicyReading): LimitChoice => {
  const isAway = disaster === "lost suitcase";
  const isOnlyAtHome = /premises/i.test(reading.workComputer?.quote ?? "");
  if (thing.type === "computer" && reading.workComputer && !(isAway && isOnlyAtHome)) return "workComputer";
  if (thing.type === "computer" && reading.workComputerSpared && !reading.workComputer) return "none";
  return isAway ? firstFound(reading, "workAway", "workAtHome") : firstFound(reading, "workAtHome");
};

const chooseLimit = (thing: Thing, disaster: Disaster, reading: PolicyReading): LimitChoice => {
  if (thing.type === "cash") return firstFound(reading, "cash");
  if (thing.type === "jewelry") return chooseJewelryLimit(disaster, reading);
  return thing.isForWork ? chooseWorkLimit(thing, disaster, reading) : "none";
};

/** Decides what an insurer would pay for each lost thing, with the sentence of the policy behind each decision. */
export const stampHome = (loss: {
  disaster: Disaster;
  things: Thing[];
  reading: PolicyReading;
  firstPage: FirstPage;
}): Claim => {
  const { disaster, things, reading, firstPage } = loss;
  const cause = decideCause(disaster, reading);
  const paysNewPrice = firstPage.hasReplacementCost || (reading.newPrice !== null && reading.usedPrice === null);
  const spentCents = new Map<LimitName, number>();

  const readLimitCents = (name: LimitName) => reading[name]?.cents ?? firstPage.limitCents[name];

  const findDoubt = (thing: Thing, limit: LimitChoice): Reason | null => {
    if (cause.verdict === "fight") return cause.reason;
    if (thing.isBorrowed && !reading.borrowed) return { rule: "no sentence found", sentence: null };
    if (!thing.hasProof && reading.proof) return { rule: "no proof", sentence: reading.proof };
    if (limit === "none") return null;
    if (limit === "unknown") return { rule: "no sentence found", sentence: null };
    return readLimitCents(limit) === undefined ? { rule: "limit amount missing", sentence: reading[limit] } : null;
  };

  const applyLimit = (limit: LimitChoice, valueCents: number): { cents: number; reason: Reason | null } => {
    if (limit === "none" || limit === "unknown") return { cents: valueCents, reason: null };
    const limitCents = readLimitCents(limit) ?? valueCents;
    const alreadySpentCents = spentCents.get(limit) ?? 0;
    const cents = Math.min(valueCents, limitCents - alreadySpentCents);
    spentCents.set(limit, alreadySpentCents + cents);
    if (cents === valueCents) return { cents, reason: null };
    return { cents, reason: { rule: cents > 0 ? "limit" : "limit used up", sentence: reading[limit] } };
  };

  const deny = (thing: Thing, reason: Reason): Stamp => ({ thing, verdict: "denied", cents: 0, reasons: [reason] });

  const stampThing = (thing: Thing, limitChoice: LimitChoice, doubt: Reason | null): Stamp => {
    if (thing.isNamedInPolicy) {
      return { thing, verdict: "paid", cents: thing.priceCents, reasons: [{ rule: "named in the policy", sentence: null }] };
    }
    if (cause.verdict === "denied") return deny(thing, cause.reason);
    if (thing.type === "cash" && reading.cashRefused) return deny(thing, { rule: "cash refused", sentence: reading.cashRefused });

    const valueCents = paysNewPrice ? thing.priceCents : estimateUsedPrice(thing);
    const limit = applyLimit(limitChoice, valueCents);
    if (limit.reason?.rule === "limit used up") return deny(thing, limit.reason);

    const usedPrice: Reason | null =
      valueCents < thing.priceCents ? { rule: "used price", sentence: reading.usedPrice } : null;
    const [first = cause.reason, ...others] = [doubt, limit.reason, usedPrice, cause.reason]
      .filter((reason) => reason !== null)
      .filter((reason, position, reasons) => reasons.indexOf(reason) === position);
    return { thing, verdict: doubt ? "fight" : "paid", cents: limit.cents, reasons: [first, ...others] };
  };

  /** The sure things use up a shared limit before the doubtful ones. */
  const stampsById = new Map(
    things
      .map((thing) => ({ thing, limit: chooseLimit(thing, disaster, reading) }))
      .map(({ thing, limit }) => ({ thing, limit, doubt: findDoubt(thing, limit) }))
      .toSorted((first, second) => Number(first.doubt !== null) - Number(second.doubt !== null))
      .map(({ thing, limit, doubt }) => [thing.id, stampThing(thing, limit, doubt)]),
  );
  const stamps = things.flatMap(({ id }) => stampsById.get(id) ?? []);
  const sumCents = (wanted: Stamp["verdict"]) =>
    stamps.reduce((sum, { verdict, cents }) => sum + (verdict === wanted ? cents : 0), 0);
  const paidCents = sumCents("paid");
  return {
    stamps,
    priceNewCents: things.reduce((sum, { priceCents }) => sum + priceCents, 0),
    paidCents,
    foughtCents: sumCents("fight"),
    checkCents: Math.min(firstPage.contentsLimitCents, Math.max(0, paidCents - firstPage.deductibleCents)),
  };
};
