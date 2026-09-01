import { TRPCError } from "@trpc/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { publicProcedure, router } from "../_core/trpc";
import { correctionModeSchema, rubricItemSchema } from "./correction";
import { integrationReadiness } from "./config";
import { mediaDescriptorSchema } from "./media";
import { addAssessmentStudent, adjustCriterionScore, approveEvaluation, createAssessment, createEvaluationJob, confirmMediaUpload, getAssessmentDetail, getOwnedMedia, listAssessments, retryEvaluationJob, saveRubric, transitionEvaluationJob } from "./repository";
import { createPrivateReadUrl, createPrivateUploadIntent, getAuthenticatedTeacher, getSupabaseServerClient } from "./supabase";
import { requestGeminiEvaluation, uploadGeminiFile, waitForGeminiFileReady } from "./gemini";
import { getEvaluationContext, saveGeminiEvaluation, updateMediaIngestion } from "./repository";

const assessmentIdSchema = z.string().uuid();

const teacherProcedure = publicProcedure.use(async ({ ctx, next }) => {
  try {
    const authorization = ctx.req.headers.authorization;
    const teacher = await getAuthenticatedTeacher(Array.isArray(authorization) ? authorization[0] : authorization);
    return next({ ctx: { ...ctx, supabaseTeacher: teacher } });
  } catch (error) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: error instanceof Error ? error.message : "Supabase authentication is required." });
  }
});

