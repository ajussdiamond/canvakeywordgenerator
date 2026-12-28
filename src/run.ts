import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { listImages, previewForModel, SUPPORTED } from "./images.js";
import { readCsv, writeCsv, type Row } from "./csv.js";
import { describeImage, LimitError, type Metadata, type Options } from "./describe.js";

export interface RunConfig extends Options {
  folder: string;
  outFile?: string;
  artist: string;
  locale: string;
  concurrency: number;
  limit?: number;
  redo: boolean;
  dryRun: boolean;
}

export type RunEvent =
  | { type: "start"; total: number; alreadyDone: number; todo: number; outFile: string }
  | { type: "item"; row: Row; finished: number; todo: number }
  | { type: "fail"; filename: string; why: string }
  | { type: "warn"; message: string }
  | { type: "end"; outFile: string; done: number; total: number; failed: string[]; stoppedForLimit: string; costUsd: number };

export function defaultOutFile(folder: string): string {
  return path.join(path.resolve(folder), "canva-metadata.csv");
}

/** Works through every image in the folder that isn't in the CSV yet, saving the CSV after each one. */
export async function runBatch(cfg: RunConfig, emit: (e: RunEvent) => void, shouldStop: () => boolean = () => false): Promise<void> {
  const folder = path.resolve(cfg.folder);
  if (!(await stat(folder).catch(() => null))?.isDirectory()) throw new Error(`Not a folder: ${folder}`);
  const outFile = path.resolve(cfg.outFile ?? defaultOutFile(folder));

  const images = await listImages(folder);
  if (!images.length) throw new Error(`No ${SUPPORTED.join("/")} files in ${folder}`);
  const order = new Map(images.map((name, i) => [name, i]));

  const done = new Map<string, Row>();
  if (!cfg.redo) for (const row of await readCsv(outFile)) if (order.has(row.filename)) done.set(row.filename, row);
  let todo = images.filter((name) => !done.has(name));
  if (cfg.limit) todo = todo.slice(0, cfg.limit);

  emit({ type: "start", total: images.length, alreadyDone: done.size, todo: todo.length, outFile });

  const usedTitles = new Set([...done.values()].map((r) => r.title.toLowerCase()));
  const failed: string[] = [];
  let stoppedForLimit = "";
  let costUsd = 0;
  let finished = 0;
  let writing: Promise<void> = Promise.resolve();

  const save = () => {
    const rows = [...done.values()].sort((a, b) => order.get(a.filename)! - order.get(b.filename)!);
    writing = writing.then(() => writeCsv(outFile, rows));
    return writing;
  };

  if (!todo.length) {
    emit({ type: "end", outFile, done: done.size, total: images.length, failed, stoppedForLimit, costUsd });
    return;
  }

  // Small PNG previews for Claude live in a temporary folder that is removed at the end.
  const previewDir = await mkdtemp(path.join(tmpdir(), "canva-kw-"));

  async function work(name: string, index: number) {
    const preview = path.join(previewDir, `${index}.png`);
    await writeFile(preview, Buffer.from(await previewForModel(path.join(folder, name)), "base64"));

    let meta: Metadata;
    if (cfg.dryRun) {
      const base = path.parse(name).name.replace(/[-_]+/g, " ");
      meta = {
        title: `Placeholder ${base}`,
        keywords: ["placeholder", "test", "dry run", "sample", "illustration"],
        description: "Dry run, no AI used.",
      };
    } else {
      const avoid = [...usedTitles].slice(-60);
      let result = await describeImage(preview, previewDir, name, cfg, avoid);
      costUsd += result.costUsd;
      if (usedTitles.has(result.meta.title.toLowerCase())) {
        result = await describeImage(preview, previewDir, name, cfg, [...avoid, result.meta.title]);
        costUsd += result.costUsd;
        if (usedTitles.has(result.meta.title.toLowerCase())) {
          emit({ type: "warn", message: `${name}: the title "${result.meta.title}" is used twice. Change one before uploading.` });
        }
      }
      meta = result.meta;
    }
    usedTitles.add(meta.title.toLowerCase());
    const row: Row = {
      filename: name,
      title: meta.title,
      keywords: meta.keywords.join(", "),
      Artist: cfg.artist,
      locale: cfg.locale,
      description: meta.description,
    };
    done.set(name, row);
    await save();
    finished++;
    emit({ type: "item", row, finished, todo: todo.length });
  }

  let next = 0;
  async function worker() {
    while (!stoppedForLimit && !shouldStop() && next < todo.length) {
      const i = next++;
      const name = todo[i];
      try {
        await work(name, i);
      } catch (err) {
        if (err instanceof LimitError) {
          stoppedForLimit = err.message || "usage limit";
        } else {
          failed.push(name);
          emit({ type: "fail", filename: name, why: (err as Error).message });
        }
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: Math.min(cfg.concurrency, todo.length) }, worker));
    await writing;
  } finally {
    await rm(previewDir, { recursive: true, force: true });
  }

  emit({ type: "end", outFile, done: done.size, total: images.length, failed, stoppedForLimit, costUsd });
}
