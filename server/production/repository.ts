import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthenticatedTeacher } from "./supabase";
import type { RubricItem } from "./correction";
import type { MediaDescriptor } from "./media";
import type { GeminiEvaluation } from "./gemini";

type Db = SupabaseClient;
export type EvaluationJobStatus = "queued" | "uploading_to_gemini" | "processing_media" | "evaluating" | "review_required" | "completed" | "failed";

const activeJobStatuses: EvaluationJobStatus[] = ["queued", "uploading_to_gemini", "processing_media", "evaluating"];
const allowedJobTransitions: Record<EvaluationJobStatus, EvaluationJobStatus[]> = {
  queued: ["uploading_to_gemini", "processing_media", "evaluating", "failed"],
  uploading_to_gemini: ["processing_media", "evaluating", "failed"],
  processing_media: ["evaluating", "failed"],
  evaluating: ["review_required", "completed", "failed"],
  review_required: ["queued"],
  completed: ["queued"],
  failed: ["queued"],
};

async function ownedAssessment(db: Db, teacher: AuthenticatedTeacher, assessmentId: string) {
  const { data, error } = await db.from("assessments").select("id, owner_id, status, correction_mode, total_marks").eq("id", assessmentId).eq("owner_id", teacher.id).maybeSingle();
  if (error) throw new Error(`Could not verify assessment ownership: ${error.message}`);
  if (!data) throw new Error("Assessment was not found or does not belong to this teacher.");
  return data;
}

async function createAuditEvent(db: Db, teacher: AuthenticatedTeacher, input: { assessmentId?: string; jobId?: string; action: string; detail?: Record<string, unknown> }) {
  const { error } = await db.from("audit_events").insert({ owner_id: teacher.id, assessment_id: input.assessmentId ?? null, job_id: input.jobId ?? null, action: input.action, detail: input.detail ?? {} });
  if (error) throw new Error(`Could not create audit event: ${error.message}`);
}

async function getOwnedJob(db: Db, teacher: AuthenticatedTeacher, jobId: string) {
  const { data, error } = await db.from("evaluation_jobs").select("id, assessment_id, student_id, owner_id, status, attempt_count, overall_score").eq("id", jobId).eq("owner_id", teacher.id).maybeSingle();
  if (error) throw new Error(`Could not load evaluation job: ${error.message}`);
  if (!data) throw new Error("Evaluation job was not found or does not belong to this teacher.");
  return data;
}

export async function createAssessment(db: Db, teacher: AuthenticatedTeacher, subject: string, correctionMode: "strict" | "normal" | "partial_credit") {
  const { data, error } = await db.from("assessments").insert({ owner_id: teacher.id, subject, correction_mode: correctionMode }).select().single();
  if (error) throw new Error(`Could not create assessment: ${error.message}`);
  await createAuditEvent(db, teacher, { assessmentId: data.id, action: "assessment_created", detail: { correctionMode } });
  return data;
}

export async function listAssessments(db: Db, teacher: AuthenticatedTeacher) {
  const { data, error } = await db.from("assessments").select("id, subject, correction_mode, status, total_marks, created_at, updated_at").eq("owner_id", teacher.id).order("updated_at", { ascending: false });
  if (error) throw new Error(`Could not load assessments: ${error.message}`);
  return data ?? [];
}

