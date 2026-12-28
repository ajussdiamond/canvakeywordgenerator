import { readFile, writeFile } from "node:fs/promises";

/** Column order of the sample CSV in Canva's upload page (filename must match the file exactly). */
export const COLUMNS = ["filename", "title", "keywords", "Artist", "locale", "description"] as const;
export type Row = Record<(typeof COLUMNS)[number], string>;

function cell(value: string): string {
  const v = value.replace(/\r?\n/g, " ").trim();
  return /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** UTF-8, no BOM, LF line endings (Canva advises against CSVs made on Windows). */
export async function writeCsv(file: string, rows: Row[]): Promise<void> {
  const lines = [COLUMNS.join(","), ...rows.map((r) => COLUMNS.map((c) => cell(r[c] ?? "")).join(","))];
  await writeFile(file, lines.join("\n") + "\n", "utf8");
}

/** Minimal CSV reader for files this tool wrote, so a second run can skip finished images. */
export async function readCsv(file: string): Promise<Row[]> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return [];
  }
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { record.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      record.push(field); field = "";
      if (record.some((f) => f !== "")) records.push(record);
      record = [];
    } else field += ch;
  }
  if (field !== "" || record.length) { record.push(field); records.push(record); }
  const [header, ...body] = records;
  if (!header) return [];
  return body.map((r) => Object.fromEntries(COLUMNS.map((c) => [c, r[header.indexOf(c)] ?? ""])) as Row);
}
