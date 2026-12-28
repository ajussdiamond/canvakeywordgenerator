import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { listImages } from "./images.js";
import { COLUMNS, readCsv, writeCsv, type Row } from "./csv.js";
import { defaultOutFile, runBatch, type RunEvent } from "./run.js";

const HOST = "127.0.0.1"; // only this Mac can open the screen
const PORT = Number(process.env.PORT ?? 4320);
const here = path.dirname(fileURLToPath(import.meta.url));

let running = false;
let stopRequested = false;

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function body(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

function num(v: string | null, fallback: number): number {
  const n = v ? Number.parseInt(v, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Only files the tool lists in that folder can be read, so the screen can't be used to open anything else. */
async function checkedFile(folder: string, file: string): Promise<string> {
  const images = await listImages(folder);
  if (!images.includes(file)) throw new Error("not an image in that folder");
  return path.join(path.resolve(folder), file);
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", `http://${HOST}:${PORT}`);
  const q = url.searchParams;

  if (req.method === "GET" && url.pathname === "/") {
    const html = await readFile(path.join(here, "ui.html"), "utf8");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(html);
  }

  if (req.method === "GET" && url.pathname === "/api/rows") {
    const folder = q.get("folder") ?? "";
    const images = await listImages(folder);
    const outFile = defaultOutFile(folder);
    return json(res, 200, { images, rows: await readCsv(outFile), outFile });
  }

  if (req.method === "GET" && url.pathname === "/api/thumb") {
    const file = await checkedFile(q.get("folder") ?? "", q.get("file") ?? "");
    const isSvg = file.toLowerCase().endsWith(".svg");
    const png = await sharp(file, isSvg ? { density: 150 } : {}).resize({ width: 240, height: 240, fit: "inside" }).png().toBuffer();
    res.writeHead(200, { "content-type": "image/png", "cache-control": "max-age=60" });
    return res.end(png);
  }

  if (req.method === "POST" && url.pathname === "/api/save") {
    const { folder, rows } = (await body(req)) as { folder: string; rows: Row[] };
    const images = await listImages(folder);
    // Start from the CSV on disk so rows the screen isn't showing are kept.
    const merged = new Map((await readCsv(defaultOutFile(folder))).map((r) => [r.filename, r]));
    let saved = 0;
    for (const r of rows) {
      if (!images.includes(r.filename)) continue;
      merged.set(r.filename, Object.fromEntries(COLUMNS.map((c) => [c, String(r[c] ?? "")])) as Row);
      saved++;
    }
    const all = [...merged.values()]
      .filter((r) => images.includes(r.filename))
      .sort((a, b) => images.indexOf(a.filename) - images.indexOf(b.filename));
    await writeCsv(defaultOutFile(folder), all);
    return json(res, 200, { saved, total: all.length });
  }

  if (req.method === "GET" && url.pathname === "/api/csv") {
    const csv = await readFile(defaultOutFile(q.get("folder") ?? ""), "utf8");
    res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="canva-metadata.csv"' });
    return res.end(csv);
  }

  if (req.method === "POST" && url.pathname === "/api/pick-folder") {
    if (process.platform !== "darwin") return json(res, 200, { folder: "" });
    execFile("osascript", ["-e", 'POSIX path of (choose folder with prompt "Pick the folder of illustrations")'], (err, stdout) => {
      json(res, 200, { folder: err ? "" : stdout.trim() });
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/stop") {
    stopRequested = true;
    return json(res, 200, { stopping: running });
  }

  if (req.method === "GET" && url.pathname === "/api/run") {
    if (running) return json(res, 409, { error: "A run is already going" });
    running = true;
    stopRequested = false;
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    const send = (e: RunEvent | { type: "error"; message: string }) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    const minKeywords = Math.max(5, num(q.get("minKeywords"), 10));
    try {
      await runBatch(
        {
          folder: q.get("folder") ?? "",
          model: q.get("model") ?? "",
          minKeywords,
          maxKeywords: Math.max(minKeywords, num(q.get("maxKeywords"), 20)),
          context: q.get("context") || undefined,
          timeoutSec: 180,
          artist: q.get("artist") ?? "",
          locale: q.get("locale") || "en",
          concurrency: num(q.get("concurrency"), 2),
          limit: q.get("limit") ? num(q.get("limit"), 1) : undefined,
          redo: q.get("redo") === "1",
          dryRun: q.get("dryRun") === "1",
        },
        send,
        () => stopRequested,
      );
    } catch (err) {
      send({ type: "error", message: (err as Error).message });
    } finally {
      running = false;
      res.end();
    }
    return;
  }

  json(res, 404, { error: "Not found" });
}

createServer((req, res) => {
  handle(req, res).catch((err) => {
    if (!res.headersSent) json(res, 400, { error: (err as Error).message });
    else res.end();
  });
}).listen(PORT, HOST, () => {
  console.log(`Canva keyword generator is open at http://localhost:${PORT}  (Ctrl+C to stop)`);
});