export async function getAssessmentDetail(db: Db, teacher: AuthenticatedTeacher, assessmentId: string) {
  const assessment = await ownedAssessment(db, teacher, assessmentId);
  const [rubrics, students, media, jobs, scores, decisions, auditEvents] = await Promise.all([
    db.from("rubric_items").select("id, position, label, max_marks, required_evidence, accepted_alternatives, deductions").eq("assessment_id", assessmentId).eq("owner_id", teacher.id).order("position"),
    db.from("assessment_students").select("id, name, roll_number, created_at").eq("assessment_id", assessmentId).eq("owner_id", teacher.id).order("created_at"),
    db.from("assessment_media").select("id, student_id, role, original_name, mime_type, byte_size, status, failure_reason").eq("assessment_id", assessmentId).eq("owner_id", teacher.id).order("created_at"),
    db.from("evaluation_jobs").select("id, student_id, status, attempt_count, error_message, overall_score, confidence, summary, feedback, teacher_note, review_required, started_at, completed_at, created_at").eq("assessment_id", assessmentId).eq("owner_id", teacher.id).order("created_at", { ascending: false }),
    db.from("criterion_scores").select("id, job_id, rubric_item_id, awarded_marks, max_marks, evidence, source_references, teacher_awarded_marks, teacher_note").eq("owner_id", teacher.id).order("id"),
    db.from("teacher_decisions").select("job_id, final_score, teacher_note, approved_at").eq("owner_id", teacher.id).order("approved_at", { ascending: false }),
    db.from("audit_events").select("id, job_id, action, detail, created_at").eq("assessment_id", assessmentId).eq("owner_id", teacher.id).order("created_at", { ascending: false }).limit(100),
  ]);
  for (const response of [rubrics, students, media, jobs, scores, decisions, auditEvents]) if (response.error) throw new Error(`Could not load assessment detail: ${response.error.message}`);
  const jobIds = new Set((jobs.data ?? []).map(job => job.id));
  return {
    assessment, rubric: rubrics.data ?? [], students: students.data ?? [], media: media.data ?? [], jobs: jobs.data ?? [],
    criterionScores: (scores.data ?? []).filter(score => jobIds.has(score.job_id)),
    decisions: (decisions.data ?? []).filter(decision => jobIds.has(decision.job_id)),
    auditEvents: auditEvents.data ?? [],
  };
}

export async function addAssessmentStudent(db: Db, teacher: AuthenticatedTeacher, input: { assessmentId: string; name: string; rollNumber: string }) {
  await ownedAssessment(db, teacher, input.assessmentId);
  const { data, error } = await db.from("assessment_students").insert({ assessment_id: input.assessmentId, owner_id: teacher.id, name: input.name, roll_number: input.rollNumber }).select("id, name, roll_number").single();
  if (error) throw new Error(`Could not add student: ${error.message}`);
  await createAuditEvent(db, teacher, { assessmentId: input.assessmentId, action: "student_added", detail: { studentId: data.id } });
  return data;
}

export async function saveRubric(db: Db, teacher: AuthenticatedTeacher, assessmentId: string, items: RubricItem[]) {
  await ownedAssessment(db, teacher, assessmentId);
  const { error: deleteError } = await db.from("rubric_items").delete().eq("assessment_id", assessmentId).eq("owner_id", teacher.id);
  if (deleteError) throw new Error(`Could not update the rubric: ${deleteError.message}`);
  const totalMarks = items.reduce((total, item) => total + item.maxMarks, 0);
  const { error: insertError } = await db.from("rubric_items").insert(items.map((item, position) => ({ id: item.id, assessment_id: assessmentId, owner_id: teacher.id, position, label: item.label, max_marks: item.maxMarks, required_evidence: item.requiredEvidence ?? null, accepted_alternatives: item.acceptedAlternatives, deductions: item.deductions })));
  if (insertError) throw new Error(`Could not save rubric items: ${insertError.message}`);
  const { error: assessmentError } = await db.from("assessments").update({ total_marks: totalMarks, status: "collecting", updated_at: new Date().toISOString() }).eq("id", assessmentId).eq("owner_id", teacher.id);
  if (assessmentError) throw new Error(`Could not update assessment total marks: ${assessmentError.message}`);
  await createAuditEvent(db, teacher, { assessmentId, action: "rubric_saved", detail: { itemCount: items.length, totalMarks } });
  return { totalMarks, itemCount: items.length };
}

