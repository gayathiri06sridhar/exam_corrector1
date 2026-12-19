import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { sqlDate } from "@/lib/format";
import { trpc } from "@/lib/trpc";
import { STRICTNESS, STRICTNESS_INFO, type Strictness } from "@shared/grading";
import { formatDistanceToNow } from "date-fns";
import { BookOpenCheck, ClipboardList, GraduationCap, Plus, Search, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Link, useLocation } from "wouter";

function NewExamDialog() {
  const [open, setOpen] = useState(false);
  const [strictness, setStrictness] = useState<Strictness>("normal");
  const [, navigate] = useLocation();
  const create = trpc.exams.create.useMutation({
    onSuccess: exam => { setOpen(false); navigate(`/exams/${exam.id}/setup`); },
    onError: e => toast.error(e.message),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> New exam</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create an exam</DialogTitle>
          <DialogDescription>You'll add the question paper, rubric and students next.</DialogDescription>
        </DialogHeader>
        <form
          id="new-exam"
          className="grid gap-4"
          onSubmit={e => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            create.mutate({ title: String(f.get("title")), subject: String(f.get("subject")), className: String(f.get("className")), strictness });
          }}
        >
          <div className="grid gap-1.5"><Label htmlFor="title">Title</Label><Input id="title" name="title" placeholder="Unit 4 test – Quadratics" required autoFocus /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5"><Label htmlFor="subject">Subject</Label><Input id="subject" name="subject" placeholder="Mathematics" /></div>
            <div className="grid gap-1.5"><Label htmlFor="className">Class</Label><Input id="className" name="className" placeholder="Grade 10 B" /></div>
          </div>
          <div className="grid gap-1.5">
            <Label>Marking mode</Label>
            <Select value={strictness} onValueChange={v => setStrictness(v as Strictness)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {STRICTNESS.map(s => <SelectItem key={s} value={s}>{STRICTNESS_INFO[s].label} — <span className="text-muted-foreground">{STRICTNESS_INFO[s].description}</span></SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </form>
        <DialogFooter><Button type="submit" form="new-exam" disabled={create.isPending}>Create exam</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: string | number }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="size-4" />{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

export default function ExamsPage() {
  const me = trpc.auth.me.useQuery();
  const exams = trpc.exams.list.useQuery();
  const [q, setQ] = useState("");
  const list = useMemo(
    () => (exams.data ?? []).filter(e => `${e.title} ${e.subject} ${e.className}`.toLowerCase().includes(q.toLowerCase())),
    [exams.data, q],
  );
  const totals = (exams.data ?? []).reduce((t, e) => ({ students: t.students + e.studentCount, graded: t.graded + e.gradedCount, pending: t.pending + (e.studentCount - e.approvedCount) }), { students: 0, graded: 0, pending: 0 });

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Welcome back{me.data ? `, ${me.data.name.split(" ")[0]}` : ""}</h1>
          <p className="text-muted-foreground">Your exams and grading progress.</p>
        </div>
        <NewExamDialog />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={ClipboardList} label="Exams" value={exams.data?.length ?? "–"} />
        <Stat icon={Users} label="Students" value={totals.students} />
        <Stat icon={BookOpenCheck} label="Graded" value={totals.graded} />
        <Stat icon={GraduationCap} label="Awaiting approval" value={totals.pending} />
      </div>

      {(exams.data?.length ?? 0) > 3 && (
        <div className="relative max-w-sm">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search exams" value={q} onChange={e => setQ(e.target.value)} />
        </div>
      )}

      {exams.isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-40 rounded-xl" />)}</div>
      ) : !exams.data?.length ? (
        <div className="grid place-items-center rounded-xl border border-dashed bg-card/50 px-6 py-16 text-center">
          <ClipboardList className="size-10 text-primary" />
          <h2 className="mt-4 text-lg font-semibold">No exams yet</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">Create an exam, upload the question paper and answer sheets, and let AI draft the marks for you to review.</p>
          <div className="mt-5"><NewExamDialog /></div>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {list.map(e => {
            const pct = e.studentCount ? Math.round((e.approvedCount / e.studentCount) * 100) : 0;
            return (
              <Link key={e.id} href={`/exams/${e.id}`} className="group rounded-xl border bg-card p-5 transition hover:border-primary/50 hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold group-hover:text-primary">{e.title}</h3>
                    <p className="truncate text-sm text-muted-foreground">{[e.subject, e.className].filter(Boolean).join(" · ") || "No subject"}</p>
                  </div>
                  <span className="shrink-0 rounded-md bg-secondary px-2 py-0.5 text-xs">{STRICTNESS_INFO[e.strictness].label}</span>
                </div>
                <div className="mt-4 grid grid-cols-3 text-sm">
                  <div><div className="text-muted-foreground text-xs">Students</div><div className="font-medium tabular-nums">{e.studentCount}</div></div>
                  <div><div className="text-muted-foreground text-xs">Marks</div><div className="font-medium tabular-nums">{e.totalMarks || "–"}</div></div>
                  <div><div className="text-muted-foreground text-xs">Average</div><div className="font-medium tabular-nums">{e.avgPercent == null ? "–" : `${e.avgPercent}%`}</div></div>
                </div>
                <div className="mt-4">
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div>
                  <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                    <span>{e.approvedCount}/{e.studentCount} approved</span>
                    <span>{formatDistanceToNow(sqlDate(e.updatedAt), { addSuffix: true })}</span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
