import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { STATUS_CLASS, STATUS_LABEL } from "@/lib/format";
import { trpc, type ExamBundle } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { histogram, letterGrade, percent, summarise } from "@shared/grading";
import { ArrowUpDown, CheckCheck, FileText, Search, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Link } from "wouter";
import { statusOf } from "./StudentsTab";

type SortKey = "name" | "roll" | "score" | "status";

function Card({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function ChartTooltip({ active, payload, label, unit }: { active?: boolean; payload?: { value: number }[]; label?: string; unit: string }) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow"><div className="font-medium">{label}</div><div className="tabular-nums">{payload[0].value}{unit}</div></div>;
}

export function ResultsTab({ bundle }: { bundle: ExamBundle }) {
  const utils = trpc.useUtils();
  const { exam, criteria, students } = bundle;
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "roll", dir: 1 });
  const approveAll = trpc.grading.approveAll.useMutation({
    onSuccess: r => { toast.success(`Approved ${r.approved} result(s)`); utils.exams.get.invalidate({ examId: exam.id }); },
  });

  const graded = students.filter(s => s.evaluation && ["graded", "approved"].includes(s.evaluation.status));
  const percents = graded.map(s => percent(s.evaluation!.total, s.evaluation!.maxTotal));
  const stats = summarise(percents, exam.passMark);
  const needsReview = students.filter(s => s.evaluation?.status === "graded").length;
  const lowConfidence = graded.filter(s => s.evaluation!.status === "graded" && (s.evaluation!.confidence ?? 1) < 0.6).length;

  const criterionAverages = useMemo(
    () => criteria.map((c, i) => {
      const vals = graded.map(s => s.evaluation!.scores.find(x => x.criterionId === c.id)?.awarded ?? 0);
      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      return { name: c.label.length > 18 ? `${i + 1}. ${c.label.slice(0, 16)}…` : `${i + 1}. ${c.label}`, full: c.label, pct: Math.round((avg / c.maxMarks) * 100) };
    }),
    [criteria, graded],
  );
  const hardest = [...criterionAverages].sort((a, b) => a.pct - b.pct).slice(0, 3).filter(c => c.pct < 60);

  const rows = useMemo(() => {
    const list = students.filter(s => `${s.name} ${s.rollNumber}`.toLowerCase().includes(q.toLowerCase()));
    const val = (s: (typeof students)[number]) => {
      switch (sort.key) {
        case "name": return s.name.toLowerCase();
        case "roll": return s.rollNumber.padStart(12, "0") || s.name;
        case "score": return s.evaluation && ["graded", "approved"].includes(s.evaluation.status) ? percent(s.evaluation.total, s.evaluation.maxTotal) : -1;
        case "status": return statusOf(s);
      }
    };
    return [...list].sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * sort.dir);
  }, [students, q, sort]);

  const th = (key: SortKey, label: string, className = "") => (
    <th className={cn("px-3 py-2 font-medium", className)}>
      <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort(s => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : 1 }))}>
        {label}<ArrowUpDown className="size-3" />
      </button>
    </th>
  );

  if (!students.length) return <div className="rounded-xl border bg-card px-6 py-14 text-center text-sm text-muted-foreground">Results appear here once students are graded.</div>;

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card label="Graded" value={`${graded.length}/${students.length}`} sub={`${students.filter(s => s.evaluation?.status === "approved").length} approved`} />
        <Card label="Class average" value={stats.count ? `${stats.mean}%` : "–"} sub={stats.count ? `median ${stats.median}%` : undefined} />
        <Card label="Highest / lowest" value={stats.count ? `${stats.max}% / ${stats.min}%` : "–"} />
        <Card label="Pass rate" value={stats.count ? `${stats.passRate}%` : "–"} sub={`pass mark ${exam.passMark}%`} />
        <Card label="Spread (σ)" value={stats.count ? `${stats.stdDev}` : "–"} sub="standard deviation" />
      </div>

      {needsReview > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <span className="flex items-center gap-2"><TriangleAlert className="size-4" />{needsReview} result(s) awaiting your review{lowConfidence ? `, ${lowConfidence} with low AI confidence` : ""}.</span>
          <Button size="sm" variant="outline" disabled={approveAll.isPending} onClick={() => approveAll.mutate({ examId: exam.id })}><CheckCheck /> Approve all reviewed</Button>
        </div>
      )}

      {stats.count > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border bg-card p-4">
            <h3 className="font-semibold">Score distribution</h3>
            <p className="mb-3 text-xs text-muted-foreground">Number of students per 10% band</p>
            <div className="h-56">
              <ResponsiveContainer>
                <BarChart data={histogram(percents)} margin={{ left: -20, right: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="range" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} interval={0} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltip unit=" students" />} />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                    {histogram(percents).map((b, i) => <Cell key={b.range} fill={i * 10 < exam.passMark ? "var(--destructive)" : "var(--chart-1)"} fillOpacity={i * 10 < exam.passMark ? 0.55 : 1} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
          <section className="rounded-xl border bg-card p-4">
            <h3 className="font-semibold">Average score by question</h3>
            <p className="mb-3 text-xs text-muted-foreground">{hardest.length ? `Hardest: ${hardest.map(h => h.full).join(", ")}` : "Percent of available marks earned"}</p>
            <div className="h-56">
              <ResponsiveContainer>
                <BarChart data={criterionAverages} layout="vertical" margin={{ left: 0, right: 16 }}>
                  <CartesianGrid horizontal={false} stroke="var(--border)" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} unit="%" />
                  <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltip unit="%" />} />
                  <Bar dataKey="pct" fill="var(--chart-2)" radius={[0, 4, 4, 0]} barSize={14} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      )}

      <section className="overflow-hidden rounded-xl border bg-card">
        <div className="flex items-center justify-between gap-3 border-b p-3">
          <div className="relative w-64">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search students" value={q} onChange={e => setQ(e.target.value)} />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                {th("roll", "Roll")}
                {th("name", "Student")}
                {th("score", "Score", "text-right")}
                <th className="px-3 py-2 text-right font-medium">%</th>
                <th className="px-3 py-2 font-medium">Grade</th>
                {th("status", "Status")}
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map(s => {
                const ev = s.evaluation;
                const done = ev && ["graded", "approved"].includes(ev.status);
                const pct = done ? percent(ev.total, ev.maxTotal) : null;
                const st = statusOf(s);
                return (
                  <tr key={s.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2 font-mono text-xs">{s.rollNumber || "—"}</td>
                    <td className="px-3 py-2 font-medium">{s.name}{done && ev.flags.length > 0 && <TriangleAlert className="ml-1.5 inline size-3.5 text-warning" aria-label="Has flags" />}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{done ? `${ev.total}/${ev.maxTotal}` : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{pct ?? "—"}</td>
                    <td className={cn("px-3 py-2 font-semibold", pct != null && pct < exam.passMark && "text-destructive")}>{pct == null ? "—" : letterGrade(pct, exam.passMark)}</td>
                    <td className="px-3 py-2"><span className={cn("rounded-full px-2 py-0.5 text-xs", STATUS_CLASS[st])}>{STATUS_LABEL[st]}</span></td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" asChild><Link href={`/exams/${exam.id}/review/${s.id}`}>{ev?.status === "graded" ? "Review" : "Open"}</Link></Button>
                        {done && <Button size="icon-sm" variant="ghost" asChild aria-label="Report"><Link href={`/exams/${exam.id}/report/${s.id}`}><FileText /></Link></Button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