export async function confirmMediaUpload(db: Db, teacher: AuthenticatedTeacher, input: { mediaId: string; assessmentId: string; descriptor: MediaDescriptor; objectPath: string; geminiFileName?: string | null; geminiFileUri?: string | null }) {
  await ownedAssessment(db, teacher, input.assessmentId);
  const { error } = await db.from("assessment_media").insert({ id: input.mediaId, assessment_id: input.assessmentId, owner_id: teacher.id, student_id: input.descriptor.studentId ?? null, role: input.descriptor.role, object_path: input.objectPath, original_name: input.descriptor.originalName, mime_type: input.descriptor.mimeType, byte_size: input.descriptor.byteSize, status: "uploaded", gemini_file_name: input.geminiFileName ?? null, gemini_file_uri: input.geminiFileUri ?? null });
  if (error) throw new Error(`Could not persist uploaded media metadata: ${error.message}`);
  await createAuditEvent(db, teacher, { assessmentId: input.assessmentId, action: "media_uploaded", detail: { mediaId: input.mediaId, role: input.descriptor.role } });
  return { mediaId: input.mediaId, status: "uploaded" as const };
}

export async function getOwnedMedia(db: Db, teacher: AuthenticatedTeacher, mediaId: string) {
  const { data, error } = await db.from("assessment_media").select("id, assessment_id, student_id, role, object_path, mime_type, original_name, byte_size, status, gemini_file_name, gemini_file_uri, failure_reason, owner_id").eq("id", mediaId).eq("owner_id", teacher.id).maybeSingle();
  if (error) throw new Error(`Could not load media: ${error.message}`);
  if (!data) throw new Error("Media was not found or does not belong to this teacher.");
  return data;
}

export async function updateMediaIngestion(db: Db, teacher: AuthenticatedTeacher, input: { mediaId: string; status: "processing" | "ready" | "failed"; geminiFileName?: string; geminiFileUri?: string; failureReason?: string }) {
  const media = await getOwnedMedia(db, teacher, input.mediaId);
  const { error } = await db.from("assessment_media").update({ status: input.status, gemini_file_name: input.geminiFileName ?? null, gemini_file_uri: input.geminiFileUri ?? null, failure_reason: input.failureReason ?? null }).eq("id", media.id).eq("owner_id", teacher.id);
  if (error) throw new Error(`Could not update media ingestion state: ${error.message}`);
  await createAuditEvent(db, teacher, { assessmentId: media.assessment_id, action: `media_ingestion_${input.status}`, detail: { mediaId: media.id, failureReason: input.failureReason ?? null } });
  return { ...media, ...input };
}

export async function createEvaluationJob(db: Db, teacher: AuthenticatedTeacher, input: { assessmentId: string; studentId: string; idempotencyKey: string }) {
  await ownedAssessment(db, teacher, input.assessmentId);
  const { data: student, error: studentError } = await db.from("assessment_students").select("id").eq("id", input.studentId).eq("assessment_id", input.assessmentId).eq("owner_id", teacher.id).maybeSingle();
  if (studentError || !student) throw new Error("Student was not found in this assessment or does not belong to this teacher.");
  const { data: existing, error: existingError } = await db.from("evaluation_jobs").select("id, status, attempt_count").eq("idempotency_key", input.idempotencyKey).eq("owner_id", teacher.id).maybeSingle();
  if (existingError) throw new Error(`Could not check evaluation job: ${existingError.message}`);
  if (existing) return { ...existing, reused: true };
  const { data: activeJob, error: activeError } = await db.from("evaluation_jobs").select("id, status, attempt_count").eq("assessment_id", input.assessmentId).eq("student_id", input.studentId).eq("owner_id", teacher.id).in("status", activeJobStatuses).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (activeError) throw new Error(`Could not check for active evaluation work: ${activeError.message}`);
  if (activeJob) return { ...activeJob, reused: true };
  const { data, error } = await db.from("evaluation_jobs").insert({ assessment_id: input.assessmentId, student_id: input.studentId, owner_id: teacher.id, idempotency_key: input.idempotencyKey, status: "queued" }).select("id, status, attempt_count").single();
  if (error) throw new Error(`Could not create evaluation job: ${error.message}`);
  await createAuditEvent(db, teacher, { assessmentId: input.assessmentId, jobId: data.id, action: "evaluation_queued", detail: { studentId: input.studentId } });
  return { ...data, reused: false };
}

