import { Button } from "@/components/ui/button";
import { sqlDate } from "@/lib/format";
import { trpc, type ExamBundle, type StudentEntry } from "@/lib/trpc";
import { letterGrade, percent } from "@shared/grading";
import { format } from "date-fns";
import { ArrowLeft, Loader2, Printer } from "lucide-react";
import { Link } from "wouter";

function StudentReport({ bundle, student }: { bundle: ExamBundle; student: StudentEntry }) {
  const ev = student.evaluation!;
  const pct = percent(ev.total, ev.maxTotal);
  const { exam } = bundle;
  return (
    <article className="mx-auto w-full max-w-3xl break-after-page rounded-xl border bg-white p-8 text-neutral-900 print:rounded-none print:border-0 print:p-0">
      <header className="flex items-start justify-between gap-6 border-b border-neutral-200 pb-5">
        <div>
          <div className="text-xs uppercase tracking-wider text-neutral-500">{[exam.subject, exam.className].filter(Boolean).join(" · ") || "Assessment report"}</div>
          <h1 className="mt-1 text-2xl font-bold">{exam.title}</h1>
          <div className="mt-3 text-lg font-semibold">{student.name}</div>
          {student.rollNumber && <div className="text-sm text-neutral-500">Roll number {student.rollNumber}</div>}
        </div>
        <div className="text-right">
          <div className="text-4xl font-bold tabular-nums">{ev.total}<span className="text-xl font-normal text-neutral-400">/{ev.maxTotal}</span></div>
          <div className="text-sm text-neutral-600">{pct}% · Grade <b>{letterGrade(pct, exam.passMark)}</b></div>
          <div className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs ${pct >= exam.passMark ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>{pct >= exam.passMark ? "Pass" : "Below pass mark"}</div>
        </div>
      </header>
      <table className="mt-5 w-full text-sm">
        <thead><tr className="border-b border-neutral-200 text-left text-xs uppercase tracking-wider text-neutral-500"><th className="py-2">Question</th><th className="py-2 text-right">Marks</th></tr></thead>
        <tbody>
          {bundle.criteria.map((c, i) => {
            const s = ev.scores.find(x => x.criterionId === c.id);
            return (
              <tr key={c.id} className="border-b border-neutral-100 align-top">
                <td className="py-2.5 pr-4">
                  <div className="font-medium">{i + 1}. {c.label}</div>
                  {s?.feedback && <div className="mt-0.5 text-neutral-600">{s.feedback}</div>}
                </td>
                <td className="whitespace-nowrap py-2.5 text-right font-medium tabular-nums">{s?.awarded ?? 0} / {c.maxMarks}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {ev.overallFeedback && <section className="mt-5"><h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Feedback</h2><p className="mt-1 whitespace-pre-line text-sm leading-relaxed">{ev.overallFeedback}</p></section>}
      {ev.teacherComment && <section className="mt-4"><h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Teacher's comment</h2><p className="mt-1 whitespace-pre-line text-sm leading-relaxed">{ev.teacherComment}</p></section>}
      <footer className="mt-8 flex justify-between border-t border-neutral-200 pt-3 text-xs text-neutral-400">
        <span>{ev.status === "approved" ? `Approved ${ev.approvedAt ? format(sqlDate(ev.approvedAt), "d MMM yyyy") : ""}` : "Draft – not yet approved by teacher"}</span>
        <span>Exam Corrector</span>
      </footer>
    </article>
  );
}

export default function ReportPage({ examId, studentId }: { examId: string; studentId?: string }) {
  const bundle = trpc.exams.get.useQuery({ examId });
  if (!bundle.data) return <div className="grid min-h-screen place-items-center"><Loader2 className="animate-spin" /></div>;
  const list = bundle.data.students.filter(s => (!studentId || s.id === studentId) && s.evaluation && ["graded", "approved"].includes(s.evaluation.status));
  return (
    <div className="min-h-screen bg-muted/40 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-3xl items-center justify-between px-4">
        <Button variant="ghost" asChild><Link href={studentId ? `/exams/${examId}/review/${studentId}` : `/exams/${examId}/results`}><ArrowLeft /> Back</Link></Button>
        <Button onClick={() => window.print()} disabled={!list.length}><Printer /> Print / save PDF</Button>
      </div>
      {list.length === 0 ? (
        <p className="text-center text-muted-foreground">No graded results to report yet.</p>
      ) : (
        <div className="grid gap-6 px-4 print:block print:px-0">{list.map(s => <StudentReport key={s.id} bundle={bundle.data!} student={s} />)}</div>
      )}
    </div>
  );
}
