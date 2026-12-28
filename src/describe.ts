import { spawn } from "node:child_process";

export interface Metadata {
  title: string;
  keywords: string[];
  description: string;
}

export interface Options {
  model: string;
  minKeywords: number;
  maxKeywords: number;
  context?: string;
  timeoutSec: number;
}

/** Thrown when Claude Code says the plan's usage limit (or a rate limit) was hit: the run should stop. */
export class LimitError extends Error {}

const SCHEMA = JSON.stringify({
  type: "object",
  additionalProperties: false,
  required: ["title", "keywords", "description"],
  properties: {
    title: { type: "string", description: "Unique English title in title case, 3 to 8 words" },
    keywords: { type: "array", items: { type: "string" }, description: "Lowercase English keywords, most important first" },
    description: { type: "string", description: "One plain sentence describing the illustration" },
  },
});

function systemPrompt(o: Options): string {
  return `You write search metadata for illustrations that a creator uploads to Canva as Canva Creator elements.
Look at the image with the Read tool (the user gives its path), then answer only with the structured output. Do nothing else.

Canva users find elements by typing short searches like "watercolor flower", "beach summer" or "cute cat". Write what those people would type.

Title
- English, 3 to 8 words, specific to this image (subject + style), e.g. "Watercolor Frangipani Flower Bouquet".
- Title case: capitalise main words; keep articles, conjunctions and prepositions (a, an, the, and, or, of, in, on, with, for, to) lowercase unless first.
- No file names, numbers, emoji, quotes or the creator's name.

Keywords
- ${o.minKeywords} to ${o.maxKeywords} keywords, lowercase English, most important first. Canva needs at least 5.
- One word or a short phrase each (max 3 words). No duplicates or plural/singular twins.
- Cover: main subject, other visible objects, art style or medium (e.g. watercolor, line art, flat, hand drawn, 3d), main colours, mood, theme or season, and 2 to 4 likely uses (e.g. birthday card, wedding invitation, instagram post).
- Only what is actually visible or clearly implied. No brand names, trademarks, famous characters, real people's names or places you can't see.
- Use a local-language word only when there is no English word for it (e.g. "canang sari").

Description
- One plain sentence of what the illustration shows.

Transparent areas were filled with light grey for this preview; don't mention a grey background unless the art clearly has one.`;
}

interface CliResult {
  is_error?: boolean;
  subtype?: string;
  result?: string;
  structured_output?: unknown;
  total_cost_usd?: number;
}

function runClaude(args: string[], cwd: string, timeoutSec: number): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutSec * 1000);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(
        (err as NodeJS.ErrnoException).code === "ENOENT"
          ? new Error("Claude Code isn't installed or not on PATH (the `claude` command)")
          : err,
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

const LIMIT_WORDS = /usage limit|rate limit|limit reached|429|overloaded|too many requests/i;

/**
 * Asks Claude Code, in headless print mode, to look at one preview PNG and return
 * a title, keywords and description. Runs on the signed-in Claude plan.
 */
export async function describeImage(
  previewPath: string,
  previewDir: string,
  filename: string,
  o: Options,
  avoidTitles: string[] = [],
): Promise<{ meta: Metadata; costUsd: number }> {
  const notes = [`Image to describe: ${previewPath}`, `Original file name (for reference only, may be meaningless): ${filename}`];
  if (o.context) notes.push(`About this set, from the creator: ${o.context}`);
  if (avoidTitles.length) notes.push(`These titles are already used in this set, so pick a different one: ${avoidTitles.join("; ")}`);

  const args = [
    "-p", notes.join("\n"),
    "--output-format", "json",
    "--json-schema", SCHEMA,
    "--system-prompt", systemPrompt(o),
    "--tools", "Read",
    "--allowedTools", "Read",
    "--add-dir", previewDir,
    "--strict-mcp-config",
    "--no-session-persistence",
    ...(o.model ? ["--model", o.model] : []),
  ];

  let costUsd = 0;
  let lastProblem = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { code, stdout, stderr } = await runClaude(args, previewDir, o.timeoutSec);
    let parsed: CliResult | undefined;
    try {
      parsed = JSON.parse(stdout.trim()) as CliResult;
    } catch {
      parsed = undefined;
    }
    costUsd += parsed?.total_cost_usd ?? 0;
    const problemText = `${parsed?.result ?? ""} ${stderr}`.trim();
    if (LIMIT_WORDS.test(problemText) && (code !== 0 || parsed?.is_error)) throw new LimitError(problemText.slice(0, 300));

    const meta = parsed && !parsed.is_error ? pickMetadata(parsed) : undefined;
    if (meta) return { meta: clean(meta, o), costUsd };
    lastProblem = code === null ? `timed out after ${o.timeoutSec}s` : problemText.slice(0, 300) || `claude exited with code ${code}`;
  }
  throw new Error(`no usable answer after 2 tries: ${lastProblem}`);
}

/** structured_output is where --json-schema answers land; fall back to JSON in the text result. */
function pickMetadata(r: CliResult): Metadata | undefined {
  const candidates: unknown[] = [r.structured_output];
  if (r.result) {
    const match = r.result.match(/\{[\s\S]*\}/);
    if (match) {
      try { candidates.push(JSON.parse(match[0])); } catch { /* not JSON */ }
    }
  }
  for (const c of candidates) {
    const m = c as Partial<Metadata> | undefined;
    if (m && typeof m.title === "string" && Array.isArray(m.keywords) && m.keywords.every((k) => typeof k === "string")) {
      return { title: m.title, keywords: m.keywords, description: typeof m.description === "string" ? m.description : "" };
    }
  }
  return undefined;
}

const SMALL = new Set(["a", "an", "the", "and", "or", "nor", "but", "of", "in", "on", "at", "to", "for", "with", "by", "from", "as"]);

export function titleCase(title: string): string {
  return title
    .replace(/["“”]/g, "")
    .trim()
    .split(/\s+/)
    .map((w, i) => {
      const lower = w.toLowerCase();
      if (i > 0 && SMALL.has(lower)) return lower;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
}

export function clean(meta: Metadata, o: Pick<Options, "maxKeywords">): Metadata {
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const raw of meta.keywords) {
    const k = raw.toLowerCase().replace(/[,;]/g, " ").replace(/\s+/g, " ").trim();
    if (!k || seen.has(k) || seen.has(k.replace(/s$/, "")) || seen.has(k + "s")) continue;
    seen.add(k);
    keywords.push(k);
  }
  if (keywords.length < 5) throw new Error(`only ${keywords.length} keywords came back; Canva needs at least 5`);
  return {
    title: titleCase(meta.title),
    keywords: keywords.slice(0, o.maxKeywords),
    description: meta.description.trim(),
  };
}
