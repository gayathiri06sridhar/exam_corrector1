import { ArrowUpRight, CheckCircle2, Clock3, FileStack, Play, ScanLine, UsersRound } from "lucide-react";
import { Link } from "wouter";
import { useExamWorkflow } from "@/lib/exam-workflow";
import { WorkflowLoading } from "@/components/WorkflowLoading";

function StatCard({ label, value, annotation, accent, icon: Icon }: { label: string; value: string; annotation: string; accent: "cyan" | "pink" | "blue"; icon: typeof Clock3 }) {
  return <article className={`stat-card stat-${accent}`}><div className="stat-icon"><Icon size={20} /></div><div><p>{label}</p><strong>{value}</strong><span>{annotation}</span></div></article>;
}

export default function DashboardPage() {
  const { data, isPreparingWorkspace } = useExamWorkflow();
  if (isPreparingWorkspace || !data) return <WorkflowLoading />;
  const { workflow, students, files } = data;
  const readyStudents = students.filter(student => student.status === "ready").length;
  const completedStudents = students.filter(student => student.status === "completed").length;
  const hasPaper = Boolean(workflow.questionPaperFileId);
  const hasStarted = Boolean(workflow.subject || students.length || hasPaper);
  const evaluationReady = hasPaper && Boolean(workflow.subject) && students.length > 0 && readyStudents === students.length;
  const hasResults = workflow.status === "completed";
  const activities = [
    hasPaper ? { label: `Question paper stored: ${workflow.questionPaperName}`, detail: "server-side file reference", icon: FileStack } : null,
    students.length ? { label: `${students.length} student${students.length === 1 ? "" : "s"} in the active queue`, detail: `${readyStudents} answer sheet${readyStudents === 1 ? "" : "s"} ready`, icon: UsersRound } : null,
    hasResults ? { label: "Assessment run completed", detail: new Date(workflow.evaluatedAt!).toLocaleString(), icon: CheckCircle2 } : null,
  ].filter(Boolean) as Array<{ label: string; detail: string; icon: typeof FileStack }>;

  return (
    <section className="dashboard-page">
      <div className="page-heading"><div><div className="page-kicker"><span>01</span><i /> Live assessment view</div><h1>Command<br /><em>Center.</em></h1></div><div className={`workflow-status status-${workflow.status}`}>{workflow.status}<span /></div></div>
      <p className="lead-copy">A current signal for your active evaluation workflow. Every metric below is derived from the stored workspace state.</p>

      <div className="stats-grid">
        <StatCard label="Queue readiness" value={`${readyStudents}/${students.length}`} annotation="sheets ready for review" accent="cyan" icon={UsersRound} />
        <StatCard label="Question source" value={hasPaper ? "Ready" : "Pending"} annotation={hasPaper ? "paper is stored securely" : "select source material"} accent="pink" icon={FileStack} />
        <StatCard label="Completed" value={`${completedStudents}`} annotation={hasResults ? "current batch available" : "no result set yet"} accent="blue" icon={CheckCircle2} />
      </div>

      <div className="dashboard-grid">
        <article className="blueprint-panel action-panel">
          <div className="panel-label">PRIMARY ACTION / β.02</div>
          <h2>{hasResults ? "Review current results" : evaluationReady ? "Run the evaluation" : hasStarted ? "Continue setup" : "Start an evaluation"}</h2>
          <p>{hasResults ? "Inspect batch signals, student feedback, and teacher-review notes." : evaluationReady ? "All readiness checks have passed. The staged prototype evaluation can now begin." : hasStarted ? "Complete the remaining setup signals to enable staged evaluation." : "Add a source paper, configure evaluation criteria, and build a student queue."}</p>
          <Link href={hasResults ? "/results" : evaluationReady ? "/evaluate" : hasPaper ? "/students" : "/setup"} className="technical-primary-button panel-cta">
            {hasResults ? "Open results review" : evaluationReady ? "Start staged evaluation" : hasStarted ? "Continue workflow" : "Configure question paper"}<ArrowUpRight size={18} />
          </Link>
          <div className="readiness-line"><span>σ</span><p>{evaluationReady ? "READY / source + subject + answer sheets verified" : `WAITING / ${hasPaper ? "source" : "source missing"} · ${workflow.subject ? "subject" : "subject missing"} · ${readyStudents}/${students.length || 0} sheets`}</p></div>
        </article>

        <article className="blueprint-panel activity-panel">
          <div className="panel-header"><div><div className="panel-label">STATE TRACE / γ.03</div><h2>Current activity</h2></div><Clock3 size={20} /></div>
          {activities.length ? <div className="activity-trace">{activities.map((item, index) => { const Icon = item.icon; return <div key={item.label} className="activity-row"><div className="activity-dot"><Icon size={14} /></div><div><p>{item.label}</p><span>{item.detail}</span></div><b>{String(index + 1).padStart(2, "0")}</b></div>})}</div> : <div className="activity-empty"><ScanLine size={21} /><p>No assessment signals recorded.</p><span>Start by defining the question paper.</span></div>}
        </article>
      </div>

      <div className="quick-links"><Link href="/setup"><FileStack size={20} /><span><b>Paper setup</b><small>Subject, criteria, strictness</small></span><ArrowUpRight size={16} /></Link><Link href="/students"><UsersRound size={20} /><span><b>Student queue</b><small>Answer-sheet readiness</small></span><ArrowUpRight size={16} /></Link><Link href="/evaluate"><Play size={20} /><span><b>Evaluation run</b><small>OCR → analysis → score</small></span><ArrowUpRight size={16} /></Link></div>
    </section>
  );
}
