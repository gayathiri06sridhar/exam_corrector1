import { ResultsTab } from "@/components/exam/ResultsTab";
import { SetupTab } from "@/components/exam/SetupTab";
import { StudentsTab } from "@/components/exam/StudentsTab";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { sqlDate } from "@/lib/format";
import { trpc } from "@/lib/trpc";
import { STRICTNESS_INFO } from "@shared/grading";
import { format } from "date-fns";
import { ArrowLeft, Copy, Download, History, MoreHorizontal, Printer, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Link, useLocation } from "wouter";

const TABS = ["setup", "students", "results", "activity"] as const;

export default function ExamPage({ examId, tab }: { examId: string; tab?: string }) {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const bundle = trpc.exams.get.useQuery({ examId }, { refetchInterval: q => (q.state.data?.students.some(s => s.evaluation?.status === "grading") ? 3000 : false) });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const duplicate = trpc.exams.duplicate.useMutation({
    onSuccess: e => { toast.success("Exam duplicated with its rubric"); utils.exams.list.invalidate(); navigate(`/exams/${e.id}/setup`); },
  });
  const del = trpc.exams.delete.useMutation({
    onSuccess: () => { toast.success("Exam deleted"); utils.exams.list.invalidate(); navigate("/"); },
    onError: e => toast.error(e.message),
  });

  if (bundle.error) {
    return (
      <div className="py-20 text-center">
        <p className="text-muted-foreground">{bundle.error.message}</p>
        <Button asChild variant="link"><Link href="/">Back to exams</Link></Button>
      </div>
    );
  }
  if (!bundle.data) return <div className="grid gap-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;

  const { exam, students, criteria } = bundle.data;
  const hasAnySheet = students.some(s => s.files.length);
  const current = (TABS as readonly string[]).includes(tab ?? "") ? tab! : criteria.length && students.length ? (hasAnySheet ? "results" : "students") : "setup";

  return (
    <div className="grid gap-6">
      <div>
        <Link href="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All exams</Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold tracking-tight">{exam.title}</h1>
            <p className="text-sm text-muted-foreground">
              {[exam.subject, exam.className, `${bundle.data.totalMarks} marks`, `${STRICTNESS_INFO[exam.strictness].label} marking`].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" asChild><a href={`/api/exams/${exam.id}/export.csv`}><Download /> Export CSV</a></Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild><Link href={`/exams/${exam.id}/report`}><Printer /> Print all reports</Link></DropdownMenuItem>
                <DropdownMenuItem onClick={() => duplicate.mutate({ examId })}><Copy /> Duplicate setup</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => setConfirmDelete(true)}><Trash2 /> Delete exam</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      <Tabs value={current} onValueChange={v => navigate(`/exams/${examId}/${v}`, { replace: true })}>
        <TabsList>
          <TabsTrigger value="setup">1 · Setup</TabsTrigger>
          <TabsTrigger value="students">2 · Students & grading</TabsTrigger>
          <TabsTrigger value="results">3 · Results</TabsTrigger>
          <TabsTrigger value="activity"><History className="size-4" /> Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="setup" className="mt-4"><SetupTab bundle={bundle.data} /></TabsContent>
        <TabsContent value="students" className="mt-4"><StudentsTab bundle={bundle.data} /></TabsContent>
        <TabsContent value="results" className="mt-4"><ResultsTab bundle={bundle.data} /></TabsContent>
        <TabsContent value="activity" className="mt-4">
          <div className="rounded-xl border bg-card">
            {bundle.data.audit.length === 0 && <p className="p-6 text-sm text-muted-foreground">No activity yet.</p>}
            <ul className="divide-y">
              {bundle.data.audit.map(a => (
                <li key={a.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 text-sm">
                  <span className="w-36 shrink-0 font-mono text-xs text-muted-foreground">{format(sqlDate(a.createdAt), "d MMM yyyy, HH:mm")}</span>
                  <span className="font-medium">{a.action.replace(/[._]/g, " ")}</span>
                  <span className="text-muted-foreground">{a.detail}</span>
                </li>
              ))}
            </ul>
          </div>
        </TabsContent>
      </Tabs>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{exam.title}”?</AlertDialogTitle>
            <AlertDialogDescription>This permanently removes the rubric, {students.length} student(s), all uploaded files and results.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={() => del.mutate({ examId })}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
