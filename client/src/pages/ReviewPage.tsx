import { statusOf } from "@/components/exam/StudentsTab";
import { DropZone, FileViewer, useUploader } from "@/components/Files";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { STATUS_CLASS, STATUS_LABEL } from "@/lib/format";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { letterGrade, percent } from "@shared/grading";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, FileText, Loader2, Lock, Quote, Save, Sparkles, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Link, useLocation } from "wouter";

type Draft = { scores: Record<string, { awarded: string; feedback: string; evidence: string }>; overallFeedback: string; teacherComment: string };

export default function ReviewPage({ examId, studentId }: { examId: string; studentId: string }) {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const status = trpc.system.status.useQuery();
  const bundle = trpc.exams.get.useQuery({ examId }, { refetchInterval: q => (q.state.data?.students.find(s => s.id === studentId)?.evaluation?.status === "grading" ? 2500 : false) });
  const { upload, busy } = useUploader(examId);
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);

  const student = bundle.data?.students.find(s => s.id === studentId);
  const criteria = bundle.data?.criteria ?? [];
  const ev = student?.evaluation;
  const locked = ev?.status === "approved";
  const index = bundle.data?.students.findIndex(s => s.id === studentId) ?? -1;
  const prev = index > 0 ? bundle.data!.students[index - 1] : null;
  const next = bundle.data && index < bundle.data.students.length - 1 ? bundle.data.students[index + 1] : null;
  const nextToReview = useMemo(() => {
    const list = bundle.data?.students ?? [];
    return [...list.slice(index + 1), ...list.slice(0, Math.max(0, index))].find(s => s.evaluation?.status === "graded") ?? null;
  }, [bundle.data, index]);

  useEffect(() => {
    if (!student || dirty) return;
    const scores: Draft["scores"] = {};
    for (const c of criteria) {
      const s = ev?.scores.find(x => x.criterionId === c.id);
      scores[c.id] = { awarded: s ? String(s.awarded) : "", feedback: s?.feedback ?? "", evidence: s?.evidence ?? "" };
    }
    setDraft({ scores, overallFeedback: ev?.overallFeedback ?? "", teacherComment: ev?.teacherComment ?? "" });
  }, [student?.id, ev?.updatedAt, criteria.length]);

  useEffect(() => { setPage(0); setDirty(false); }, [studentId]);

  const save = trpc.grading.save.useMutation({ onError: e => toast.error(e.message) });
  const reopen = trpc.grading.reopen.useMutation({ onSuccess: () => utils.exams.get.invalidate({ examId }) });
  const grade = trpc.grading.gradeWithAi.useMutation({
    onMutate: () => setDirty(false),
    onSuccess: r => toast.success(`AI suggested ${r.total}/${r.maxTotal}. Check it against the sheet.`),
    onError: e => toast.error(e.message),
    onSettled: () => utils.exams.get.invalidate({ examId }),
  });

  if (bundle.isLoading || !draft) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-[70vh]" /></div>;
  if (!student || !bundle.data) return <div className="py-20 text-center text-muted-foreground">Student not found. <Link className="text-primary" href={`/exams/${examId}`}>Back</Link></div>;

  const total = criteria.reduce((t, c) => t + Math.min(c.maxMarks, Math.max(0, Number(draft.scores[c.id]?.awarded) || 0)), 0);
  const max = bundle.data.totalMarks;
  const pct = percent(total, max);
  const invalid = criteria.some(c => { const v = draft.scores[c.id]?.awarded; return v !== "" && (Number.isNaN(Number(v)) || Number(v) < 0 || Number(v) > c.maxMarks); });
  const files = student.files;
  const st = statusOf(student);

  const edit = (id: string, patch: Partial<Draft["scores"][string]>) => { setDraft(d => d && { ...d, scores: { ...d.scores, [id]: { ...d.scores[id], ...patch } } }); setDirty(true); };
  const submit = async (approve: boolean) => {
    await save.mutateAsync({
      studentId, approve, overallFeedback: draft.overallFeedback, teacherComment: draft.teacherComment,
      scores: criteria.map(c => ({ criterionId: c.id, awarded: Number(draft.scores[c.id]?.awarded) || 0, feedback: draft.scores[c.id]?.feedback ?? "", evidence: draft.scores[c.id]?.evidence ?? "" })),
    });
    setDirty(false);
    await utils.exams.get.invalidate({ examId });
    toast.success(approve ? `Approved ${student.name}: ${total}/${max}` : "Saved");
    if (approve && nextToReview) navigate(`/exams/${examId}/review/${nextToReview.id}`);
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/exams/${examId}/results`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> {bundle.data.exam.title}</Link>
          <h1 className="mt-1 flex flex-wrap items-center gap-3 text-xl font-bold">
            {student.name}
            {student.rollNumber && <span className="font-mono text-sm font-normal text-muted-foreground">Roll {student.rollNumber}</span>}
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-normal", STATUS_CLASS[st])}>{STATUS_LABEL[st]}</span>
          </h1>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" disabled={!prev} onClick={() => prev && navigate(`/exams/${examId}/review/${prev.id}`)} aria-label="Previous student"><ChevronLeft /></Button>
          <span className="px-2 text-sm tabular-nums text-muted-foreground">{index + 1} / {bundle.data.students.length}</span>
          <Button variant="outline" size="icon" disabled={!next} onClick={() => next && navigate(`/exams/${examId}/review/${next.id}`)} aria-label="Next student"><ChevronRight /></Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        {/* Answer sheet */}
        <section className="rounded-xl border bg-card p-3 lg:sticky lg:top-20 lg:self-start">
          {files.length === 0 ? (
            <div className="grid gap-3 p-4">
              <p className="text-sm text-muted-foreground">No answer sheet uploaded for this student yet.</p>
              <DropZone label="Upload answer sheet" hint="PDF or photos of each page" busy={busy} onFiles={f => upload(f, "answer", studentId)} />
            </div>
          ) : (
            <>
              {files.length > 1 && (
                <div className="mb-2 flex flex-wrap gap-1">
                  {files.map((f, i) => (
                    <Button key={f.id} size="sm" variant={i === page ? "default" : "outline"} onClick={() => setPage(i)} title={f.originalName}>
                      <FileText /> {i + 1}
                    </Button>
                  ))}
                </div>
              )}
              <div className="max-h-[78vh] overflow-auto"><FileViewer file={files[Math.min(page, files.length - 1)]} /></div>
            </>
          )}
        </section>

        {/* Marking panel */}
        <section className="grid content-start gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
            <div>
              <div className="text-3xl font-bold tabular-nums">{total}<span className="text-lg font-normal text-muted-foreground">/{max}</span></div>
              <div className="text-sm text-muted-foreground">{pct}% · grade <b className="text-foreground">{letterGrade(pct, bundle.data.exam.passMark)}</b></div>
            </div>
            <div className="text-right text-xs text-muted-foreground">
              {ev?.source === "ai" && <div>AI draft by {ev.model}</div>}
              {ev?.confidence != null && ev.source === "ai" && (
                <div className={cn(ev.confidence < 0.6 && "font-medium text-warning")}>Confidence {Math.round(ev.confidence * 100)}%</div>
              )}
              {status.data?.aiConfigured && files.length > 0 && !locked && (
                <Button size="sm" variant="outline" className="mt-1" disabled={grade.isPending || st === "grading" || !criteria.length} onClick={() => grade.mutate({ studentId })}>
                  {grade.isPending || st === "grading" ? <Loader2 className="animate-spin" /> : <Sparkles />} {ev?.source === "ai" ? "Re-grade with AI" : "Grade with AI"}
                </Button>
              )}
            </div>
          </div>

          {ev?.status === "failed" && ev.error && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{ev.error}</div>}
          {ev?.flags && ev.flags.length > 0 && (
            <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              <div className="mb-1 flex items-center gap-1.5 font-medium"><TriangleAlert className="size-4" /> Check before approving</div>
              <ul className="list-disc pl-5">{ev.flags.map(f => <li key={f}>{f}</li>)}</ul>
            </div>
          )}
          {!criteria.length && <div className="rounded-lg border px-3 py-2 text-sm">No rubric yet. <Link className="text-primary" href={`/exams/${examId}/setup`}>Add one in Setup</Link>.</div>}

          {criteria.map((c, i) => {
            const s = draft.scores[c.id];
            const v = Number(s?.awarded);
            const bad = s?.awarded !== "" && (Number.isNaN(v) || v < 0 || v > c.maxMarks);
            return (
              <div key={c.id} className="rounded-xl border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium"><span className="mr-1.5 font-mono text-xs text-muted-foreground">{i + 1}</span>{c.label}</div>
                    {c.guidance && <p className="mt-0.5 text-xs text-muted-foreground">{c.guidance}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Input
                      aria-label={`Marks for ${c.label}`}
                      type="number" step={0.5} min={0} max={c.maxMarks} disabled={locked}
                      className={cn("w-20 text-right tabular-nums", bad && "border-destructive")}
                      value={s?.awarded ?? ""}
                      onChange={e => edit(c.id, { awarded: e.target.value })}
                    />
                    <span className="text-sm text-muted-foreground">/ {c.maxMarks}</span>
                  </div>
                </div>
                {!locked && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {[0, c.maxMarks / 2, c.maxMarks].map(q => (
                      <button key={q} className="rounded border px-1.5 text-[11px] text-muted-foreground hover:bg-muted" onClick={() => edit(c.id, { awarded: String(Math.round(q * 2) / 2) })}>{Math.round(q * 2) / 2}</button>
                    ))}
                  </div>
                )}
                {s?.evidence && <p className="mt-2 flex gap-1.5 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs italic text-muted-foreground"><Quote className="size-3 shrink-0" />{s.evidence}</p>}
                <Textarea rows={1} disabled={locked} className="mt-2 min-h-8 text-sm" placeholder="Feedback for the student (optional)" value={s?.feedback ?? ""} onChange={e => edit(c.id, { feedback: e.target.value })} />
              </div>
            );
          })}

          <div className="grid gap-3 rounded-xl border bg-card p-4">
            <div className="grid gap-1.5"><Label>Overall feedback <span className="font-normal text-muted-foreground">(shown on the report)</span></Label>
              <Textarea rows={3} disabled={locked} value={draft.overallFeedback} onChange={e => { setDraft(d => d && { ...d, overallFeedback: e.target.value }); setDirty(true); }} />
            </div>
            <div className="grid gap-1.5"><Label>Teacher comment</Label>
              <Textarea rows={2} disabled={locked} value={draft.teacherComment} onChange={e => { setDraft(d => d && { ...d, teacherComment: e.target.value }); setDirty(true); }} placeholder="e.g. Great improvement since last test!" />
            </div>
          </div>

          <div className="sticky bottom-3 flex flex-wrap items-center justify-end gap-2 rounded-xl border bg-card/95 p-3 shadow-lg backdrop-blur">
            {dirty && <span className="mr-auto text-xs text-muted-foreground">Unsaved changes</span>}
            {locked ? (
              <>
                <span className="mr-auto flex items-center gap-1.5 text-sm text-muted-foreground"><Lock className="size-4" /> Approved</span>
                <Button variant="outline" asChild><Link href={`/exams/${examId}/report/${studentId}`}><FileText /> Report</Link></Button>
                <Button variant="outline" onClick={() => reopen.mutate({ studentId })}>Reopen to edit</Button>
                {nextToReview && <Button onClick={() => navigate(`/exams/${examId}/review/${nextToReview.id}`)}>Next to review <ChevronRight /></Button>}
              </>
            ) : (
              <>
                <Button variant="outline" disabled={invalid || save.isPending || !criteria.length} onClick={() => submit(false)}><Save /> Save</Button>
                <Button disabled={invalid || save.isPending || !criteria.length} onClick={() => submit(true)}>
                  {save.isPending ? <Loader2 className="animate-spin" /> : <Check />} Approve{nextToReview ? " & next" : ""}
                </Button>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