export async function transitionEvaluationJob(db: Db, teacher: AuthenticatedTeacher, input: { jobId: string; targetStatus: EvaluationJobStatus; errorMessage?: string; incrementAttempt?: boolean }) {
  const job = await getOwnedJob(db, teacher, input.jobId);
  if (!allowedJobTransitions[job.status as EvaluationJobStatus]?.includes(input.targetStatus)) throw new Error(`Invalid evaluation job transition from ${job.status} to ${input.targetStatus}.`);
  const payload: Record<string, unknown> = { status: input.targetStatus, error_message: input.errorMessage ?? null };
  if (input.targetStatus === "evaluating") payload.started_at = new Date().toISOString();
  if (["review_required", "completed", "failed"].includes(input.targetStatus)) payload.completed_at = new Date().toISOString();
  if (input.incrementAttempt) payload.attempt_count = Number(job.attempt_count) + 1;
  const { error } = await db.from("evaluation_jobs").update(payload).eq("id", job.id).eq("owner_id", teacher.id);
  if (error) throw new Error(`Could not update evaluation job status: ${error.message}`);
  await createAuditEvent(db, teacher, { assessmentId: job.assessment_id, jobId: job.id, action: `evaluation_${input.targetStatus}`, detail: { from: job.status, attempt: input.incrementAttempt ? Number(job.attempt_count) + 1 : Number(job.attempt_count), errorMessage: input.errorMessage ?? null } });
  return { ...job, ...payload };
}

export async function retryEvaluationJob(db: Db, teacher: AuthenticatedTeacher, jobId: string) {
  const job = await getOwnedJob(db, teacher, jobId);
  if (!["failed", "review_required", "completed"].includes(job.status)) throw new Error("Only failed, completed, or teacher-review jobs can be re-run.");
  return transitionEvaluationJob(db, teacher, { jobId, targetStatus: "queued" });
}

export async function getEvaluationContext(db: Db, teacher: AuthenticatedTeacher, input: { assessmentId: string; studentId: string; questionMediaId: string; answerMediaId: string; jobId: string }) {
  const assessment = await ownedAssessment(db, teacher, input.assessmentId);
  const [rubricResponse, questionMedia, answerMedia, job] = await Promise.all([
    db.from("rubric_items").select("id, label, max_marks, required_evidence, accepted_alternatives, deductions").eq("assessment_id", input.assessmentId).eq("owner_id", teacher.id).order("position"),
    getOwnedMedia(db, teacher, input.questionMediaId), getOwnedMedia(db, teacher, input.answerMediaId), getOwnedJob(db, teacher, input.jobId),
  ]);
  if (rubricResponse.error) throw new Error(`Could not load rubric: ${rubricResponse.error.message}`);
  if (job.assessment_id !== input.assessmentId || job.student_id !== input.studentId) throw new Error("Evaluation job does not match this assessment and student.");
  if (questionMedia.assessment_id !== input.assessmentId || questionMedia.role !== "question_paper") throw new Error("Question media does not match this assessment.");
  if (answerMedia.assessment_id !== input.assessmentId || answerMedia.student_id !== input.studentId || answerMedia.role !== "answer_submission") throw new Error("Answer media does not match this student.");
  const rubric = (rubricResponse.data ?? []).map(item => ({ id: item.id, label: item.label, maxMarks: Number(item.max_marks), requiredEvidence: item.required_evidence ?? undefined, acceptedAlternatives: Array.isArray(item.accepted_alternatives) ? item.accepted_alternatives.map(String) : [], deductions: Array.isArray(item.deductions) ? item.deductions.map(String) : [] }));
  if (!rubric.length) throw new Error("Add at least one rubric item before requesting evaluation.");
  return { assessment, rubric, questionMedia, answerMedia, job };
}

