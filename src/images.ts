import { readdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const SUPPORTED = [".png", ".jpg", ".jpeg", ".svg", ".webp"];

/** Files in the folder (not subfolders) that the tool can read, sorted by name. */
export async function listImages(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && !e.name.startsWith("."))
    .map((e) => e.name)
    .filter((name) => SUPPORTED.includes(path.extname(name).toLowerCase()))
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Makes a small PNG preview for the model: longest side at most `maxSide` px,
 * transparency flattened onto light grey so white and black artwork both stay visible.
 * The original file is never changed.
 */
export async function previewForModel(file: string, maxSide = 1024): Promise<string> {
  const isSvg = path.extname(file).toLowerCase() === ".svg";
  const img = sharp(file, isSvg ? { density: 300 } : {});
  const png = await img
    .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: !isSvg })
    .flatten({ background: "#e6e6e6" })
    .png()
    .toBuffer();
  return png.toString("base64");
}
