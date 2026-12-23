import { extractTextItems } from "unpdf";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";

type Piece = { str: string; x: number; y: number; width: number; fontSize: number };
type Row = Piece[];

const FEWEST_LETTERS_PER_PAGE = 100;
const MOST_GLUED_WORDS = 0.001;
const FEWEST_ROWS_PER_COLUMN = 8;
const FEWEST_MARGIN_HEADINGS = 2;
const MOST_FULL_WIDTH_ROWS = 0.25;
const GUTTER_STEP = 2;
const TALLEST_LINE = 1.4;
const FEWEST_REPEATS = 3;
const FEWEST_REPEATED_LETTERS = 4;
const REPEATED_WORD_PAGES = 0.2;
const REPEATED_LETTER_PAGES = 0.5;

const endOf = ({ x, width }: Piece) => x + width;

/** Page headers, footers and watermarks: the same words at the same place on several pages. */
const dropRepeats = (pages: Piece[][]): Piece[][] => {
  const describePlace = ({ str, x, y }: Piece) =>
    [str.replace(/\d+/g, "#"), Math.round(x / 10), Math.round(y / 4)].join("|");
  const repeats = new Map<string, number>();
  for (const page of pages) {
    new Set(page.map(describePlace)).forEach((place) => repeats.set(place, (repeats.get(place) ?? 0) + 1));
  }
  const isRepeated = (piece: Piece) => {
    const isWord = piece.str.replace(/[^A-Za-z0-9]/g, "").length >= FEWEST_REPEATED_LETTERS;
    const fewestPages = pages.length * (isWord ? REPEATED_WORD_PAGES : REPEATED_LETTER_PAGES);
    return (repeats.get(describePlace(piece)) ?? 0) >= Math.max(FEWEST_REPEATS, fewestPages);
  };
  return pages.map((page) => page.filter((piece) => !isRepeated(piece)));
};

const groupRows = (pieces: Piece[]): Row[] => {
  const rows: Row[] = [];
  for (const piece of pieces.toSorted((first, second) => second.y - first.y)) {
    const row = rows.at(-1);
    const [head] = row ?? [];
    if (row && head && Math.abs(head.y - piece.y) <= piece.fontSize / 2) row.push(piece);
    else rows.push([piece]);
  }
  return rows.map((row) => row.toSorted((first, second) => first.x - second.x));
};

const PAGE_NUMBER = "(?:page\\s*)?\\d{1,3}(?:\\s*of\\s*\\d{1,3})?(?:\\s+[A-Z]{1,4}-?\\d{2,5})?";
const FORM_CODE = "[A-Z]{1,3}\\d?-?\\d{4,}[-\\dA-Z]*";
const PAGE_LABEL = new RegExp(`^[^\\w$]*(?:${PAGE_NUMBER}|${FORM_CODE}|\\d{1,3} pages)[^\\w$]*$`, "i");
const isPageLabel = (row: Row) => PAGE_LABEL.test(row.map(({ str }) => str).join(" "));

const dropPageLabels = (rows: Row[]) => {
  const first = rows.findIndex((row) => !isPageLabel(row));
  const last = rows.findLastIndex((row) => !isPageLabel(row));
  return first < 0 ? [] : rows.slice(first, last + 1);
};

const crosses = (row: Row, gutter: number) => row.some((piece) => piece.x < gutter - 1 && endOf(piece) > gutter + 1);
const takeLeft = (row: Row, gutter: number) => row.filter((piece) => piece.x < gutter);
const takeRight = (row: Row, gutter: number) => row.filter((piece) => piece.x >= gutter);
const hasWords = (row: Row) => /[A-Za-z]{3}/.test(row.map(({ str }) => str).join(" "));

/** Finds an empty strip that runs down the page between two shares of its width. */
const findGutter = (rows: Row[], from: number, to: number, fewestLeft: number) => {
  const pieces = rows.flat();
  const left = Math.min(...pieces.map((piece) => piece.x));
  const width = Math.max(...pieces.map(endOf)) - left;
  const strips = Array.from(
    { length: Math.max(0, Math.floor((width * (to - from)) / GUTTER_STEP)) },
    (_unused, step) => left + width * from + step * GUTTER_STEP,
  );
  const crossings = strips.map((strip) => rows.filter((row) => crosses(row, strip)).length);
  const fewest = Math.min(...crossings);
  const clearest = strips.filter((_strip, step) => crossings[step] === fewest);
  const gutter = clearest[Math.floor(clearest.length / 2)];
  if (gutter === undefined || fewest > rows.length * MOST_FULL_WIDTH_ROWS) return null;

  const sides = rows.filter((row) => !crosses(row, gutter));
  const hasBothSides =
    sides.filter((row) => hasWords(takeLeft(row, gutter))).length >= fewestLeft &&
    sides.filter((row) => hasWords(takeRight(row, gutter))).length >= FEWEST_ROWS_PER_COLUMN;
  return hasBothSides ? gutter : null;
};

