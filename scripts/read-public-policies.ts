import { readPdfPages } from "@/lib/browser/policy/read-pdf";
import type { Sentence } from "@/lib/shared/policy/passages";
import { readPolicy, type PolicyReading } from "@/lib/shared/policy/reading";
import { PUBLIC_POLICIES } from "./public-policies";

const FOLDER = ".data/policies";
const DOWNLOADS_AT_ONCE = 6;
const DOWNLOAD_TIMEOUT_MS = 60_000;

const [wantedName = ""] = process.argv.slice(2);
const policies = Object.entries(PUBLIC_POLICIES)
  .filter(([name]) => name.toLowerCase().includes(wantedName.toLowerCase()))
  .map(([name, url]) => ({ name, url, path: `${FOLDER}/${url.split("/").at(-1)}` }));

const download = async ({ url, path }: (typeof policies)[number]) => {
  if (await Bun.file(path).exists()) return;
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) }).catch(() => null);
  if (response?.ok) await Bun.write(path, await response.arrayBuffer());
  else console.log(`[download] ${url} answered ${response?.status ?? "nothing"}`);
};

const readFile = async (path: string) => {
  if (!(await Bun.file(path).exists())) return null;
  const pages = await readPdfPages(await Bun.file(path).bytes());
  return pages.ok ? readPolicy(pages.value) : pages;
};

const describeAmount = (limit: PolicyReading["cash"]) => {
  if (limit === null) return "not found";
  return limit.cents === null ? "on the first page" : `$${limit.cents / 100}`;
};

const describeReading = (reading: PolicyReading) => {
  const { cashRefused, cash, stolenJewelry, jewelry, flood } = reading;
  const answers = Object.values(reading).filter((answer) => answer !== null).length;
  return [
    `${answers} answers`,
    `cash ${cashRefused ? "refused" : describeAmount(cash)}`,
    `stolen ring ${describeAmount(stolenJewelry ?? jewelry)}`,
    `flood ${flood?.stance ?? "not found"}`,
  ].join(", ");
};

const printSentences = (reading: PolicyReading) => {
  const answers: [string, Sentence | null][] = Object.entries(reading);
  for (const [question, answer] of answers) {
    console.log(`\n${question}`);
    console.log(answer ? `  page ${answer.page}: ${answer.introduction}\n  > ${answer.quote}` : "  not found");
  }
};

for (let start = 0; start < policies.length; start += DOWNLOADS_AT_ONCE) {
  await Promise.all(policies.slice(start, start + DOWNLOADS_AT_ONCE).map(download));
}

let readCount = 0;
for (const { name, path } of policies) {
  const reading = await readFile(path);
  if (reading?.ok) readCount += 1;
  console.log(`${name.padEnd(50)} ${reading?.ok ? describeReading(reading.value) : `refused: ${reading?.reason ?? "no file"}`}`);
  if (reading?.ok && policies.length === 1) printSentences(reading.value);
}
console.log(`\n[readPublicPolicies] read ${readCount} of ${policies.length} policies`);
