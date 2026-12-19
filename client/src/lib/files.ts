import { MAX_FILE_BYTES, SUPPORTED_MIME_TYPES, type FileKind } from "@shared/grading";

export const ACCEPT = SUPPORTED_MIME_TYPES.join(",");

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function guessMime(file: File) {
  if (file.type) return file.type === "image/jpg" ? "image/jpeg" : file.type;
  const ext = file.name.split(".").pop()?.toLowerCase();
  return ({ pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif" } as Record<string, string>)[ext ?? ""] ?? "";
}

export async function uploadFile(opts: { examId: string; kind: FileKind; studentId?: string; file: File }) {
  const mime = guessMime(opts.file);
  if (!(SUPPORTED_MIME_TYPES as readonly string[]).includes(mime)) throw new Error(`${opts.file.name}: use a PDF or an image.`);
  if (opts.file.size > MAX_FILE_BYTES) throw new Error(`${opts.file.name} is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const q = new URLSearchParams({ examId: opts.examId, kind: opts.kind, name: opts.file.name });
  if (opts.studentId) q.set("studentId", opts.studentId);
  const res = await fetch(`/api/upload?${q}`, { method: "POST", headers: { "Content-Type": mime }, body: opts.file, credentials: "same-origin" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Upload failed (${res.status}).`);
  return body;
}

export const fileUrl = (id: string) => `/api/files/${id}`;
