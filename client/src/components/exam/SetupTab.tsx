import { DropZone, FileThumb, useRemoveFile, useUploader } from "@/components/Files";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { trpc, type ExamBundle } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { STRICTNESS, STRICTNESS_INFO, type Strictness } from "@shared/grading";
import { ArrowDown, ArrowUp, Loader2, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

type Row = { id?: string; key: string; label: string; maxMarks: string; guidance: string };
const toRows = (c: ExamBundle["criteria"]): Row[] => c.map(x => ({ id: x.id, key: x.id, label: x.label, maxMarks: String(x.maxMarks), guidance: x.guidance }));
let seq = 0;
const blank = (n: number): Row => ({ key: `new-${++seq}`, label: `Question ${n}`, maxMarks: "5", guidance: "" });

function Section({ title, description, children, action }: { title: string; description?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function DetailsSection({ exam }: { exam: ExamBundle["exam"] }) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState({ title: exam.title, subject: exam.subject, className: exam.className, instructions: exam.instructions, passMark: String(exam.passMark), strictness: exam.strictness });
  useEffect(() => setForm({ title: exam.title, subject: exam.subject, className: exam.className, instructions: exam.instructions, passMark: String(exam.passMark), strictness: exam.strictness }), [exam.id]);
  const update = trpc.exams.update.useMutation({
    onSuccess: () => { toast.success("Exam details saved"); utils.exams.get.invalidate({ examId: exam.id }); },
    onError: e => toast.error(e.message),
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }));
  return (
    <Section title="Exam details" description="How the paper should be marked.">
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5 sm:col-span-3"><Label>Title</Label><Input value={form.title} onChange={set("title")} /></div>
          <div className="grid gap-1.5"><Label>Subject</Label><Input value={form.subject} onChange={set("subject")} /></div>
          <div className="grid gap-1.5"><Label>Class</Label><Input value={form.className} onChange={set("className")} /></div>
          <div className="grid gap-1.5"><Label>Pass mark (%)</Label><Input type="number" min={0} max={100} value={form.passMark} onChange={set("passMark")} /></div>
        </div>
        <div className="grid gap-2">
          <Label>Marking mode</Label>
          <div className="grid gap-2 sm:grid-cols-3">
            {STRICTNESS.map(s => (
              <button
                key={s}
                type="button"
                onClick={() => setForm(f => ({ ...f, strictness: s as Strictness }))}
                className={cn("rounded-lg border p-3 text-left transition", form.strictness === s ? "border-primary bg-accent ring-1 ring-primary" : "hover:bg-muted/50")}
              >
                <div className="text-sm font-medium">{STRICTNESS_INFO[s].label}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">{STRICTNESS_INFO[s].description}</div>
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label>Instructions for the grader <span className="font-normal text-muted-foreground">(optional)</span></Label>
          <Textarea rows={3} value={form.instructions} onChange={set("instructions")} placeholder="e.g. Ignore spelling in Section B. Accept answers to 2 significant figures. Deduct 1 mark for missing units." />
        </div>
        <div>
          <Button
            disabled={update.isPending || !form.title.trim()}
            onClick={() => update.mutate({ examId: exam.id, ...form, passMark: Math.min(100, Math.max(0, Number(form.passMark) || 0)) })}
          >
            <Save /> Save details
          </Button>
        </div>
      </div>
    </Section>
  );
}

function MaterialsSection({ bundle }: { bundle: ExamBundle }) {
  const { exam } = bundle;
  const utils = trpc.useUtils();
  const { upload, busy } = useUploader(exam.id);
  const remove = useRemoveFile(exam.id);
  const [keyText, setKeyText] = useState(exam.answerKeyText);
  useEffect(() => setKeyText(exam.answerKeyText), [exam.id]);
  const save = trpc.exams.update.useMutation({ onSuccess: () => { toast.success("Answer key saved"); utils.exams.get.invalidate({ examId: exam.id }); } });
  return (
    <Section title="Question paper & answer key" description="The AI reads these alongside each answer sheet. PDFs or photos, up to 15 MB each.">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-3">
          <Label>Question paper</Label>
          <DropZone label="Drop the question paper" hint="PDF or images, one file per page is fine" busy={busy} onFiles={f => upload(f, "question")} />
          <div className="flex flex-wrap gap-2">{bundle.questionFiles.map(f => <FileThumb key={f.id} file={f} onRemove={() => remove.mutate({ fileId: f.id })} />)}</div>
        </div>
        <div className="grid content-start gap-3">
          <Label>Answer key / model answers <span className="font-normal text-muted-foreground">(recommended)</span></Label>
          <Textarea rows={5} value={keyText} onChange={e => setKeyText(e.target.value)} placeholder={"Q1: x = 3 or x = −2 (factorise, 2 marks; roots, 1 mark)\nQ2: …"} />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" disabled={save.isPending || keyText === exam.answerKeyText} onClick={() => save.mutate({ examId: exam.id, answerKeyText: keyText })}><Save /> Save key text</Button>
            <span className="text-xs text-muted-foreground">or upload a marked key:</span>
          </div>
          <DropZone compact label="Upload answer key files" busy={busy} onFiles={f => upload(f, "key")} />
          <div className="flex flex-wrap gap-2">{bundle.keyFiles.map(f => <FileThumb key={f.id} file={f} onRemove={() => remove.mutate({ fileId: f.id })} />)}</div>
        </div>
      </div>
    </Section>
  );
}

function RubricSection({ bundle }: { bundle: ExamBundle }) {
  const { exam } = bundle;
  const utils = trpc.useUtils();
  const status = trpc.system.status.useQuery();
  const [rows, setRows] = useState<Row[]>(() => (bundle.criteria.length ? toRows(bundle.criteria) : [blank(1)]));
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (!dirty) setRows(bundle.criteria.length ? toRows(bundle.criteria) : [blank(1)]); }, [bundle.criteria]);

  const save = trpc.rubric.save.useMutation({
    onSuccess: () => { setDirty(false); toast.success("Rubric saved"); utils.exams.get.invalidate({ examId: exam.id }); },
    onError: e => toast.error(e.message),
  });
  const suggest = trpc.rubric.suggest.useMutation({
    onSuccess: list => {
      setRows(list.map(c => ({ key: `new-${++seq}`, label: c.label, maxMarks: String(c.maxMarks), guidance: c.guidance })));
      setDirty(true);
      toast.success(`Drafted ${list.length} criteria. Review them, then save.`);
    },
    onError: e => toast.error(e.message),
  });

  const edit = (i: number, patch: Partial<Row>) => { setRows(r => r.map((x, j) => (j === i ? { ...x, ...patch } : x))); setDirty(true); };
  const move = (i: number, d: number) => { setRows(r => { const n = [...r]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; }); setDirty(true); };
  const total = rows.reduce((t, r) => t + (Number(r.maxMarks) || 0), 0);
  const invalid = rows.some(r => !r.label.trim() || !(Number(r.maxMarks) > 0));
  const hasGraded = bundle.students.some(s => s.evaluation && ["graded", "approved"].includes(s.evaluation.status));

  return (
    <Section
      title="Marking rubric"
      description="One row per question or part. The AI scores each row separately and explains its marks."
      action={
        <Button variant="outline" size="sm" disabled={!status.data?.aiConfigured || suggest.isPending} onClick={() => suggest.mutate({ examId: exam.id })} title={status.data?.aiConfigured ? "" : "Set GEMINI_API_KEY to enable"}>
          {suggest.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} Draft from question paper
        </Button>
      }
    >
      <div className="grid gap-3">
        <div className="hidden grid-cols-[2rem_1fr_6rem_1.4fr_5.5rem] gap-2 px-1 text-xs font-medium text-muted-foreground md:grid">
          <span>#</span><span>Criterion</span><span>Max marks</span><span>What earns the marks</span><span />
        </div>
        {rows.map((r, i) => (
          <div key={r.key} className="grid gap-2 rounded-lg border bg-background p-2 md:grid-cols-[2rem_1fr_6rem_1.4fr_5.5rem] md:items-start md:border-0 md:bg-transparent md:p-0">
            <span className="pt-2 text-center font-mono text-xs text-muted-foreground">{i + 1}</span>
            <Input aria-label="Criterion" value={r.label} onChange={e => edit(i, { label: e.target.value })} />
            <Input aria-label="Max marks" type="number" min={0.5} step={0.5} value={r.maxMarks} onChange={e => edit(i, { maxMarks: e.target.value })} />
            <Textarea aria-label="Guidance" rows={1} className="min-h-9" value={r.guidance} onChange={e => edit(i, { guidance: e.target.value })} placeholder="Correct method (1), correct answer with units (1)…" />
            <div className="flex gap-0.5">
              <Button variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp /></Button>
              <Button variant="ghost" size="icon-sm" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown /></Button>
              <Button variant="ghost" size="icon-sm" disabled={rows.length === 1} onClick={() => { setRows(x => x.filter((_, j) => j !== i)); setDirty(true); }} aria-label="Remove"><Trash2 /></Button>
            </div>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <Button variant="outline" size="sm" onClick={() => { setRows(r => [...r, blank(r.length + 1)]); setDirty(true); }}><Plus /> Add criterion</Button>
          <div className="flex items-center gap-3">
            <span className="text-sm">Total: <b className="tabular-nums">{total}</b> marks</span>
            <Button
              disabled={!dirty || invalid || save.isPending}
              onClick={() => save.mutate({ examId: exam.id, criteria: rows.map(r => ({ id: r.id, label: r.label.trim(), maxMarks: Number(r.maxMarks), guidance: r.guidance })) })}
            >
              <Save /> Save rubric
            </Button>
          </div>
        </div>
        {dirty && hasGraded && <p className="text-xs text-warning">Some students are already graded. Changed criteria keep their scores; new criteria start at 0 until you re-grade.</p>}
        {!dirty && bundle.criteria.length > 0 && (
          <div className="rounded-lg bg-accent/60 px-4 py-3 text-sm">Setup looks good. Next: <Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/exams/${exam.id}/students`}>add students and answer sheets →</Link></div>
        )}
      </div>
    </Section>
  );
}

export function SetupTab({ bundle }: { bundle: ExamBundle }) {
  return (
    <div className="grid gap-4">
      <MaterialsSection bundle={bundle} />
      <RubricSection bundle={bundle} />
      <DetailsSection exam={bundle.exam} />
    </div>
  );
}
