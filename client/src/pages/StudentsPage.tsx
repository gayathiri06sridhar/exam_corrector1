import { ChangeEvent, FormEvent, useMemo, useState } from "react";
import { ArrowLeft, Camera, FileCheck2, FileUp, Play, Plus, Trash2, UsersRound } from "lucide-react";
import { Link, useLocation } from "wouter";
import { toast } from "sonner";
import { toDataUrl, useExamWorkflow } from "@/lib/exam-workflow";
import { WorkflowLoading } from "@/components/WorkflowLoading";
import { trpc } from "@/lib/trpc";

export default function StudentsPage() {
  const [, setLocation] = useLocation();
  const { data, access, isPreparingWorkspace, refresh } = useExamWorkflow();
  const addStudent = trpc.workflow.addStudent.useMutation();
  const removeStudent = trpc.workflow.removeStudent.useMutation();
  const uploadFile = trpc.workflow.uploadFile.useMutation();
  const [name, setName] = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [uploadingStudentId, setUploadingStudentId] = useState<string | null>(null);

  const filesByStudent = useMemo(() => new Map((data?.files ?? []).filter(file => file.studentId).map(file => [file.studentId!, file])), [data?.files]);
  if (isPreparingWorkspace || !data || !access) return <WorkflowLoading label="Loading student intake queue" />;
  const hasRequiredSetup = Boolean(data.workflow.subject && data.workflow.questionPaperFileId);
  const readyCount = data.students.filter(student => student.status === "ready").length;
  const queueReady = hasRequiredSetup && data.students.length > 0 && readyCount === data.students.length;

  const handleAddStudent = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await addStudent.mutateAsync({ ...access, name, rollNumber });
      setName(""); setRollNumber("");
      await refresh();
      toast.success("Student added to the evaluation queue.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "The student could not be added."); }
  };

  const handleAnswerSheet = async (studentId: string, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingStudentId(studentId);
    try {
      const dataUrl = await toDataUrl(file);
      await uploadFile.mutateAsync({ ...access, studentId, kind: "answer_sheet", originalName: file.name, mimeType: file.type, dataUrl });
      await refresh();
      toast.success("Answer sheet stored and marked ready.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "The answer sheet could not be stored."); }
    finally { setUploadingStudentId(null); event.target.value = ""; }
  };

  if (!hasRequiredSetup) return <section className="setup-required-page"><Link className="back-link" href="/setup"><ArrowLeft size={16} /> Paper Setup</Link><div className="blueprint-panel setup-required-card"><FileUp size={27} /><p className="eyebrow">DEPENDENCY MISSING</p><h1>Calibrate the source<br /><em>before queueing.</em></h1><p>Add a question paper and subject in Paper Setup before building the student queue.</p><Link href="/setup" className="technical-primary-button">Open Paper Setup <ArrowLeft size={17} /></Link></div></section>;

  return (
    <section className="students-page">
      <Link className="back-link" href="/setup"><ArrowLeft size={16} /> Paper Setup</Link>
      <div className="page-heading compact"><div><div className="page-kicker"><span>03</span><i /> Submission intake</div><h1>Student<br /><em>Queue.</em></h1></div><div className={`queue-readiness ${queueReady ? "ready" : ""}`}><span /> {queueReady ? "EVALUATION READY" : `${readyCount} / ${data.students.length} SHEETS READY`}</div></div>
      <p className="lead-copy">Build the assessment cohort and attach one stored answer sheet to every student. Evaluation stays locked until the queue is complete.</p>
      <div className="students-layout">
        <aside className="blueprint-panel add-student-panel"><div className="panel-label">INPUT C / STUDENT RECORD</div><h2>Add student</h2><form onSubmit={handleAddStudent} className="student-form"><label htmlFor="student-name">Full name</label><input id="student-name" value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Priya Shah" minLength={2} required /><label htmlFor="roll-number">Roll number</label><input id="roll-number" value={rollNumber} onChange={event => setRollNumber(event.target.value)} placeholder="e.g. MAT-2024-017" required /><button type="submit" disabled={addStudent.isPending} className="technical-primary-button">{addStudent.isPending ? "Adding record…" : <><Plus size={17} /> Add to queue</>}</button></form><div className="capture-prototype"><Camera size={18} /><div><b>Camera capture</b><p>Prototype control only. Select a file below to store an answer sheet.</p></div></div></aside>
        <article className="blueprint-panel queue-panel"><div className="panel-header"><div><div className="panel-label">QUEUE VECTOR / N = {data.students.length}</div><h2>Active submissions</h2></div><UsersRound size={20} /></div>{data.students.length ? <div className="student-queue-list">{data.students.map((student, index) => { const file = filesByStudent.get(student.id); const isUploading = uploadingStudentId === student.id; return <div className={`student-queue-row ${file ? "is-ready" : ""}`} key={student.id}><div className="queue-index">{String(index + 1).padStart(2, "0")}</div><div className="student-name"><b>{student.name}</b><span>{student.rollNumber}</span></div><div className="sheet-state">{file ? <><FileCheck2 size={15} /><span>{file.originalName}</span></> : <><span className="state-dot" /> <span>sheet required</span></>}</div><div className="queue-actions"><button type="button" onClick={() => toast.info("Camera capture is a prototype action. Select a saved answer-sheet file to continue.")} aria-label={`Prototype camera capture for ${student.name}`} className="icon-queue-button"><Camera size={16} /></button><label className={`file-queue-button ${isUploading ? "loading" : ""}`}><FileUp size={15} /> {isUploading ? "Storing…" : file ? "Replace" : "Select file"}<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={event => handleAnswerSheet(student.id, event)} disabled={isUploading} /></label><button type="button" onClick={async () => { try { await removeStudent.mutateAsync({ ...access, studentId: student.id }); await refresh(); toast.success("Student removed from queue."); } catch { toast.error("The student could not be removed."); } }} aria-label={`Remove ${student.name}`} className="icon-queue-button remove" disabled={removeStudent.isPending}><Trash2 size={16} /></button></div></div>})}</div> : <div className="queue-empty"><UsersRound size={26} /><h3>The queue is empty.</h3><p>Add the first student record to begin assembling this assessment batch.</p></div>}
          <div className="queue-footer"><div><span>READINESS CONDITION</span><p>Subject + question paper + one stored sheet per student</p></div><button type="button" disabled={!queueReady} onClick={() => setLocation("/evaluate")} className="technical-primary-button evaluation-button"><Play size={17} /> {queueReady ? "Start evaluation" : "Queue not ready"}</button></div>
        </article>
      </div>
    </section>
  );
}
