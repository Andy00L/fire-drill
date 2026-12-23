import { fail, succeed, type Outcome } from "../outcome";
import { AMOUNT, searchPolicy, type Wording } from "./passages";

const ABOUT_THINGS: Wording["passagePoints"] = [
  [/personal property|coverage [bc]\b|property (?:described|covered|insured)|covered property|your property|property against/i, 4],
  [/personal property|coverage c\b/i, 1],
  [/collapse|credit card|fund transfer|outdoor|debris|water ?craft|refrigerat|liability|bodily injury/i, -3],
];
const BY_NAMED_CAUSE = /direct,? (?:physical )?loss|loss is caused by/i;
const EXTRA_COVERAGE = /\b(?:trees|shrubs|plants)\b|contact with water/i;
const OPTIONAL = /increased|optional|replaced by|is deleted|in return for/i;
const BY_THEFT = /\btheft\b|stolen|burglar/i;
const ABOUT_BUILDINGS =
  /^(?!.*(?:personal property|coverage [bc]\b)).*\b(?:buildings?|structures?|dwelling)\b/i;
const PAYS = /\bpay\b|payment|settled?\b/i;

const FLOOD: Wording = {
  sentence: [/\bfloods?\b|surface water|surface of the ground|overflow[^.;]{0,30}bod(?:y|ies) of water/i],
  never: [AMOUNT],
  points: [
    [/\bfloods?\b(?! control)/i, 4],
    [/surface water|surface of the ground/i, 1],
    [/\bwaves?\b/i, 1],
    [/\btid(?:es?|al)\b/i, 1],
    [/overflow/i, 1],
    [/bod(?:y|ies) of water|stream/i, 1],
    [/spray/i, 1],
  ],
  passagePoints: [[/personal property|coverage c\b/i, 1]],
};
const SAYS_COVERED = /\bcover(?:ed)?\b|\binsured?\b/i;

const FEWEST_ANSWERS = 8;

