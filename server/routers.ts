import { TRPCError } from "@trpc/server";
import { nanoid } from "nanoid";
import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import {
  addStudent,
  clearWorkflow,
  createFileRecord,
  createWorkflow,
  getWorkflowBundle,
  assertWorkflowAccess,
  removeStudent,
  saveEvaluationResults,
  updateWorkflowConfig,
} from "./db";
import { evaluateStudent, isQueueReady, strictnessSchema } from "./evaluation";
import { storagePut } from "./storage";
import { productionAssessmentRouter } from "./production/router";

const workflowIdSchema = z.string().min(12).max(64);
const workspaceKeySchema = z.string().min(16).max(64);
const workspaceAccessSchema = z.object({ workflowId: workflowIdSchema, workspaceKey: workspaceKeySchema });
const supportedMimeTypes = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "video/mp4", "video/webm", "video/quicktime"]);
const maximumUploadBytes = 100 * 1024 * 1024;

function dataUrlToBuffer(dataUrl: string, expectedMimeType: string) {
  const match = /^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new TRPCError({ code: "BAD_REQUEST", message: "The selected file could not be read." });
  if (match[1] !== expectedMimeType) throw new TRPCError({ code: "BAD_REQUEST", message: "The file type did not match its upload metadata." });
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length === 0 || buffer.length > maximumUploadBytes) {
    throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: "Files must be between 1 byte and 100 MB." });
  }
  return buffer;
}

async function requireWorkspace(workflowId: string, workspaceKey: string) {
  const workspace = await assertWorkflowAccess(workflowId, workspaceKey);
  if (!workspace) {
    throw new TRPCError({ code: "FORBIDDEN", message: "This simulated teacher session cannot access the requested workspace." });
  }
  return workspace;
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      ctx.res.clearCookie(COOKIE_NAME, { ...getSessionCookieOptions(ctx.req), maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  assessment: productionAssessmentRouter,
  workflow: router({
    bootstrap: publicProcedure
      .input(z.object({ workflowId: workflowIdSchema, workspaceKey: workspaceKeySchema, teacherName: z.string().min(1).max(160), teacherEmail: z.string().email().max(320) }))
      .mutation(async ({ input }) => {
        const bundle = await createWorkflow({ id: input.workflowId, accessKey: input.workspaceKey, teacherName: input.teacherName, teacherEmail: input.teacherEmail });
        if (!bundle) throw new TRPCError({ code: "FORBIDDEN", message: "This simulated teacher session cannot access the requested workspace." });
        return bundle;
      }),
    get: publicProcedure.input(workspaceAccessSchema).query(({ input }) => requireWorkspace(input.workflowId, input.workspaceKey).then(() => getWorkflowBundle(input.workflowId))),
    updateConfig: publicProcedure
      .input(workspaceAccessSchema.extend({ subject: z.string().trim().min(2).max(240), strictness: strictnessSchema, markingCriteria: z.string().max(10_000).optional() }))
      .mutation(async ({ input }) => {
        await requireWorkspace(input.workflowId, input.workspaceKey);
        return updateWorkflowConfig(input);
      }),
    addStudent: publicProcedure
      .input(workspaceAccessSchema.extend({ name: z.string().trim().min(2).max(180), rollNumber: z.string().trim().min(1).max(96) }))
      .mutation(async ({ input }) => {
        await requireWorkspace(input.workflowId, input.workspaceKey);
        return addStudent({ id: nanoid(), workflowId: input.workflowId, name: input.name, rollNumber: input.rollNumber });
      }),
    removeStudent: publicProcedure
      .input(workspaceAccessSchema.extend({ studentId: z.string().min(4).max(64) }))
      .mutation(async ({ input }) => {
        await requireWorkspace(input.workflowId, input.workspaceKey);
        return removeStudent(input.workflowId, input.studentId);
      }),
    uploadFile: publicProcedure
      .input(workspaceAccessSchema.extend({
        studentId: z.string().min(4).max(64).optional(),
        kind: z.enum(["question_paper", "answer_sheet"]),
        originalName: z.string().min(1).max(255),
        mimeType: z.string().max(120),
        dataUrl: z.string().min(32).max(7_100_000),
      }))
      .mutation(async ({ input }) => {
        await requireWorkspace(input.workflowId, input.workspaceKey);
        if (!supportedMimeTypes.has(input.mimeType)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Use an approved PDF, image, or video file." });
        }
        if (input.kind === "answer_sheet" && !input.studentId) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "An answer sheet must be attached to a student." });
        }
        const fileBytes = dataUrlToBuffer(input.dataUrl, input.mimeType);
        const safeName = input.originalName.replace(/[^A-Za-z0-9._-]/g, "-");
        const storage = await storagePut(
          `exam-corrector/${input.workflowId}/${input.studentId ?? "question"}/${safeName}`,
          fileBytes,
          input.mimeType
        );
        return createFileRecord({
          id: nanoid(),
          workflowId: input.workflowId,
          studentId: input.studentId,
          kind: input.kind,
          storageKey: storage.key,
          storageUrl: storage.url,
          originalName: input.originalName,
          mimeType: input.mimeType,
          byteSize: fileBytes.length,
        });
      }),
    evaluate: publicProcedure
      .input(workspaceAccessSchema)
      .mutation(async ({ input }) => {
        const bundle = await requireWorkspace(input.workflowId, input.workspaceKey).then(() => getWorkflowBundle(input.workflowId));
        if (!bundle) throw new TRPCError({ code: "NOT_FOUND", message: "This evaluation workspace no longer exists." });
        if (!bundle.workflow.subject || !bundle.workflow.questionPaperFileId) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Add a subject and question paper before evaluation." });
        }
        const queue = bundle.students.map(student => ({
          id: student.id,
          name: student.name,
          rollNumber: student.rollNumber,
          status: student.status,
        }));
        if (!isQueueReady(queue)) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Every student needs one ready answer sheet before evaluation can start." });
        }
        const results = [];
        for (const student of bundle.students) {
          const result = await evaluateStudent({
            student: { id: student.id, name: student.name, rollNumber: student.rollNumber },
            strictness: bundle.workflow.strictness,
            answerContent: student.extractedAnswerContent,
            markingCriteria: bundle.workflow.markingCriteria,
          });
          results.push({ studentId: student.id, result });
        }
        return saveEvaluationResults({ workflowId: input.workflowId, results });
      }),
    reset: publicProcedure
      .input(workspaceAccessSchema)
      .mutation(async ({ input }) => {
        await requireWorkspace(input.workflowId, input.workspaceKey);
        return clearWorkflow(input.workflowId);
      }),
  }),
});

export type AppRouter = typeof appRouter;
