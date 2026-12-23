import { introducesList, readClauses, type Clause } from "./outline";

type Stance = "covers" | "excludes";

/** A sentence of the policy, word for word, and the one that introduces the list it sits in. */
export type Sentence = { quote: string; introduction: string; page: number };
type Ruling = Sentence & { stance: Stance };
/** Some policies name the limit and print its amount on the declarations page. Then the cents are null. */
export type Limit = Sentence & { cents: number | null };

type Points = [words: RegExp, points: number][];

export type Wording = {
  /** The sentence has to match each of these. */
  sentence: RegExp[];
  never?: RegExp[];
  /** The sentence and its introductions, read together, have to match each of these. */
  passage?: RegExp[];
  neverInPassage?: RegExp[];
  /** Points for the words that mark the right sentence when several match. */
  points?: Points;
  passagePoints?: Points;
};

type Candidate<Answer> = { answer: Answer; sentence: string; passage: string };

const EXCLUDES =
  /\bwe (?:do|will|shall) not(?::| (?:cover|insure|pay|provide))|\bdo(?:es)? not (?:cover|insure|include|apply)|(?<!\bif )\bnot (?:covered|insured)\b|\bexclusions?\b|\b(?:is|are) (?:always )?excluded\b/i;
const COVERS =
  /\bwe (?:will |also |shall )*(?:insure|cover|pay|provide)\b|perils? (?:we )?(?:insured?|covered)|losses (?:we cover|insured)|this peril (?:means|includes)|\b(?:is|are|will be|be) (?:covered|insured)\b|(?:following|these|listed) (?:perils|causes)|causes of loss/i;
const REFERS_BACK = /^this\b|\bsuch property\b/i;
const CONDITION_AT_START = /^subject to\b[^,]*,/i;
const DEFINITION = /^([A-Z][A-Za-z ]{2,40}?)\s*[-\u2013]?\s*means\b/;

export const AMOUNT = /\$\s?(\d{1,3}(?:\s?,\s?\d{3})+|\d+)/;
const LEADS_WITH_AMOUNT = 4;
const LIMIT_ON_DECLARATIONS = /^(?!.*\bincrease\b).*\blimits?\b[^.]*\bdeclarations\b/i;

/** Policies put quotation marks around every defined word, even "we". */
const dropQuotationMarks = (text: string) => text.replace(/["“”]/g, "");

const readStance = (sentence: string): Stance | null => {
  const words = dropQuotationMarks(sentence).replace(CONDITION_AT_START, "");
  const excludesAt = words.search(EXCLUDES);
  const coversAt = words.search(COVERS);
  if (excludesAt < 0 && coversAt < 0) return null;
  return coversAt < 0 || (excludesAt >= 0 && excludesAt <= coversAt) ? "excludes" : "covers";
};

const readCents = (sentence: string) => {
  const [, digits] = AMOUNT.exec(sentence) ?? [];
  return digits === undefined ? null : Number(digits.replace(/\D/g, "")) * 100;
};

/** "Such loss is excluded regardless of:" explains the exclusion before it and introduces no list of its own. */
const isExplanation = (lead: string) =>
  /\bregardless of\b|\bwhether\b|\bby way of example\b/i.test(lead) && !/\bfollowing\b|\bbelow\b/i.test(lead);

const findRulingLead = (leads: string[]) => {
  const rulings = leads.filter((lead) => readStance(lead) !== null);
  const statements = rulings.filter((lead) => !isExplanation(lead));
  return statements.findLast(introducesList) ?? statements.at(-1) ?? rulings.at(-1);
};

/** Some policies define "water damage" in one place and exclude it in another. */
const findUseOfTerm = (leads: string[], clauses: Clause[]) => {
  const [, term] = leads.map((lead) => DEFINITION.exec(dropQuotationMarks(lead))).findLast((found) => found !== null) ?? [];
  if (term === undefined) return undefined;
  const mentionsTerm = new RegExp(`\\b${term}\\b`, "i");
  return clauses.find(({ text }) => mentionsTerm.test(text) && !DEFINITION.test(text) && readStance(text) !== null)?.text;
};

const countPoints = (text: string, points: Points = []) =>
  points.reduce((sum, [words, worth]) => sum + (words.test(text) ? worth : 0), 0);

const joinPassage = (...parts: (string | undefined)[]) => dropQuotationMarks(parts.filter(Boolean).join(" "));

const isWorded = (text: string, required: RegExp[] = [], banned: RegExp[] = []) =>
  required.every((pattern) => pattern.test(text)) && !banned.some((pattern) => pattern.test(text));

const pickBest = <Answer extends Sentence>(wording: Wording, candidates: Candidate<Answer>[]): Answer | null => {
  let best: { answer: Answer; score: number } | null = null;
  for (const { answer, sentence, passage } of candidates) {
    if (!isWorded(sentence, wording.sentence, wording.never)) continue;
    if (!isWorded(passage, wording.passage, wording.neverInPassage)) continue;
    const score = countPoints(sentence, wording.points) + countPoints(passage, wording.passagePoints);
    if (best === null || score > best.score) best = { answer, score };
  }
  return best?.answer ?? null;
};

/** Reads a policy once, then finds the sentence that best answers each question. */
export const searchPolicy = (pages: string[]) => {
  const clauses = readClauses(pages);
  const rulings: Candidate<Ruling>[] = [];
  const limits: Candidate<Limit>[] = [];
  const conditions: Candidate<Sentence>[] = [];

  clauses.forEach(({ text: quote, leads, page }, index) => {
    const listLead = leads.findLast(introducesList);
    const introduction = listLead ?? "";
    const reference = REFERS_BACK.test(quote) ? clauses[index - 1]?.text : undefined;
    const sentence = dropQuotationMarks(quote);
    const passage = joinPassage(...leads.slice(-2), listLead, reference, quote);
    conditions.push({ answer: { quote, introduction, page }, sentence, passage });

    const ownStance = readStance(quote);
    const rulingLead = findRulingLead(leads) ?? findUseOfTerm(leads, clauses);
    const stance = ownStance ?? readStance(rulingLead ?? "");
    if (stance !== null) {
      rulings.push({
        answer: { quote, introduction: rulingLead ?? "", page, stance },
        sentence,
        passage: joinPassage(rulingLead, passage),
      });
    }

    const nearLeads = leads.slice(-LEADS_WITH_AMOUNT);
    const amountLead = nearLeads.findLast((lead) => AMOUNT.test(lead));
    const declaredLead = nearLeads.findLast((lead) => LIMIT_ON_DECLARATIONS.test(lead));
    const ownCents = readCents(quote);
    const limitLead = ownCents === null ? (amountLead ?? declaredLead) : introduction;
    const saysNotCovered = ownCents === null && ownStance === "excludes";
    if (limitLead !== undefined && !saysNotCovered) {
      limits.push({
        answer: { quote, introduction: limitLead, page, cents: ownCents ?? readCents(limitLead) },
        sentence,
        passage: joinPassage(limitLead, passage),
      });
    }
  });

  return {
    findRuling: (wanted: Stance, wording: Wording) =>
      pickBest(
        wording,
        rulings.filter(({ answer }) => answer.stance === wanted),
      ),
    findLimit: (wording: Wording) => pickBest(wording, limits),
    findCondition: (wording: Wording) => pickBest(wording, conditions),
  };
};