const answerQuestions = (pages: string[]) => {
  const { findRuling, findLimit, findCondition } = searchPolicy(pages);
  const fire = findRuling("covers", {
    sentence: [/^(?:sudden and accidental )?(?:direct loss by )?fire(?:,| or| and|[.;]|$)/i],
    never: [/department|extinguish|resulting/i],
    passage: [BY_NAMED_CAUSE],
    neverInPassage: [EXTRA_COVERAGE],
    points: [[/lightning/i, 1]],
    passagePoints: ABOUT_THINGS,
  });
  /** Most policies list the causes they cover. A few cover every cause except the ones they exclude. */
  const everything = findRuling("covers", {
    sentence: [
      /\bwe (?:will )?(?:insure|cover|pay)\b[^.;]{0,80}\bdirect\b[^.;]{0,50}\bloss\b/i,
      /coverages? (?:a, b,? and )?c\b|personal property|covered property|property described in section i\b/i,
    ],
    never: [/following|\bcaus(?:ed|es)\b|listed|below|\bcost\b|arising|involving|\bwhile\b|result|volcan/i],
    points: [[/coverages? (?:a, b,? and )?c\b|personal property/i, 1]],
  });
  return {
    fire,
    everything: fire === null ? everything : null,
    pipe: findRuling("covers", {
      sentence: [/\b(?:water|steam)\b/i, /discharge|overflow|escape|leakage/i, /plumbing/i],
      never: [/\bsump\b/i],
      passage: [BY_NAMED_CAUSE],
      neverInPassage: [/\b(?:trees|shrubs|plants)\b/i],
      points: [[/accidental|abrupt|sudden/i, 1]],
      passagePoints: ABOUT_THINGS,
    }),
    theft: findRuling("covers", {
      sentence: [/^(?:burglary|theft|robbery)\b/i],
      never: [/\$|theft of\b|misplac|jewel/i],
      passage: [BY_NAMED_CAUSE],
      neverInPassage: [EXTRA_COVERAGE],
      points: [[/attempted/i, 2]],
      passagePoints: ABOUT_THINGS,
    }),
    likelyStolen: findRuling("covers", {
      sentence: [/known (?:place|location)/i, /stolen|theft/i],
      never: [/\bkeys?\b/i],
    }),
    lost: findRuling("excludes", {
      sentence: [/mysterious|misplac|mislai|mislay|\blosing\b/i],
    }),
    flood:
      findRuling("excludes", FLOOD) ??
      findRuling("covers", { ...FLOOD, sentence: [...FLOOD.sentence, SAYS_COVERED] }),
    borrowed: findRuling("covers", {
      sentence: [/owned or used by|in the care of|someone else|\bothers\b|you do not own/i],
      never: [/animal|watercraft|injury|liab|property damage/i],
      passage: [/personal property/i],
      points: [[/owned or used by|owned by or in the care of|in your custody/i, 2], [/you do not own/i, 1]],
    }),

    cashRefused: findRuling("excludes", {
      sentence: [/\bmoney\b/i, /bank ?notes|bullion|coins/i],
      passage: [/property (?:we do )?not cover(?:ed)?|we do not cover/i],
    }),
    cash: findLimit({
      sentence: [/\bmoney\b/i, /bank ?notes|bullion|coins/i],
      never: [OPTIONAL],
      points: [[AMOUNT, 1]],
    }),
    jewelry: findLimit({
      sentence: [/jewel(?:le)?r ?y/i],
      never: [OPTIONAL],
      neverInPassage: [BY_THEFT],
      points: [[AMOUNT, 1], [/watches|stones|furs/i, 1]],
    }),
    stolenJewelry: findLimit({
      sentence: [/jewel(?:le)?r ?y|caused by theft, \$/i],
      never: [OPTIONAL],
      passage: [/jewel(?:le)?r ?y/i, BY_THEFT],
      points: [[AMOUNT, 1], [/watches|stones|furs/i, 1]],
    }),
    workAtHome: findLimit({
      sentence: [/property|\$/i],
      never: [/away from|\boff the|whether or not|increased|optional/i],
      passage: [/\bbusiness/i, /property/i],
      points: [[AMOUNT, 1], [/\bon (?:the |your )?(?:residence |insured )?premises|at your residence/i, 2]],
    }),
    workAway: findLimit({
      sentence: [/away from|\boff the/i],
      never: [/electronic|increased|optional/i],
      passage: [/\bbusiness/i, /property/i],
      points: [[AMOUNT, 1]],
    }),
    workComputer: findLimit({
      sentence: [/data processing|computer/i, /business/i, AMOUNT],
      never: [/not including|increased|optional|theft of any recording/i],
    }),
    workComputerSpared: findCondition({
      sentence: [/(?:not (?:include|apply to)|not including|other than) (?:computers|electronic data processing)/i],
      never: [OPTIONAL],
      passage: [/business/i],
    }),

    proof: findCondition({
      sentence: [/inventory|receipts|invoices|(?:make|give us) a (?:detailed )?list|(?:proof|statement) of loss/i],
      never: [/\bcards?\b|stored|merchandise|living|expenses incurred|rental|altered|repair or replace|we (?:receive|will)/i],
      points: [
        [/attach|justify|substantiate|figures/i, 1],
        [/receipts|invoices|\bbills\b/i, 2],
        [/inventory|\blist\b/i, 1],
      ],
      passagePoints: [[/you (?:must|shall|will)|duties|after (?:a )?loss/i, 1]],
    }),
    deductible: findCondition({
      sentence: [/deductible/i, /exceed|excess|\bover\b|subtract|deduct(?:ed|ing)?\b|\bless\b|minus|subject to the/i],
      never: [/living expense|uninhabitable|\bmeans\b/i],
      points: [[/we (?:will )?(?:only )?pay|we are liable|we cover/i, 2], [/covered property|covered loss|of the loss|of all loss/i, 1]],
    }),
    usedPrice: findCondition({
      sentence: [/actual cash value|market value/i],
      never: [/inventory|\blist\b|quantity|difference|\bmeans\b|apprais|not eligible|claim|excess of|\buntil\b|within|agree|returned|fences|\d% of|loss to the following types/i, ABOUT_BUILDINGS],
      passage: [PAYS],
      neverInPassage: [/\bpairs?\b|not eligible|antiques|\buntil you\b|loss to the following types/i, ABOUT_BUILDINGS],
      points: [
        [/(?:settled?|payment will be|paid) .{0,20}(?:at|on an?) actual cash value|^we will pay the actual cash value/i, 3],
        [/actual cash value/i, 1],
      ],
      passagePoints: [[/personal property|coverage [bc]\b/i, 2]],
    }),
    newPrice: findCondition({
      sentence: [
        /replacement cost|cost (?:of|to) (?:repair or )?replac|cost of repair or replacement|cost in excess of actual cash value/i,
        /\bpay\b|payment|settled?\b|\bat replacement cost\b/i,
      ],
      never: [/property of others|not eligible|\bmeans\b|grave|fuel|\bpairs?\b|more than the amount|^(?!.*in excess of actual cash value).*actual cash value|debris|building|dwelling|structure/i],
      passage: [PAYS, /personal property|covered property|coverages? (?:a, b,? (?:and|or) )?[bc]\b/i],
      neverInPassage: [/coverages? a (?:or|and)/i, ABOUT_BUILDINGS],
      points: [[/we will pay the (?:full )?cost/i, 2], [/personal property/i, 1]],
    }),
  };
};

/** The answer to each question, or null when the policy does not say. */
export type PolicyReading = ReturnType<typeof answerQuestions>;

/** Finds the sentences that decide a claim in a US home or renters policy. The questions follow the wording that insurers file with the states. */
export const readPolicy = (pages: string[]): Outcome<PolicyReading, "not-a-home-policy"> => {
  const reading = answerQuestions(pages);
  const answers = Object.values(reading).filter((answer) => answer !== null).length;
  const saysWhatItCovers = reading.fire !== null || reading.everything !== null;
  return saysWhatItCovers && answers >= FEWEST_ANSWERS
    ? succeed(reading)
    : fail("not-a-home-policy", `${answers} of ${Object.keys(reading).length} answers found`);
};
