# Canva keyword generator

Writes a Canva Creator **title, keywords and description** for every illustration in a folder, and saves them as `canva-metadata.csv` in that same folder, ready to upload with the files.

It uses **Claude Code on your Mac** (headless mode, `claude -p`) to look at each image, so it runs on your Claude plan. No API key needed.

## Run it

You need Node 20+, pnpm and Claude Code, signed in (`claude` works in your Terminal).

```bash
pnpm install
pnpm ui                      # opens the screen at http://localhost:4320
```

Or from the Terminal only:

```bash
pnpm keywords ~/Desktop/bali-set --context "Bali watercolor tropical flowers" --limit 5
```

Start with `--limit 5` (or "Only the first" on the screen) to check the words before doing all 100.

## What it does

1. Lists the PNG, JPG, SVG and WEBP files in the folder (not subfolders).
2. Makes a small preview of each one (max 1024 px, transparency on light grey). Your files are never changed.
3. Asks Claude Code for a title, 10 to 20 keywords and one sentence, with a fixed JSON format.
4. Cleans the answer: Canva title case, lowercase keywords, no duplicates or plural twins, at least 5 keywords.
5. Saves the CSV after **every** image. If it stops (plan limit, Ctrl+C, a crash), run it again and it carries on with the images that are still missing.

CSV columns, in the order of Canva's sample CSV: `filename, title, keywords, Artist, locale, description`. Keywords are separated by a comma and a space. The file is UTF-8 with Mac line endings.

## Plan limits

Each image is one short Claude Code run, so 100 images use a fair part of your plan's usage window. If Claude Code reports a usage limit, the tool stops cleanly, keeps what's done and tells you to run it again later. The dollar figure it prints is Claude Code's own estimate; on a Claude plan it isn't a separate bill.

## Options

| Screen | Terminal | Default |
|---|---|---|
| Folder | `<folder>` | |
| About this set | `--context` | none |
| Model | `--model sonnet` / `opus` / `haiku` | Claude Code's default |
| Fewest / most keywords | `--min-keywords` / `--max-keywords` | 10 / 20 |
| Artist | `--artist` | empty |
| At once | `--concurrency` | 2 |
| Only the first | `--limit` | all |
| Write every image again | `--redo` | off |
| Test run without Claude | `--dry-run` | off |

`pnpm keywords --help` lists them all. `pnpm check` runs the type check.

## Files

- `src/cli.ts`: Terminal version
- `src/server.ts` + `src/ui.html`: the screen (only reachable from this Mac, on 127.0.0.1), in Astro Digital v3 colours
- `src/run.ts`: the batch loop both use
- `src/describe.ts`: the Claude Code call and the prompt with Canva's rules
- `src/images.ts`, `src/csv.ts`: previews and the CSV
- `samples/illustrations/`: three test images
- `PLAN.md`: what Canva asks for, sources, choices and open questions
