import fs from "node:fs/promises";
import path from "node:path";
import { nanoid } from "nanoid";
import { ENV } from "./env";

const EXT: Record<string, string> = {
  "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/heic": ".heic", "image/heif": ".heif",
};

/** Writes bytes under the upload directory and returns a path relative to it. */
export async function saveUpload(examId: string, bytes: Buffer, mimeType: string) {
  const rel = path.join(examId, `${nanoid()}${EXT[mimeType] ?? ""}`);
  const abs = path.join(ENV.uploadDir, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, bytes);
  return rel;
}

export function resolveUpload(rel: string) {
  const abs = path.resolve(ENV.uploadDir, rel);
  if (!abs.startsWith(path.resolve(ENV.uploadDir) + path.sep)) throw new Error("Invalid storage path");
  return abs;
}

export async function readUpload(rel: string) {
  return fs.readFile(resolveUpload(rel));
}

export async function removeUpload(rel: string) {
  await fs.rm(resolveUpload(rel), { force: true });
}

export async function removeExamUploads(examId: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(examId)) return;
  await fs.rm(path.join(ENV.uploadDir, examId), { recursive: true, force: true });
}
