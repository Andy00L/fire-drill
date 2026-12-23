/** One sentence of a policy, with the sentences that introduce the list or section it sits in. The closest one comes last. */
export type Clause = { text: string; leads: string[]; page: number };

type Marker = { style: string; ordinal: number };
type Line = { text: string; page: number; isRunningCapitals: boolean };
type PageStart = { position: number; page: number };
type OpenItem = Marker & { text: string; leads: string[]; pageStarts: PageStart[] };

const TITLE_BREAK = "\u2029";
const LIST_LEFT_OUT = " \u2026";
const LONGEST_HEADING = 80;
const MOST_HEADING_ROWS = 5;
const LEAD_SENTENCES = 5;

const SECTION: Marker = { style: "SECTION", ordinal: 0 };
const TITLE: Marker = { style: "Title", ordinal: 0 };

const ROMAN_NUMERALS = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
const MARKER = /^(\(?)([ivx]{2,4}|[A-Za-z]|\d{1,2})([.)])(?:\s+(?=\S)|(?=\$))/;
const LONE_MARKER = /^\(?(?:[ivx]{1,4}|[A-Za-z]|\d{1,2})[.)]$/;
const DOTTED_LINE = /\.{4,}|(?:\. ){4,}/;
const COMPLETE_TEXT = new RegExp(`(?:^|[.;:]|${TITLE_BREAK})$`);

export const introducesList = (sentence: string) => /\bfollowing\b|\bbelow\b|:$/i.test(sentence);

const readMarkers = (line: string): { markers: Marker[]; rest: string } | null => {
  const [whole, opening = "", label = "", closing = ""] = MARKER.exec(line) ?? [];
  if (!whole) return null;
  const nameStyle = (kind: string) => `${opening}${kind}${closing}`;
  const markers: Marker[] = [];
  if (/^\d/.test(label)) markers.push({ style: nameStyle("1"), ordinal: Number(label) });
  if (/^[a-z]$/.test(label)) markers.push({ style: nameStyle("a"), ordinal: label.charCodeAt(0) - 96 });
  if (/^[A-Z]$/.test(label)) markers.push({ style: nameStyle("A"), ordinal: label.charCodeAt(0) - 64 });
  const roman = ROMAN_NUMERALS.indexOf(label);
  if (roman >= 0) markers.push({ style: nameStyle("i"), ordinal: roman + 1 });
  return { markers, rest: line.slice(whole.length) };
};

/** Some files print a marker away from its dot or against the next word, as in "viii .falling" and "12.Discharge". */
const separateMarker = (line: string) => line.replace(/^(\(?)([ivx]{2,4}|\d{1,2}) ?([.)])(?=[A-Za-z]{2})/, "$1$2$3 ");

const joinLoneMarkers = (lines: string[]) =>
  lines.flatMap((line, position) => {
    if (LONE_MARKER.test(line) && position < lines.length - 1) return [];
    const previous = lines[position - 1];
    return [previous && LONE_MARKER.test(previous) ? `${previous} ${line}` : line];
  });

const isUpperCase = (line: string) => !/[a-z]/.test(line);

/** Some policies print whole provisions in capitals. Those lines look like headings and are not. */
const markRunningCapitals = (lines: string[]) => {
  const areCapitals = lines.map((line) => isUpperCase(readMarkers(line)?.rest ?? line));
  return lines.map((_line, position) => {
    const start = areCapitals.lastIndexOf(false, position) + 1;
    const nextNormal = areCapitals.indexOf(false, position);
    const end = nextNormal < 0 ? lines.length : nextNormal;
    const rows = lines.slice(start, end);
    return position < end - 1 && (rows.length > MOST_HEADING_ROWS || rows.some((row) => /[.;]$/.test(row)));
  });
};

const readLines = (pages: string[]): Line[] =>
  pages.flatMap((page, index) => {
    const rows = page
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter((line) => /[A-Za-z0-9]/.test(line) && !DOTTED_LINE.test(line))
      .map((line) => separateMarker(line.replace(/ (?=[.,;:](?: |$))/g, "")));
    const lines = joinLoneMarkers(rows);
    const runningCapitals = markRunningCapitals(lines);
    return lines.map((text, position) => ({
      text,
      page: index + 1,
      isRunningCapitals: runningCapitals[position] === true,
    }));
  });

