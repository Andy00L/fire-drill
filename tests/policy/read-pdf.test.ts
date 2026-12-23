import { describe, expect, test } from "bun:test";
import { readPdfPages } from "@/lib/browser/policy/read-pdf";

type Line = { left: number; top: number; text: string };

const writePdf = (pages: Line[][]) => {
  const pageNumbers = pages.map((_lines, index) => 4 + index * 2);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageNumbers.map((number) => `${number} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...pages.flatMap((lines, index) => {
      const content = lines.map(({ left, top, text }) => `BT /F1 10 Tf ${left} ${792 - top} Td (${text}) Tj ET`).join("\n");
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      ];
    }),
  ].map((object, index) => `${index + 1} 0 obj\n${object}\nendobj\n`);
  const header = "%PDF-1.4\n";
  const offsets = objects.map((_object, index) => header.length + objects.slice(0, index).join("").length);
  const table = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  const size = objects.length + 1;
  const body = header + objects.join("");
  const ending = `xref\n0 ${size}\n0000000000 65535 f \n${table}trailer\n<< /Root 1 0 R /Size ${size} >>\nstartxref\n${body.length}\n%%EOF`;
  return new TextEncoder().encode(body + ending);
};

const writeColumn = (left: number, name: string): Line[] =>
  Array.from({ length: 12 }, (_unused, index) => ({ left, top: 100 + index * 14, text: `${name} column line ${index + 1}` }));

describe("reading a policy PDF on the phone", () => {
  test("reads the left column before the right one, without page headers and numbers", async () => {
    const pages = ["first", "second", "third"].map((name, index) => [
      { left: 50, top: 40, text: "Example Insurance Company" },
      ...writeColumn(50, `${name} left`),
      ...writeColumn(330, `${name} right`),
      { left: 300, top: 760, text: `Page ${index + 1}` },
    ]);
    const result = await readPdfPages(writePdf(pages));
    if (!result.ok) throw new Error(result.detail);
    const [firstPage = ""] = result.value;
    expect(result.value).toHaveLength(3);
    expect(firstPage.split("\n")).toEqual(
      [...writeColumn(50, "first left"), ...writeColumn(330, "first right")].map(({ text }) => text),
    );
  });

  test("says why a file cannot be read", async () => {
    expect(await readPdfPages(writePdf([[], []]))).toMatchObject({ ok: false, reason: "only-pictures" });
    expect(await readPdfPages(new TextEncoder().encode("this is not a PDF"))).toMatchObject({ ok: false, reason: "not-readable" });
  });
});