const readColumns = (rows: Row[], gutter: number): Row[] => {
  const ordered: Row[] = [];
  let band: Row[] = [];
  const closeBand = () => {
    ordered.push(...band.map((row) => takeLeft(row, gutter)), ...band.map((row) => takeRight(row, gutter)));
    band = [];
  };
  for (const row of rows) {
    if (!crosses(row, gutter)) {
      band.push(row);
      continue;
    }
    closeBand();
    ordered.push(row);
  }
  closeBand();
  return ordered;
};

const startsWithMarker = ([head]: Row) => /^\(?\w{1,3}[.)]/.test(head?.str.trim() ?? "");

const continuesHeading = (above: Row | undefined, below: Row) => {
  const [first] = above ?? [];
  const [second] = below;
  if (!first || !second || startsWithMarker(below)) return false;
  return first.y - second.y <= second.fontSize * TALLEST_LINE;
};

/** A heading in the margin can be several rows tall. It comes out whole, before the text next to its first row. */
const readMargin = (rows: Row[], gutter: number): Row[] => {
  const headingAt = new Map<Row, Row>();
  let block: { firstRow: Row; lastPart: Row } | null = null;
  for (const row of rows) {
    const part = crosses(row, gutter) ? [] : takeLeft(row, gutter);
    if (part.length === 0) continue;
    const firstRow: Row = block && continuesHeading(block.lastPart, part) ? block.firstRow : row;
    headingAt.set(firstRow, [...(headingAt.get(firstRow) ?? []), ...part]);
    block = { firstRow, lastPart: part };
  }
  return rows.flatMap((row) => (crosses(row, gutter) ? [row] : [headingAt.get(row) ?? [], takeRight(row, gutter)]));
};

const orderRows = (rows: Row[]) => {
  if (rows.length === 0) return rows;
  const middle = findGutter(rows, 0.3, 0.7, FEWEST_ROWS_PER_COLUMN);
  if (middle !== null) return readColumns(rows, middle);
  const margin = findGutter(rows, 0.1, 0.3, FEWEST_MARGIN_HEADINGS);
  return margin === null ? rows : readMargin(rows, margin);
};

/** A wide gap inside a row separates two cells of a table. */
const writeRow = (row: Row) =>
  row.reduce((text, piece, position) => {
    const previous = row[position - 1];
    const isSameRow = previous !== undefined && Math.abs(previous.y - piece.y) <= piece.fontSize / 2;
    const gap = previous && isSameRow ? piece.x - endOf(previous) : piece.fontSize;
    const separator = position === 0 ? "" : gap > piece.fontSize * 2 ? "\n" : gap > piece.fontSize / 8 ? " " : "";
    return `${text}${separator}${piece.str}`;
  }, "");

const writePage = (pieces: Piece[]) =>
  orderRows(dropPageLabels(groupRows(pieces)))
    .filter((row) => row.length > 0)
    .map(writeRow)
    .join("\n");

/** Some scanned policies carry a hidden text with the words of two columns run together. */
const isScrambled = (text: string) => {
  const words = text.split(/\s+/);
  return words.filter((word) => /[a-z]{18,}/.test(word)).length > words.length * MOST_GLUED_WORDS;
};

type PdfFailure = "not-readable" | "only-pictures" | "scrambled";

/** Reads the text of each page on this device, column by column. Nothing is uploaded. */
export const readPdfPages = async (file: Uint8Array): Promise<Outcome<string[], PdfFailure>> => {
  try {
    const { items } = await extractTextItems(file);
    const pieces = items.map((page) =>
      page.filter(({ str }) => str.trim() !== "").map((piece) => ({ ...piece, str: piece.str.normalize("NFKC") })),
    );
    const pages = dropRepeats(pieces).map(writePage);
    const text = pages.join("\n");
    const letters = text.replace(/\s/g, "").length;
    if (letters < pages.length * FEWEST_LETTERS_PER_PAGE) {
      return fail("only-pictures", `${letters} letters on ${pages.length} pages`);
    }
    return isScrambled(text) ? fail("scrambled", `words run together on ${pages.length} pages`) : succeed(pages);
  } catch (error) {
    return fail("not-readable", describeError(error));
  }
};