export const productionAssessmentRouter = router({
  integrationStatus: publicProcedure.query(() => integrationReadiness()),
  list: teacherProcedure.query(async ({ ctx }) => listAssessments(getSupabaseServerClient(), ctx.supabaseTeacher)),
  detail: teacherProcedure.input(z.object({ assessmentId: assessmentIdSchema })).query(async ({ ctx, input }) => getAssessmentDetail(getSupabaseServerClient(), ctx.supabaseTeacher, input.assessmentId)),
  create: teacherProcedure.input(z.object({ subject: z.string().trim().min(2).max(240), correctionMode: correctionModeSchema })).mutation(async ({ ctx, input }) => createAssessment(getSupabaseServerClient(), ctx.supabaseTeacher, input.subject, input.correctionMode)),
  addStudent: teacherProcedure.input(z.object({ assessmentId: assessmentIdSchema, name: z.string().trim().min(2).max(180), rollNumber: z.string().trim().min(1).max(96) })).mutation(async ({ ctx, input }) => addAssessmentStudent(getSupabaseServerClient(), ctx.supabaseTeacher, input)),
  saveRubric: teacherProcedure.input(z.object({ assessmentId: assessmentIdSchema, items: z.array(rubricItemSchema).min(1).max(60) })).mutation(async ({ ctx, input }) => saveRubric(getSupabaseServerClient(), ctx.supabaseTeacher, input.assessmentId, input.items)),
  createUploadIntent: teacherProcedure.input(z.object({ assessmentId: assessmentIdSchema, media: mediaDescriptorSchema })).mutation(async ({ ctx, input }) => createPrivateUploadIntent({ teacher: ctx.supabaseTeacher, assessmentId: input.assessmentId, media: input.media })),
  confirmMedia: teacherProcedure.input(z.object({ assessmentId: assessmentIdSchema, mediaId: z.string().uuid(), objectPath: z.string().min(1).max(1024), descriptor: mediaDescriptorSchema, geminiFileName: z.string().optional(), geminiFileUri: z.string().url().optional() })).mutation(async ({ ctx, input }) => confirmMediaUpload(getSupabaseServerClient(), ctx.supabaseTeacher, { assessmentId: input.assessmentId, mediaId: input.mediaId, objectPath: input.objectPath, descriptor: input.descriptor, geminiFileName: input.geminiFileName, geminiFileUri: input.geminiFileUri })),
  previewMedia: teacherProcedure.input(z.object({ mediaId: z.string().uuid() })).query(async ({ ctx, input }) => {
    const media = await getOwnedMedia(getSupabaseServerClient(), ctx.supabaseTeacher, input.mediaId);
    return { url: await createPrivateReadUrl(media.object_path), mimeType: media.mime_type, originalName: media.original_name };
  }),
  createEvaluationJob: teacherProcedure.input(z.object({ assessmentId: assessmentIdSchema, studentId: z.string().uuid(), idempotencyKey: z.string().uuid().default(() => randomUUID()) })).mutation(async ({ ctx, input }) => createEvaluationJob(getSupabaseServerClient(), ctx.supabaseTeacher, input)),
  ingestMediaForEvaluation: teacherProcedure.input(z.object({ mediaId: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const db = getSupabaseServerClient();
    const media = await getOwnedMedia(db, ctx.supabaseTeacher, input.mediaId);
    await updateMediaIngestion(db, ctx.supabaseTeacher, { mediaId: media.id, status: "processing" });
    try {
      const signedUrl = await createPrivateReadUrl(media.object_path, 600);
      const download = await fetch(signedUrl);
      if (!download.ok) throw new Error(`Private media download failed with HTTP ${download.status}.`);
      const file = await uploadGeminiFile({ bytes: new Uint8Array(await download.arrayBuffer()), mimeType: media.mime_type, displayName: media.original_name });
      const ready = await waitForGeminiFileReady(file.name);
      return updateMediaIngestion(db, ctx.supabaseTeacher, { mediaId: media.id, status: "ready", geminiFileName: ready.name, geminiFileUri: ready.uri });
    } catch (error) {
      await updateMediaIngestion(db, ctx.supabaseTeacher, { mediaId: media.id, status: "failed", failureReason: error instanceof Error ? error.message : "Media ingestion failed." });
      throw new TRPCError({ code: "BAD_GATEWAY", message: error instanceof Error ? error.message : "Gemini media ingestion failed." });
    }
  }),
  runGeminiEvaluation: teacherProcedure.input(z.object({ assessmentId: assessmentIdSchema, studentId: z.string().uuid(), jobId: z.string().uuid(), questionMediaId: z.string().uuid(), answerMediaId: z.string().uuid(), correctionMode: correctionModeSchema })).mutation(async ({ ctx, input }) => {
    const db = getSupabaseServerClient();
    try {
      const context = await getEvaluationContext(db, ctx.supabaseTeacher, input);
      if (context.questionMedia.status !== "ready" || context.answerMedia.status !== "ready" || !context.questionMedia.gemini_file_uri || !context.answerMedia.gemini_file_uri) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Both the question source and answer media must finish Gemini ingestion before evaluation." });
      }
      await transitionEvaluationJob(db, ctx.supabaseTeacher, { jobId: input.jobId, targetStatus: "evaluating", incrementAttempt: true });
      const evaluation = await requestGeminiEvaluation({ correctionMode: input.correctionMode, rubric: context.rubric, questionFileUri: context.questionMedia.gemini_file_uri, answerFileUri: context.answerMedia.gemini_file_uri, questionMimeType: context.questionMedia.mime_type, answerMimeType: context.answerMedia.mime_type });
      return saveGeminiEvaluation(db, ctx.supabaseTeacher, { jobId: input.jobId, assessmentId: input.assessmentId, evaluation });
    } catch (error) {
      if (!(error instanceof TRPCError && error.code === "PRECONDITION_FAILED")) {
        try { await transitionEvaluationJob(db, ctx.supabaseTeacher, { jobId: input.jobId, targetStatus: "failed", errorMessage: error instanceof Error ? error.message.slice(0, 2000) : "Gemini evaluation failed." }); }
        catch { /* Preserve the original error when a failure transition cannot be persisted. */ }
      }
      throw error;
    }
  }),
  retryEvaluation: teacherProcedure.input(z.object({ jobId: z.string().uuid() })).mutation(async ({ ctx, input }) => retryEvaluationJob(getSupabaseServerClient(), ctx.supabaseTeacher, input.jobId)),
  adjustCriterion: teacherProcedure.input(z.object({ scoreId: z.string().uuid(), teacherAwardedMarks: z.number().min(0), teacherNote: z.string().trim().min(1).max(2000) })).mutation(async ({ ctx, input }) => adjustCriterionScore(getSupabaseServerClient(), ctx.supabaseTeacher, input)),
  approveEvaluation: teacherProcedure.input(z.object({ jobId: z.string().uuid(), finalScore: z.number().min(0).max(100), teacherNote: z.string().trim().max(2000).optional() })).mutation(async ({ ctx, input }) => approveEvaluation(getSupabaseServerClient(), ctx.supabaseTeacher, input)),
});
