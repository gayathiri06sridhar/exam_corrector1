import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";
import { CheckCircle2, FileUp, History, PencilLine, Plus, RefreshCcw, ShieldCheck, Sparkles, UploadCloud, UserPlus, Video } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { supabase } from "@/lib/supabase";

type CorrectionMode = "strict" | "normal" | "partial_credit";
type RubricDraft = { id: string; label: string; maxMarks: number; requiredEvidence: string; acceptedAlternatives: string; deductions: string };
type AdjustmentDraft = { marks: number; note: string };

const modes: Array<{ value: CorrectionMode; label: string; detail: string }> = [
  { value: "strict", label: "Strict", detail: "Explicit rubric evidence only; do not infer omitted work." },
  { value: "normal", label: "Normal", detail: "Credit substantively correct method and conclusion." },
  { value: "partial_credit", label: "Partial Credit", detail: "Award marks per observable concept or demonstrated method step." },
];
const blankRubric = (): RubricDraft => ({ id: crypto.randomUUID(), label: "Method and reasoning", maxMarks: 10, requiredEvidence: "Show relevant working and final conclusion.", acceptedAlternatives: "", deductions: "" });
const toLines = (value: string) => value.split("\n").map(item => item.trim()).filter(Boolean);

export default function ProductionAssessmentWorkspace() {
  const utils = trpc.useUtils();
  const status = trpc.assessment.integrationStatus.useQuery();
  const assessments = trpc.assessment.list.useQuery(undefined, { retry: false });
  const [assessmentId, setAssessmentId] = useState<string>("");
  const activeId = assessmentId || assessments.data?.[0]?.id || "";
  const detail = trpc.assessment.detail.useQuery({ assessmentId: activeId }, { enabled: Boolean(activeId), retry: false });
  const create = trpc.assessment.create.useMutation({ onSuccess: created => { setAssessmentId(created.id); void utils.assessment.list.invalidate(); toast.success("Assessment created. Define the rubric next."); } });
  const addStudent = trpc.assessment.addStudent.useMutation({ onSuccess: () => void utils.assessment.detail.invalidate({ assessmentId: activeId }) });
  const saveRubric = trpc.assessment.saveRubric.useMutation({ onSuccess: () => { void utils.assessment.detail.invalidate({ assessmentId: activeId }); toast.success("Rubric saved."); } });
  const createUploadIntent = trpc.assessment.createUploadIntent.useMutation();
  const confirmMedia = trpc.assessment.confirmMedia.useMutation({ onSuccess: () => void utils.assessment.detail.invalidate({ assessmentId: activeId }) });
  const ingest = trpc.assessment.ingestMediaForEvaluation.useMutation({ onSuccess: () => void utils.assessment.detail.invalidate({ assessmentId: activeId }) });
  const createJob = trpc.assessment.createEvaluationJob.useMutation({ onSuccess: () => void utils.assessment.detail.invalidate({ assessmentId: activeId }) });
  const runEvaluation = trpc.assessment.runGeminiEvaluation.useMutation({ onSuccess: () => { void utils.assessment.detail.invalidate({ assessmentId: activeId }); toast.success("Gemini draft evaluation is ready for teacher review."); } });
  const retryEvaluation = trpc.assessment.retryEvaluation.useMutation({ onSuccess: () => void utils.assessment.detail.invalidate({ assessmentId: activeId }) });
  const adjustCriterion = trpc.assessment.adjustCriterion.useMutation({ onSuccess: () => { void utils.assessment.detail.invalidate({ assessmentId: activeId }); toast.success("Criterion adjustment added to the audit trail."); } });
  const approve = trpc.assessment.approveEvaluation.useMutation({ onSuccess: () => { void utils.assessment.detail.invalidate({ assessmentId: activeId }); toast.success("Teacher approval recorded in the audit trail."); } });
  const [subject, setSubject] = useState("");
  const [mode, setMode] = useState<CorrectionMode>("normal");
  const [studentName, setStudentName] = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [rubric, setRubric] = useState<RubricDraft[]>([blankRubric()]);
  const [adjustments, setAdjustments] = useState<Record<string, AdjustmentDraft>>({});
  const isReady = status.data?.ready === true;
  const mediaByStudent = useMemo(() => new Map((detail.data?.media ?? []).filter(media => media.role === "answer_submission").map(media => [media.student_id, media])), [detail.data?.media]);
  const questionMedia = detail.data?.media.find(media => media.role === "question_paper");
  const scoresByJob = useMemo(() => new Map((detail.data?.jobs ?? []).map(job => [job.id, (detail.data?.criterionScores ?? []).filter(score => score.job_id === job.id)])), [detail.data?.criterionScores, detail.data?.jobs]);
  const decisionByJob = useMemo(() => new Map((detail.data?.decisions ?? []).map(decision => [decision.job_id, decision])), [detail.data?.decisions]);

  useEffect(() => {
    if (!detail.data?.rubric.length) return;
    setRubric(detail.data.rubric.map(item => ({ id: item.id, label: item.label, maxMarks: Number(item.max_marks), requiredEvidence: item.required_evidence ?? "", acceptedAlternatives: Array.isArray(item.accepted_alternatives) ? item.accepted_alternatives.join("\n") : "", deductions: Array.isArray(item.deductions) ? item.deductions.join("\n") : "" })));
  }, [detail.data?.rubric]);

  const submitAssessment = (event: FormEvent) => { event.preventDefault(); create.mutate({ subject: subject.trim(), correctionMode: mode }); };
  const submitStudent = (event: FormEvent) => {
    event.preventDefault();
    if (!activeId) return toast.error("Create an assessment before adding students.");
    addStudent.mutate({ assessmentId: activeId, name: studentName.trim(), rollNumber: rollNumber.trim() }, { onSuccess: () => { setStudentName(""); setRollNumber(""); toast.success("Student added to the private assessment queue."); } });
  };
  const updateRubric = (index: number, patch: Partial<RubricDraft>) => setRubric(previous => previous.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row));
  const uploadMedia = async (event: ChangeEvent<HTMLInputElement>, role: "question_paper" | "answer_submission", studentId?: string) => {
    const file = event.target.files?.[0];
    if (!file || !activeId) return;
    if (!supabase) return toast.error("Supabase browser configuration is unavailable.");
    try {
      const descriptor = { originalName: file.name, mimeType: file.type, byteSize: file.size, role, studentId };
      const intent = await createUploadIntent.mutateAsync({ assessmentId: activeId, media: descriptor });
      const { error } = await supabase.storage.from(intent.bucket).uploadToSignedUrl(intent.objectPath, intent.token, file, { contentType: file.type });
      if (error) throw error;
      await confirmMedia.mutateAsync({ assessmentId: activeId, mediaId: intent.mediaId, objectPath: intent.objectPath, descriptor });
      toast.success(`${file.name} stored privately. Start ingestion before evaluation.`);
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : "Private upload failed."); }
    finally { event.target.value = ""; }
  };
  const runForStudent = async (studentId: string, existingJobId?: string) => {
    if (!activeId || !questionMedia || questionMedia.status !== "ready") return toast.error("Ingest the question source with Gemini before starting evaluation.");
    const answer = mediaByStudent.get(studentId);
    if (!answer || answer.status !== "ready") return toast.error("Ingest this student’s answer media with Gemini before evaluation.");
    try {
      const job = existingJobId ? { id: existingJobId } : await createJob.mutateAsync({ assessmentId: activeId, studentId });
      await runEvaluation.mutateAsync({ assessmentId: activeId, studentId, jobId: job.id, questionMediaId: questionMedia.id, answerMediaId: answer.id, correctionMode: detail.data?.assessment.correction_mode as CorrectionMode });
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : "Could not run the secure Gemini evaluation."); }
  };
  const rerun = async (jobId: string, studentId: string) => { try { await retryEvaluation.mutateAsync({ jobId }); await runForStudent(studentId, jobId); } catch (reason) { toast.error(reason instanceof Error ? reason.message : "Could not re-run evaluation."); } };
  const finalScore = (jobId: string) => {
    const scores = scoresByJob.get(jobId) ?? [];
    const possible = scores.reduce((total, score) => total + Number(score.max_marks), 0);
    const awarded = scores.reduce((total, score) => total + Number(score.teacher_awarded_marks ?? score.awarded_marks), 0);
    return possible > 0 ? Number(((awarded / possible) * 100).toFixed(2)) : 0;
  };

  return <section className="dashboard-page production-workspace">
    <div className="page-heading compact"><div><div className="page-kicker"><span>PROD</span><i /> Supabase + Gemini</div><h1>Assessment<br /><em>Control.</em></h1><p>Private media, criterion-based correction, and teacher-owned approval controls.</p></div><div className={`system-state ${isReady ? "positive" : "warning"}`}><ShieldCheck size={18} /> {isReady ? "Production integrations ready" : "Owner configuration required"}</div></div>
    {!isReady ? <div className="blueprint-panel"><div className="panel-label">ACTIVATION REQUIRED</div><h2>Secure configuration has not been added.</h2><p>Enter the owner-supplied Supabase and Gemini environment values before using live accounts, private uploads, media ingestion, or AI scoring. The development identity and synthetic test adapter are disabled in production builds.</p></div> : null}
    <div className="dashboard-grid production-grid"><article className="blueprint-panel"><div className="panel-label">01 / CREATE ASSESSMENT</div><h2>Correction protocol</h2><form onSubmit={submitAssessment} className="technical-form"><label>Subject</label><input value={subject} onChange={event => setSubject(event.target.value)} required placeholder="e.g. Advanced calculus" /><fieldset className="strictness-fieldset"><legend>Teacher correction mode</legend>{modes.map(item => <label className="strictness-option" key={item.value}><input type="radio" checked={mode === item.value} onChange={() => setMode(item.value)} /><span><b>{item.label}</b><small>{item.detail}</small></span></label>)}</fieldset><button className="technical-primary-button" disabled={!isReady || create.isPending}><Plus size={16} /> Create assessment</button></form></article><article className="blueprint-panel"><div className="panel-label">02 / ASSESSMENT QUEUE</div><h2>Private teacher workspace</h2><select value={activeId} onChange={event => setAssessmentId(event.target.value)} disabled={!isReady || assessments.isLoading}><option value="">{assessments.data?.length ? "Select an assessment" : "No assessments yet"}</option>{assessments.data?.map(item => <option key={item.id} value={item.id}>{item.subject} · {item.correction_mode}</option>)}</select>{detail.data ? <div className="status-stream"><span>Mode: <b>{detail.data.assessment.status}</b></span><span>Rubric criteria: <b>{detail.data.rubric.length}</b></span><span>Students: <b>{detail.data.students.length}</b></span></div> : <p className="muted-copy">Create or select an assessment to configure its rubric, queue, and media.</p>}</article></div>
    {activeId && detail.data ? <>
      <div className="dashboard-grid production-grid"><article className="blueprint-panel"><div className="panel-label">03 / RUBRIC AUTHORING</div><h2>Criterion-level marks</h2><p className="muted-copy">Use separate lines for accepted alternatives and deductions.</p>{rubric.map((item, index) => <div className="rubric-editor" key={item.id}><input aria-label="Criterion label" value={item.label} onChange={event => updateRubric(index, { label: event.target.value })} /><input aria-label="Maximum marks" type="number" min="0.5" step="0.5" value={item.maxMarks} onChange={event => updateRubric(index, { maxMarks: Number(event.target.value) })} /><input aria-label="Required evidence" value={item.requiredEvidence} onChange={event => updateRubric(index, { requiredEvidence: event.target.value })} /><textarea aria-label="Accepted alternatives" value={item.acceptedAlternatives} onChange={event => updateRubric(index, { acceptedAlternatives: event.target.value })} placeholder="Accepted alternatives, one per line" /><textarea aria-label="Deductions" value={item.deductions} onChange={event => updateRubric(index, { deductions: event.target.value })} placeholder="Deductions, one per line" /></div>)}<div className="inline-actions"><button type="button" onClick={() => setRubric(previous => [...previous, blankRubric()])}><Plus size={15} /> Criterion</button><button type="button" onClick={() => saveRubric.mutate({ assessmentId: activeId, items: rubric.map(item => ({ id: item.id, label: item.label, maxMarks: item.maxMarks, requiredEvidence: item.requiredEvidence || undefined, acceptedAlternatives: toLines(item.acceptedAlternatives), deductions: toLines(item.deductions) })) })} disabled={saveRubric.isPending}><CheckCircle2 size={15} /> Save rubric</button></div></article><article className="blueprint-panel"><div className="panel-label">04 / QUESTION SOURCE</div><h2>PDF, image, or video</h2><label className="file-dropzone"><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,video/mp4,video/webm,video/quicktime" onChange={event => void uploadMedia(event, "question_paper")} /><FileUp size={24} /><span>{questionMedia ? `${questionMedia.original_name} · ${questionMedia.status}` : "Choose private assessment source"}</span></label>{questionMedia?.status === "uploaded" ? <button type="button" className="technical-primary-button" onClick={() => ingest.mutate({ mediaId: questionMedia.id })} disabled={ingest.isPending}><UploadCloud size={16} /> Ingest with Gemini</button> : null}{questionMedia?.status === "failed" ? <p className="form-error">{questionMedia.failure_reason}</p> : null}</article></div>
      <div className="dashboard-grid production-grid"><article className="blueprint-panel"><div className="panel-label">05 / STUDENT QUEUE</div><h2>Submission ownership</h2><form onSubmit={submitStudent} className="technical-form"><input value={studentName} onChange={event => setStudentName(event.target.value)} placeholder="Student name" required /><input value={rollNumber} onChange={event => setRollNumber(event.target.value)} placeholder="Roll number" required /><button type="submit" disabled={addStudent.isPending}><UserPlus size={16} /> Add student</button></form><div className="student-production-list">{detail.data.students.map(student => { const answer = mediaByStudent.get(student.id); return <div key={student.id}><span><b>{student.name}</b><small>{student.roll_number}</small></span><label className="mini-file"><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,video/mp4,video/webm,video/quicktime" onChange={event => void uploadMedia(event, "answer_submission", student.id)} />{answer ? `${answer.status}: ${answer.original_name}` : "Upload answer"}</label>{answer?.status === "uploaded" ? <button type="button" onClick={() => ingest.mutate({ mediaId: answer.id })}><Video size={14} /> Ingest</button> : null}{answer?.status === "ready" ? <button type="button" onClick={() => void runForStudent(student.id)} disabled={runEvaluation.isPending}><Sparkles size={14} /> Evaluate</button> : null}</div>; })}</div></article>
      <article className="blueprint-panel"><div className="panel-label">06 / TEACHER REVIEW</div><h2>Approval remains human.</h2><p>Gemini results are draft evidence. Save any criterion adjustment, then approve the calculated final score.</p><div className="review-job-list">{detail.data.jobs.map(job => { const scores = scoresByJob.get(job.id) ?? []; const final = finalScore(job.id); const decision = decisionByJob.get(job.id); return <div className="review-job" key={job.id}><header><span><b>{job.status.replaceAll("_", " ")}</b><small>{job.overall_score ?? "—"} / 100 · confidence {job.confidence ?? "—"} · attempt {job.attempt_count}</small></span>{job.error_message ? <small className="form-error">{job.error_message}</small> : null}</header>{job.summary ? <p>{job.summary}</p> : null}{scores.map(score => { const draft = adjustments[score.id] ?? { marks: Number(score.teacher_awarded_marks ?? score.awarded_marks), note: score.teacher_note ?? "" }; return <div className="criterion-review" key={score.id}><span><b>{Number(score.teacher_awarded_marks ?? score.awarded_marks)} / {score.max_marks}</b><small>{score.evidence}</small>{Array.isArray(score.source_references) ? <small>{score.source_references.join(" · ")}</small> : null}</span><input aria-label="Teacher-adjusted marks" type="number" min="0" max={Number(score.max_marks)} step="0.5" value={draft.marks} onChange={event => setAdjustments(previous => ({ ...previous, [score.id]: { ...draft, marks: Number(event.target.value) } }))} /><textarea aria-label="Teacher adjustment note" value={draft.note} onChange={event => setAdjustments(previous => ({ ...previous, [score.id]: { ...draft, note: event.target.value } }))} placeholder="Reason for teacher adjustment" /><button type="button" onClick={() => adjustCriterion.mutate({ scoreId: score.id, teacherAwardedMarks: draft.marks, teacherNote: draft.note || "Teacher confirmed this criterion." })} disabled={adjustCriterion.isPending}><PencilLine size={13} /> Save</button></div>; })}<footer><span>Final score: <b>{decision?.final_score ?? final} / 100</b></span>{["review_required", "completed"].includes(job.status) && !decision ? <button type="button" onClick={() => approve.mutate({ jobId: job.id, finalScore: final, teacherNote: "Approved after source review and criterion check." })} disabled={approve.isPending}><CheckCircle2 size={14} /> Approve</button> : null}{["failed", "review_required", "completed"].includes(job.status) && !decision ? <button type="button" onClick={() => void rerun(job.id, job.student_id)} disabled={retryEvaluation.isPending || runEvaluation.isPending}><RefreshCcw size={14} /> Re-run</button> : null}</footer></div>; })}</div></article></div>
      <article className="blueprint-panel audit-panel"><div className="panel-label">07 / AUDIT HISTORY</div><h2><History size={19} /> Teacher actions and system events</h2><div className="audit-list">{detail.data.auditEvents.map(event => <div key={event.id}><b>{event.action.replaceAll("_", " ")}</b><small>{new Date(event.created_at).toLocaleString()}</small></div>)}</div></article>
    </> : null}
  </section>;
}
