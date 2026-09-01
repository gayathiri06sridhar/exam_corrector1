import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, CircleDashed, Cpu, FileSearch, Play, ScanLine, Sparkles } from "lucide-react";
import { Link, useLocation } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useExamWorkflow } from "@/lib/exam-workflow";
import { WorkflowLoading } from "@/components/WorkflowLoading";

const stages = [
  { threshold: 0, title: "OCR / source preparation", detail: "Registers the stored answer-sheet signal." , icon: ScanLine },
  { threshold: 35, title: "ANALYSIS / answer comparison", detail: "Prepares a review path against the selected strictness." , icon: FileSearch },
  { threshold: 72, title: "SCORE / teacher feedback", detail: "Produces deterministic marks and reviewable observations." , icon: Sparkles },
];

export default function EvaluatePage() {
  const [, setLocation] = useLocation();
  const { data, access, isPreparingWorkspace, refresh } = useExamWorkflow();
  const evaluate = trpc.workflow.evaluate.useMutation();
  const [isRunning, setIsRunning] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const finalising = useRef(false);

  const queueReady = useMemo(() => Boolean(data?.workflow.subject && data?.workflow.questionPaperFileId && data.students.length && data.students.every(student => student.status === "ready")), [data]);
  const currentStudent = data?.students[currentIndex];
  const overallProgress = data?.students.length ? Math.round(((currentIndex + progress / 100) / data.students.length) * 100) : 0;

  useEffect(() => {
    if (!isRunning || !data || !access) return;
    const interval = window.setInterval(() => {
      setProgress(previous => {
        if (previous < 100) return Math.min(100, previous + 4);
        if (currentIndex < data.students.length - 1) {
          setCurrentIndex(index => index + 1);
          return 0;
        }
        if (!finalising.current) {
          finalising.current = true;
          void (async () => {
            try {
              await evaluate.mutateAsync(access);
              await refresh();
              toast.success("Assessment results are ready for teacher review.");
              setLocation("/results");
            } catch (error) {
              toast.error(error instanceof Error ? error.message : "Evaluation could not be completed.");
              finalising.current = false;
              setIsRunning(false);
            }
          })();
        }
        return 100;
      });
    }, 105);
    return () => window.clearInterval(interval);
  }, [access, currentIndex, data, evaluate, isRunning, refresh, setLocation]);

  if (isPreparingWorkspace || !data || !access) return <WorkflowLoading label="Loading evaluation engine" />;
  if (!queueReady) return <section className="setup-required-page"><Link className="back-link" href="/students"><ArrowLeft size={16} /> Student Queue</Link><div className="blueprint-panel setup-required-card"><AlertTriangle size={27} /><p className="eyebrow">READINESS LOCK ACTIVE</p><h1>Complete each<br /><em>input signal.</em></h1><p>Evaluation requires a subject, one stored question paper, and a stored answer sheet for every queued student.</p><Link href="/students" className="technical-primary-button">Review Student Queue <ArrowLeft size={17} /></Link></div></section>;

  const start = () => { setCurrentIndex(0); setProgress(0); finalising.current = false; setIsRunning(true); };
  return (
    <section className="evaluate-page">
      <Link className="back-link" href="/students"><ArrowLeft size={16} /> Student Queue</Link>
      <div className="page-heading compact"><div><div className="page-kicker"><span>04</span><i /> Evaluation sequence</div><h1>Run<br /><em>Assessment.</em></h1></div><div className="evaluation-model-label"><Cpu size={18} /> {data.workflow.strictness.toUpperCase()} SIGNAL MODEL</div></div>
      <p className="lead-copy">Execute a staged prototype review across the ready queue. Final scores are deterministic unless usable extracted content and marking criteria are supplied to the structured review service.</p>
      <div className="evaluation-layout">
        <article className="blueprint-panel processing-panel">
          <div className="processing-topline"><div><div className="panel-label">LIVE SIGNAL / STUDENT {String(currentIndex + 1).padStart(2, "0")} OF {String(data.students.length).padStart(2, "0")}</div><h2>{isRunning ? currentStudent?.name : "Ready to evaluate"}</h2><p>{isRunning ? `${currentStudent?.rollNumber} · Assessment signal in progress` : `${data.students.length} stored answer-sheet signals ready in this batch.`}</p></div><div className="algorithm-mark">Σ</div></div>
          <div className="progress-assembly"><div className="progress-label"><span>Current student processing</span><b>{progress}%</b></div><div className="technical-progress"><div style={{ width: `${progress}%` }} /></div><div className="progress-scale"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div></div>
          <div className="stage-list">{stages.map((stage, index) => { const Icon = stage.icon; const complete = progress >= (index === 2 ? 100 : stages[index + 1].threshold); const active = progress >= stage.threshold && !complete && isRunning; return <div key={stage.title} className={`stage-row ${complete ? "complete" : active ? "active" : ""}`}><div className="stage-icon">{complete ? <CheckCircle2 size={18} /> : active ? <CircleDashed className="animate-spin" size={18} /> : <Icon size={18} />}</div><div><b>{stage.title}</b><p>{stage.detail}</p></div><span>{complete ? "DONE" : active ? "ACTIVE" : "QUEUED"}</span></div>})}</div>
          {!isRunning ? <button type="button" onClick={start} className="technical-primary-button run-button"><Play size={17} /> Start staged evaluation</button> : <div className="processing-notice"><CircleDashed className="animate-spin" size={16} /> Do not close this browser tab while the prototype batch is finalising.</div>}
        </article>
        <aside className="evaluation-side-column"><article className="blueprint-panel overall-panel"><div className="panel-label">BATCH VECTOR / Ω</div><p>Overall batch progress</p><strong>{overallProgress}%</strong><div className="overall-line"><i style={{ width: `${overallProgress}%` }} /></div><span>{isRunning ? `${currentIndex + 1} of ${data.students.length} student signals` : "Awaiting run command"}</span></article><article className="blueprint-panel limitation-panel"><AlertTriangle size={18} /><div><b>Prototype boundary</b><p>OCR and camera capture are represented as workflow stages. This release stores selected files but does not yet extract handwritten content automatically.</p></div></article><article className="blueprint-panel criteria-card"><FileSearch size={19} /><div><span>MARKING CRITERIA</span><b>{data.workflow.markingCriteria ? "Configured" : "Not configured"}</b><p>{data.workflow.markingCriteria ? "Structured LLM review can be requested when answer text is available." : "Deterministic teacher-reviewable feedback will be used."}</p></div></article></aside>
      </div>
    </section>
  );
}
