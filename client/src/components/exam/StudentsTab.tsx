import { DropZone, FileThumb, useRemoveFile, useUploader } from "@/components/Files";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { STATUS_CLASS, STATUS_LABEL } from "@/lib/format";
import { trpc, type ExamBundle, type StudentEntry } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { matchStudent, parseStudentList } from "@shared/grading";
import { AlertCircle, ChevronDown, ChevronRight, ClipboardPaste, FolderUp, Loader2, Pencil, Play, Sparkles, Trash2, UserPlus } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

export function statusOf(s: StudentEntry) {
  if (s.evaluation && s.evaluation.status !== "pending") return s.evaluation.status;
  return s.files.length ? "pending" : "no_sheet";
}

function AddStudents({ examId }: { examId: string }) {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const add = trpc.students.add.useMutation({
    onSuccess: list => { toast.success(`Added ${list.length} student${list.length > 1 ? "s" : ""}`); utils.exams.get.invalidate({ examId }); },
    onError: e => toast.error(e.message),
  });
  const parsed = parseStudentList(text);
  return (
    <div className="flex flex-wrap gap-2">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={e => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          add.mutate({ examId, students: [{ name: String(f.get("name")), rollNumber: String(f.get("roll")) }] }, { onSuccess: () => { form.reset(); (form.elements.namedItem("name") as HTMLInputElement).focus(); } });
        }}
      >
        <Input name="name" placeholder="Student name" className="w-48" required />
        <Input name="roll" placeholder="Roll no." className="w-28" />
        <Button type="submit" variant="secondary" disabled={add.isPending}><UserPlus /> Add</Button>
      </form>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button variant="outline"><ClipboardPaste /> Paste a class list</Button></DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Paste a class list</DialogTitle>
            <DialogDescription>One student per line: <code>Name, Roll number</code>. Copy straight from a spreadsheet; tabs work too.</DialogDescription>
          </DialogHeader>
          <Textarea rows={10} value={text} onChange={e => setText(e.target.value)} placeholder={"Asha Kumar, 01\nBen Ortiz, 02\nChen Li, 03"} className="font-mono text-sm" />
          <DialogFooter className="items-center">
            <span className="mr-auto text-sm text-muted-foreground">{parsed.length} student{parsed.length === 1 ? "" : "s"} detected</span>
            <Button disabled={!parsed.length || add.isPending} onClick={() => add.mutate({ examId, students: parsed }, { onSuccess: () => { setText(""); setOpen(false); } })}>Add students</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BulkSheetUpload({ bundle }: { bundle: ExamBundle }) {
  const { upload, busy } = useUploader(bundle.exam.id);
  const input = useRef<HTMLInputElement>(null);
  const onFiles = async (files: FileList) => {
    const groups = new Map<string, File[]>();
    const unmatched: string[] = [];
    for (const f of Array.from(files)) {
      const s = matchStudent(f.name, bundle.students);
      if (s) groups.set(s.id, [...(groups.get(s.id) ?? []), f]);
      else unmatched.push(f.name);
    }
    for (const [studentId, list] of groups) await upload(list, "answer", studentId);
    if (unmatched.length) toast.warning(`${unmatched.length} file(s) didn't match a student: ${unmatched.slice(0, 3).join(", ")}${unmatched.length > 3 ? "…" : ""}`);
  };
  return (
    <>
      <Button variant="outline" disabled={busy || !bundle.students.length} onClick={() => input.current?.click()} title="Files named with a roll number or student name are matched automatically">
        {busy ? <Loader2 className="animate-spin" /> : <FolderUp />} Bulk upload sheets
      </Button>
      <input ref={input} type="file" multiple accept="application/pdf,image/*" className="hidden" onChange={e => { if (e.target.files) onFiles(e.target.files); e.target.value = ""; }} />
    </>
  );
}

function EditStudent({ student, examId }: { student: StudentEntry; examId: string }) {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const update = trpc.students.update.useMutation({ onSuccess: () => { setOpen(false); utils.exams.get.invalidate({ examId }); }, onError: e => toast.error(e.message) });
  const remove = trpc.students.remove.useMutation({ onSuccess: () => { setOpen(false); utils.exams.get.invalidate({ examId }); toast.success("Student removed"); } });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Edit ${student.name}`}><Pencil /></Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Edit student</DialogTitle></DialogHeader>
        <form id={`edit-${student.id}`} className="grid gap-3" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); update.mutate({ studentId: student.id, name: String(f.get("name")), rollNumber: String(f.get("roll")) }); }}>
          <div className="grid gap-1.5"><Label>Name</Label><Input name="name" defaultValue={student.name} required /></div>
          <div className="grid gap-1.5"><Label>Roll number</Label><Input name="roll" defaultValue={student.rollNumber} /></div>
        </form>
        <DialogFooter>
          <Button variant="ghost" className="mr-auto text-destructive" onClick={() => remove.mutate({ studentId: student.id })}><Trash2 /> Remove student</Button>
          <Button type="submit" form={`edit-${student.id}`}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StudentRow({ student, index, bundle, onGrade, aiReady }: { student: StudentEntry; index: number; bundle: ExamBundle; onGrade: (id: string) => void; aiReady: boolean }) {
  const [open, setOpen] = useState(false);
  const { upload, busy } = useUploader(bundle.exam.id);
  const remove = useRemoveFile(bundle.exam.id);
  const status = statusOf(student);
  const ev = student.evaluation;
  const done = ev && (ev.status === "graded" || ev.status === "approved");
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          {open ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
          <span className="w-6 shrink-0 font-mono text-xs text-muted-foreground">{index + 1}</span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{student.name}</span>
            <span className="block text-xs text-muted-foreground">{student.rollNumber ? `Roll ${student.rollNumber} · ` : ""}{student.files.length} page file{student.files.length === 1 ? "" : "s"}</span>
          </span>
        </button>
        {done && <span className="font-medium tabular-nums">{ev.total}/{ev.maxTotal}</span>}
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs", STATUS_CLASS[status])}>
          {status === "grading" && <Loader2 className="mr-1 inline size-3 animate-spin" />}{STATUS_LABEL[status]}
        </span>
        <div className="flex items-center gap-1">
          {aiReady && student.files.length > 0 && status !== "approved" && (
            <Button size="sm" variant={status === "pending" || status === "failed" ? "default" : "outline"} disabled={status === "grading" || !bundle.criteria.length} onClick={() => onGrade(student.id)}>
              <Sparkles /> {status === "pending" ? "Grade" : status === "failed" ? "Retry" : "Re-grade"}
            </Button>
          )}
          <Button size="sm" variant="outline" asChild><Link href={`/exams/${bundle.exam.id}/review/${student.id}`}>{done ? "Review" : "Grade manually"}</Link></Button>
          <EditStudent student={student} examId={bundle.exam.id} />
        </div>
      </div>
      {status === "failed" && ev?.error && <p className="mt-2 flex items-start gap-1.5 pl-[3.75rem] text-xs text-destructive"><AlertCircle className="mt-0.5 size-3.5 shrink-0" />{ev.error}</p>}
      {(open || student.files.length === 0) && (
        <div className="mt-3 grid gap-3 pl-[3.75rem]">
          <div className="flex flex-wrap gap-2">{student.files.map(f => <FileThumb key={f.id} file={f} onRemove={status === "approved" ? undefined : () => remove.mutate({ fileId: f.id })} />)}</div>
          {status !== "approved" && <DropZone compact busy={busy} label={student.files.length ? "Add more pages" : "Upload this student's answer sheet (PDF or photos)"} onFiles={f => upload(f, "answer", student.id)} />}
        </div>
      )}
    </li>
  );
}

export function StudentsTab({ bundle }: { bundle: ExamBundle }) {
  const utils = trpc.useUtils();
  const status = trpc.system.status.useQuery();
  const aiReady = Boolean(status.data?.aiConfigured);
  const grade = trpc.grading.gradeWithAi.useMutation();
  const [batch, setBatch] = useState<{ done: number; total: number; failed: number } | null>(null);
  const examId = bundle.exam.id;

  const gradeOne = async (studentId: string) => {
    utils.exams.get.setData({ examId }, d => d && { ...d, students: d.students.map(s => (s.id === studentId && s.evaluation ? { ...s, evaluation: { ...s.evaluation, status: "grading" } } : s)) });
    try {
      const r = await grade.mutateAsync({ studentId });
      return r;
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    } finally {
      utils.exams.get.invalidate({ examId });
    }
  };

  const queue = bundle.students.filter(s => s.files.length && ["pending", "failed"].includes(statusOf(s)));
  const gradeAll = async () => {
    const ids = queue.map(s => s.id);
    setBatch({ done: 0, total: ids.length, failed: 0 });
    let next = 0;
    const worker = async () => {
      while (next < ids.length) {
        const id = ids[next++];
        const ok = await gradeOne(id);
        setBatch(b => b && { ...b, done: b.done + 1, failed: b.failed + (ok ? 0 : 1) });
      }
    };
    await Promise.all([worker(), worker()]);
    setBatch(b => {
      if (b) toast.success(`Graded ${b.total - b.failed} of ${b.total}. Review and approve the results.`);
      return null;
    });
  };

  const noSheet = bundle.students.filter(s => !s.files.length).length;

  return (
    <div className="grid gap-4">
      {!bundle.criteria.length && (
        <div className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <AlertCircle className="size-4" /> Add a rubric in <Link className="font-medium underline" href={`/exams/${examId}/setup`}>Setup</Link> before grading.
        </div>
      )}
      {!aiReady && status.data && (
        <div className="rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground">
          AI grading is off on this server (no <code>GEMINI_API_KEY</code>). You can still upload sheets and grade manually.
        </div>
      )}

      <section className="rounded-xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <AddStudents examId={examId} />
          <div className="flex flex-wrap gap-2">
            <BulkSheetUpload bundle={bundle} />
            {aiReady && (
              <Button disabled={!queue.length || !!batch || !bundle.criteria.length} onClick={gradeAll}>
                {batch ? <Loader2 className="animate-spin" /> : <Play />} Grade {queue.length || ""} ready
              </Button>
            )}
          </div>
        </div>
        {batch && (
          <div className="border-b bg-accent/40 px-4 py-3">
            <div className="mb-1.5 flex justify-between text-sm"><span>Grading answer sheets…</span><span className="tabular-nums">{batch.done}/{batch.total}</span></div>
            <Progress value={(batch.done / Math.max(1, batch.total)) * 100} />
          </div>
        )}
        {bundle.students.length === 0 ? (
          <div className="px-6 py-14 text-center text-sm text-muted-foreground">No students yet. Add them one by one or paste a class list.</div>
        ) : (
          <ul className="divide-y">
            {bundle.students.map((s, i) => <StudentRow key={s.id} student={s} index={i} bundle={bundle} aiReady={aiReady} onGrade={gradeOne} />)}
          </ul>
        )}
        {bundle.students.length > 0 && (
          <div className="flex flex-wrap justify-between gap-2 border-t px-4 py-3 text-xs text-muted-foreground">
            <span>{bundle.students.length} students · {noSheet} without a sheet</span>
            <span>Tip: name files like <code>07_page1.jpg</code> or <code>Asha Kumar.pdf</code> and use Bulk upload.</span>
          </div>
        )}
      </section>
    </div>
  );
}
