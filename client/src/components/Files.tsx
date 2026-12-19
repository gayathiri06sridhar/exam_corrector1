import { Button } from "@/components/ui/button";
import { ACCEPT, fileUrl, formatBytes, uploadFile } from "@/lib/files";
import { trpc, type ExamFile } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import type { FileKind } from "@shared/grading";
import { FileText, Loader2, Trash2, UploadCloud } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

export function useUploader(examId: string) {
  const utils = trpc.useUtils();
  const [busy, setBusy] = useState(0);
  async function upload(files: FileList | File[], kind: FileKind, studentId?: string) {
    const list = Array.from(files);
    if (!list.length) return;
    setBusy(b => b + list.length);
    let ok = 0;
    for (const file of list) {
      try {
        await uploadFile({ examId, kind, studentId, file });
        ok++;
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setBusy(b => b - 1);
      }
    }
    if (ok) toast.success(`Uploaded ${ok} file${ok > 1 ? "s" : ""}`);
    await utils.exams.get.invalidate({ examId });
  }
  return { upload, busy: busy > 0 };
}

export function DropZone({ onFiles, busy, label, hint, compact }: { onFiles: (f: FileList) => void; busy?: boolean; label: string; hint?: string; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={e => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      onDragOver={e => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files); }}
      className={cn(
        "flex cursor-pointer items-center justify-center gap-3 rounded-lg border-2 border-dashed text-center transition",
        compact ? "px-3 py-3 text-sm" : "flex-col px-4 py-8",
        over ? "border-primary bg-accent" : "border-border hover:border-primary/50 hover:bg-muted/50",
      )}
    >
      {busy ? <Loader2 className="size-5 animate-spin text-primary" /> : <UploadCloud className={cn("text-primary", compact ? "size-5" : "size-7")} />}
      <div>
        <div className="font-medium">{busy ? "Uploading…" : label}</div>
        {hint && !compact && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
      </div>
      <input ref={input} type="file" multiple accept={ACCEPT} capture={undefined} className="hidden" onChange={e => { if (e.target.files) onFiles(e.target.files); e.target.value = ""; }} />
    </div>
  );
}

export function FileThumb({ file, onRemove }: { file: ExamFile; onRemove?: () => void }) {
  const isImage = file.mimeType.startsWith("image/") && !file.mimeType.includes("hei");
  return (
    <div className="group relative w-28 overflow-hidden rounded-lg border bg-card">
      <a href={fileUrl(file.id)} target="_blank" rel="noreferrer" className="block aspect-[3/4] bg-muted">
        {isImage ? (
          <img src={fileUrl(file.id)} alt={file.originalName} className="size-full object-cover" loading="lazy" />
        ) : (
          <div className="grid size-full place-items-center"><FileText className="size-8 text-muted-foreground" /></div>
        )}
      </a>
      <div className="truncate px-2 py-1 text-[11px]" title={file.originalName}>{file.originalName}</div>
      <div className="px-2 pb-1 text-[10px] text-muted-foreground">{formatBytes(file.byteSize)}</div>
      {onRemove && (
        <Button size="icon-sm" variant="secondary" className="absolute right-1 top-1 size-7 opacity-0 shadow group-hover:opacity-100 focus:opacity-100" onClick={onRemove} aria-label={`Remove ${file.originalName}`}>
          <Trash2 className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

export function useRemoveFile(examId: string) {
  const utils = trpc.useUtils();
  return trpc.files.remove.useMutation({
    onSuccess: () => utils.exams.get.invalidate({ examId }),
    onError: e => toast.error(e.message),
  });
}

/** Large in-page viewer for review: images inline, PDFs in an embedded viewer. */
export function FileViewer({ file }: { file: ExamFile }) {
  const url = fileUrl(file.id);
  if (file.mimeType === "application/pdf") return <iframe src={url} title={file.originalName} className="h-[75vh] w-full rounded-lg border bg-white" />;
  if (file.mimeType.includes("hei")) return <a className="text-primary underline" href={url} target="_blank" rel="noreferrer">Open {file.originalName}</a>;
  return <img src={url} alt={file.originalName} className="w-full rounded-lg border bg-white" />;
}
