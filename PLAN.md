# Plan: Canva keyword generator (prototype v0.1, Dec 28, 2026)

## Goal
Upload batches of 50 to 100 illustrations to Canva as a Canva Creator without writing titles and keywords by hand. Start with illustrations; photos and templates later.

## What Canva asks for per element

From Canva's own help pages (China help centre, English version; the global help centre pages for Creators didn't come up in search):

- **Title:** required, unique per asset, in English. Main words capitalised; articles, conjunctions and prepositions lowercase. ([metadata guide](https://www.canva.cn/en/help/metadata-cn/))
- **Keywords:** required, in English (local word only when there's no English one), **at least 5**, separated by a comma and a space. No maximum stated. ([metadata guide](https://www.canva.cn/en/help/metadata-cn/))
- **Artist, description:** optional but preferred. Locale has a default.
- **Bulk:** a CSV in the collection folder, file name matching each file exactly, extension included; drag the folder into Elements Hub. Canva advises not making the CSV on Windows. ([collections](https://www.canva.cn/en/help/submitting-collections-cn/), [submitting elements](https://www.canva.cn/en/help/submitting-creator-elements-cn/))

From a third-party guide, not Canva, so to check in Elements Hub ([PhotoKeyworder](https://blog.photokeyworder.ai/?p=222)):

- Sample CSV columns: `filename, title, keywords, Artist, locale, description`.
- Manual entry seemed to cap at 20 keywords; no official title limit.
- PNG cutouts: 1500×1500 px artboard, plus a JPG preview with the same name. SVG: 500×500 artboard, 10 MB max, preview JPG, sent by SFTP.
- Icons and buttons are accepted only as collections of at least 8 in one style.

## How it works (built)
- **Runs on Krisna's Mac**, Node + pnpm, no database, no cloud.
- **AI step:** Claude Code headless (`claude -p --output-format json --json-schema ...`), one run per image, Read tool only. Uses the Claude plan, no API key. Other AI options to discuss later (Krisna, Dec 28).
- **Input:** a folder of PNG, JPG, SVG or WEBP files. Previews are made with sharp (SVG rendered to PNG).
- **Output:** `canva-metadata.csv` in the same folder, saved after every image, so a stop never loses work.
- **Screen:** local page at http://localhost:4320 in Astro Digital v3 colours and fonts. Pick folder, add a line about the set, run, watch progress, edit titles and keywords next to each thumbnail, save, download.
- **Cost:** no money beyond the Claude plan. Roughly one short Claude Code run per image; 100 images can take a good part of a usage window, and the tool stops cleanly at a limit and resumes.

## Tested
- Dry run on three sample files (PNG with transparency, JPG with a comma in its name, SVG): CSV quoting, resume and skip work.
- The Claude Code step with a stand-in `claude` command: parsing, keyword clean-up, duplicate-title retry, limit stop and resume, temporary previews removed.
- Not yet tested with the real Claude Code on a real illustration. That's the first run on the Mac.

## Open questions (my pick in brackets)
1. **Keywords per image?** [10 to 20. Canva needs 5; 20 matches the reported manual-entry cap.]
2. **Model?** [Claude Code's default first, on `--limit 5`. Try `haiku` after if the words are just as good, since it uses less of the plan.]
3. **PNG preview JPGs:** should the tool also make the same-name JPG previews the guide mentions? [Not yet. Check Canva's own upload page first.]
4. **Write keywords into the files too** (embedded metadata, the way stock sites read them)? [Later, only if Canva's CSV route has problems.]
5. **Locale column:** `en`? [Yes, `en`, unless Canva's sample CSV shows another code.]
