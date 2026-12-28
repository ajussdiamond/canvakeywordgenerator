import { parseArgs } from "node:util";
import { SUPPORTED } from "./images.js";
import { runBatch } from "./run.js";

const HELP = `Canva keyword generator: writes a Canva Creator title and keywords for every illustration in a folder.

Usage:
  pnpm keywords <folder> [options]

Options:
  --context "<text>"     What the set is, to steer keywords (e.g. "Bali watercolor wedding set")
  --out <file>           CSV path (default: <folder>/canva-metadata.csv)
  --model <name>         Claude Code model alias, e.g. sonnet, opus, haiku (default: Claude Code's own default)
  --min-keywords <n>     Fewest keywords to ask for (default 10, Canva needs at least 5)
  --max-keywords <n>     Most keywords to keep (default 20)
  --artist <name>        Fills the Artist column (default: empty)
  --locale <code>        Fills the locale column (default: en)
  --concurrency <n>      Images worked on at once (default 2)
  --limit <n>            Only do the first n images still to do (handy for a test)
  --redo                 Ignore the existing CSV and write every image again
  --dry-run              Don't call Claude; fill rows with placeholders to test the folder and CSV
  --timeout <sec>        Give up on one image after this long (default 180)
  -h, --help             Show this help

Reads ${SUPPORTED.join(", ")}. Run it again after a stop and it skips images already in the CSV.`;

function int(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 1) throw new Error(`--${name} needs a whole number above 0`);
  return n;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      context: { type: "string" },
      out: { type: "string" },
      model: { type: "string" },
      "min-keywords": { type: "string" },
      "max-keywords": { type: "string" },
      artist: { type: "string", default: "" },
      locale: { type: "string", default: "en" },
      concurrency: { type: "string" },
      limit: { type: "string" },
      redo: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      timeout: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help || positionals.length !== 1) {
    console.log(HELP);
    process.exit(values.help ? 0 : 1);
  }

  const minKeywords = Math.max(5, int(values["min-keywords"], 10, "min-keywords"));
  const maxKeywords = int(values["max-keywords"], 20, "max-keywords");
  if (maxKeywords < minKeywords) throw new Error("--max-keywords must be at least --min-keywords");

  let exitCode = 0;
  await runBatch(
    {
      folder: positionals[0],
      outFile: values.out,
      model: values.model ?? "",
      minKeywords,
      maxKeywords,
      context: values.context,
      timeoutSec: int(values.timeout, 180, "timeout"),
      artist: values.artist ?? "",
      locale: values.locale ?? "en",
      concurrency: int(values.concurrency, 2, "concurrency"),
      limit: values.limit ? int(values.limit, 1, "limit") : undefined,
      redo: values.redo ?? false,
      dryRun: values["dry-run"] ?? false,
    },
    (e) => {
      switch (e.type) {
        case "start":
          console.log(`${e.total} images; ${e.alreadyDone} already in the CSV; doing ${e.todo} now.`);
          break;
        case "item":
          console.log(`  ✓ ${e.finished}/${e.todo} ${e.row.filename}: ${e.row.title}`);
          break;
        case "fail":
          console.warn(`  ✗ ${e.filename}: ${e.why}`);
          break;
        case "warn":
          console.warn(`  ! ${e.message}`);
          break;
        case "end": {
          console.log(`\nCSV: ${e.outFile}  (${e.done} of ${e.total} images done)`);
          if (e.costUsd > 0) console.log(`Claude Code reported about $${e.costUsd.toFixed(2)} of usage. On a Claude plan this counts against the plan's limits, not a separate bill.`);
          if (e.failed.length) console.log(`Failed (${e.failed.length}): ${e.failed.join(", ")}`);
          if (e.stoppedForLimit) console.log(`Stopped early: Claude Code reported a limit (${e.stoppedForLimit}).`);
          if (e.done < e.total) console.log(`${e.total - e.done} images still to do. Run the same command again (later, if you hit a limit) and it carries on from here.`);
          if (e.failed.length || e.stoppedForLimit) exitCode = 2;
        }
      }
    },
  );
  process.exitCode = exitCode;
}

main().catch((err) => {
  console.error(`Error: ${(err as Error).message}`);
  process.exit(1);
});