const isHeading = (line: string, nextLine: string | undefined) => {
  if (line.length > LONGEST_HEADING || /[.,;]$|[a-z][.;] /.test(line) || !/[A-Za-z]{4}/.test(line)) return false;
  if (/^(?:or|of|and)\b|\b(?:or|of|and|the|for|to|in|by|with|on|from)$/i.test(line)) return false;
  const longWords = line.match(/[A-Za-z]{4,}/g) ?? [];
  const isTitleCase = /^[A-Z]/.test(line) && longWords.every((word) => /^[A-Z]/.test(word));
  return isTitleCase && (nextLine === undefined || /^[A-Z"“(\d]/.test(nextLine) || readMarkers(nextLine) !== null);
};

/** Some policies print headings in the margin, and those land in the middle of a sentence. */
const interruptsSentence = (text: string, line: string, nextLine: string | undefined) =>
  /[a-z,]$/.test(text) && /^[A-Z][A-Z ]{3,}$/.test(line) && /^[a-z]/.test(nextLine ?? "");

/** After the last item, a line that goes on in lower case finishes the sentence that introduced the list. */
const closesList = (openItems: OpenItem[], line: string) => {
  const [parent, item] = openItems.slice(-2);
  return parent !== undefined && item !== undefined && item.ordinal > 1 && /;$/.test(item.text) && /^[a-z]/.test(line);
};

const collectWords = (lines: Line[]) =>
  new Set(lines.flatMap(({ text }) => text.toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g) ?? []));

/** A word cut at the end of a line comes back whole. The hyphen stays when the policy writes the word with one. */
const joinLine = (text: string, line: string, words: Set<string>) => {
  const [, left = ""] = /([A-Za-z]{2,})-$/.exec(text) ?? [];
  const [right] = (isUpperCase(left) ? /^[A-Z]+/ : /^[a-z]+/).exec(line) ?? [];
  if (left && right) {
    const isHyphenated =
      words.has(`${left}-${right}`.toLowerCase()) && !words.has(`${left}${right}`.toLowerCase());
    return `${isHyphenated ? text : text.slice(0, -1)}${line}`;
  }
  return text === "" || text.endsWith(TITLE_BREAK) ? `${text}${line}` : `${text} ${line}`;
};

const SENTENCE_END = `(?<=[A-Za-z0-9)”"'’][.:;])\\s+(?=[("“$A-Z])`;
const HEADING_END = `(?<=[A-Za-z)](?: --)?)\\s+(?=["“]?We["”]? (?:also |will )?(?:insure|cover|do not)\\b)`;
const SENTENCE_BREAK = new RegExp(`${TITLE_BREAK}|${SENTENCE_END}|${HEADING_END}`);

const splitSentences = (text: string) =>
  text
    .split(SENTENCE_BREAK)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "");

const writeClauses = ({ text, leads, pageStarts }: OpenItem): Clause[] => {
  const sentences = splitSentences(text);
  let position = 0;
  return sentences.map((sentence, index) => {
    position = text.indexOf(sentence, position);
    const page = pageStarts.findLast((start) => start.position <= position)?.page ?? 1;
    const introduction = sentences.slice(0, index).findLast(introducesList);
    return { text: sentence, leads: introduction ? [...leads, introduction] : leads, page };
  });
};

const startItem = ({ style, ordinal }: Marker, leads: string[]): OpenItem => ({
  style,
  ordinal,
  leads,
  text: "",
  pageStarts: [],
});

/** Rebuilds the outline of a policy, so that each sentence keeps the one that says whether its list covers or excludes. */
export const readClauses = (pages: string[]): Clause[] => {
  const lines = readLines(pages);
  const words = collectWords(lines);
  const clauses: Clause[] = [];
  const openItems = [startItem(SECTION, [])];

  const closeFrom = (depth: number) => openItems.splice(depth).forEach((item) => clauses.push(...writeClauses(item)));
  const leadsUnder = (parent: OpenItem | undefined) => {
    if (!parent) return [];
    const sentences = splitSentences(parent.text);
    const isNear = (position: number) => position >= sentences.length - LEAD_SENTENCES;
    return [...parent.leads, ...sentences.filter((sentence, position) => introducesList(sentence) || isNear(position))];
  };
  const findPrevious = (markers: Marker[]) =>
    openItems.findLastIndex((item) =>
      markers.some(({ style, ordinal }) => item.style === style && item.ordinal === ordinal - 1),
    );

  const openHeading = (line: string) => {
    if (isUpperCase(line)) {
      closeFrom(0);
      openItems.push(startItem(SECTION, []));
      return;
    }
    const section = openItems.findLast(({ style }) => style === SECTION.style);
    openItems.push(startItem(TITLE, leadsUnder(section)));
  };

  const openNumbered = (markers: Marker[]) => {
    const depth = findPrevious(markers);
    const previous = openItems[depth];
    if (previous) {
      closeFrom(depth);
      openItems.push(startItem({ style: previous.style, ordinal: previous.ordinal + 1 }, previous.leads));
      return true;
    }
    const first = markers.find(({ ordinal }) => ordinal === 1);
    if (first) openItems.push(startItem(first, leadsUnder(openItems.at(-1))));
    return first !== undefined;
  };

  lines.forEach(({ text: line, page, isRunningCapitals }, index) => {
    const nextLine = lines[index + 1]?.text;
    const looksLikeHeading = (words: string) => !isRunningCapitals && isHeading(words, nextLine);
    const textBefore = openItems.at(-1)?.text ?? "";
    if (interruptsSentence(textBefore, line, nextLine)) return;

    const numbered = readMarkers(line);
    const isNumbered = numbered !== null && openNumbered(numbered.markers);
    if (!isNumbered && looksLikeHeading(line) && COMPLETE_TEXT.test(textBefore)) openHeading(line);

    const isAfterList = numbered === null && closesList(openItems, line);
    if (isAfterList) closeFrom(openItems.length - 1);
    const current = openItems.at(-1);
    if (!current) return;
    if (isAfterList) current.text += LIST_LEFT_OUT;
    const rest = isNumbered ? numbered.rest : line;
    const isTitle = COMPLETE_TEXT.test(current.text) && looksLikeHeading(rest);
    if (current.pageStarts.at(-1)?.page !== page) current.pageStarts.push({ position: current.text.length, page });
    current.text = `${joinLine(current.text, rest, words)}${isTitle ? TITLE_BREAK : ""}`;
  });
  closeFrom(0);
  return clauses;
};