export async function saveGeminiEvaluation(db: Db, teacher: AuthenticatedTeacher, input: { jobId: string; assessmentId: string; evaluation: GeminiEvaluation }) {
  const job = await getOwnedJob(db, teacher, input.jobId);
  if (job.assessment_id !== input.assessmentId || job.status !== "evaluating") throw new Error("Evaluation job is not ready to store a Gemini result.");
  const { error: clearError } = await db.from("criterion_scores").delete().eq("job_id", input.jobId).eq("owner_id", teacher.id);
  if (clearError) throw new Error(`Could not replace criterion scores: ${clearError.message}`);
  const { error: scoreError } = await db.from("criterion_scores").insert(input.evaluation.criterionScores.map(score => ({ job_id: input.jobId, rubric_item_id: score.criterionId, owner_id: teacher.id, awarded_marks: score.awardedMarks, max_marks: score.maxMarks, evidence: score.evidence, source_references: score.sourceReferences })));
  if (scoreError) throw new Error(`Could not persist criterion scores: ${scoreError.message}`);
  const targetStatus = input.evaluation.reviewRequired ? "review_required" : "completed";
  const { error: jobError } = await db.from("evaluation_jobs").update({ status: targetStatus, overall_score: input.evaluation.overallScore, confidence: input.evaluation.confidence, summary: input.evaluation.summary, feedback: input.evaluation.feedback, teacher_note: input.evaluation.teacherReviewNote, review_required: input.evaluation.reviewRequired, completed_at: new Date().toISOString(), error_message: null }).eq("id", input.jobId).eq("owner_id", teacher.id);
  if (jobError) throw new Error(`Could not persist Gemini evaluation: ${jobError.message}`);
  await createAuditEvent(db, teacher, { assessmentId: input.assessmentId, jobId: input.jobId, action: "gemini_evaluation_completed", detail: { confidence: input.evaluation.confidence, reviewRequired: input.evaluation.reviewRequired } });
  return input.evaluation;
}

export async function adjustCriterionScore(db: Db, teacher: AuthenticatedTeacher, input: { scoreId: string; teacherAwardedMarks: number; teacherNote: string }) {
  const { data: score, error: scoreError } = await db.from("criterion_scores").select("id, job_id, max_marks").eq("id", input.scoreId).eq("owner_id", teacher.id).maybeSingle();
  if (scoreError || !score) throw new Error("Criterion score was not found or does not belong to this teacher.");
  if (input.teacherAwardedMarks > Number(score.max_marks)) throw new Error("Teacher-adjusted marks cannot exceed the criterion maximum.");
  const job = await getOwnedJob(db, teacher, score.job_id);
  const { data, error } = await db.from("criterion_scores").update({ teacher_awarded_marks: input.teacherAwardedMarks, teacher_note: input.teacherNote }).eq("id", score.id).eq("owner_id", teacher.id).select().single();
  if (error) throw new Error(`Could not save teacher criterion adjustment: ${error.message}`);
  await createAuditEvent(db, teacher, { assessmentId: job.assessment_id, jobId: job.id, action: "teacher_adjusted_criterion", detail: { scoreId: score.id, teacherAwardedMarks: input.teacherAwardedMarks } });
  return data;
}

export async function approveEvaluation(db: Db, teacher: AuthenticatedTeacher, input: { jobId: string; finalScore: number; teacherNote?: string }) {
  const job = await getOwnedJob(db, teacher, input.jobId);
  if (!["review_required", "completed"].includes(job.status)) throw new Error("Only a completed draft evaluation can be approved.");
  const { data, error } = await db.from("teacher_decisions").upsert({ job_id: input.jobId, owner_id: teacher.id, final_score: input.finalScore, teacher_note: input.teacherNote ?? null, approved_at: new Date().toISOString() }, { onConflict: "job_id" }).select().single();
  if (error) throw new Error(`Could not approve evaluation: ${error.message}`);
  const { error: assessmentError } = await db.from("assessments").update({ status: "approved", updated_at: new Date().toISOString() }).eq("id", job.assessment_id).eq("owner_id", teacher.id);
  if (assessmentError) throw new Error(`Could not mark assessment approved: ${assessmentError.message}`);
  await createAuditEvent(db, teacher, { assessmentId: job.assessment_id, jobId: input.jobId, action: "teacher_approved_evaluation", detail: { finalScore: input.finalScore } });
  return data;
}
