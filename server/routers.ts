import { initTRPC, TRPCError } from "@trpc/server";
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import superjson from "superjson";
import { z } from "zod";
import {
  criterionInputSchema, normaliseScores, STRICTNESS, sumScores, type CriterionScore,
} from "@shared/grading";
import { clearSession, hashPassword, issueSession, readSessionUserId, verifyPassword } from "./auth";
import type { Store, UserRow } from "./db";
import type { GeminiClient, MediaPart } from "./gemini";
import { readUpload, removeExamUploads, removeUpload } from "./storage";

export type Services = { store: Store; gemini: GeminiClient; allowSignup: boolean };

export function createContextFactory(services: Services) {
  return async ({ req, res }: CreateExpressContextOptions) => {
    const userId = await readSessionUserId(req);
    const user = userId ? services.store.getUser(userId) : null;
    return { req, res, user, ...services };
  };
}
type Context = Awaited<ReturnType<ReturnType<typeof createContextFactory>>>;

const t = initTRPC.context<Context>().create({ transformer: superjson, isDev: process.argv.includes("--dev") });
const router = t.router;
const publicProcedure = t.procedure;
const authed = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED", message: "Please sign in." });
  return next({ ctx: { ...ctx, user: ctx.user } });
});

const publicUser = (u: UserRow) => ({ id: u.id, email: u.email, name: u.name });

function ownedExam(ctx: { store: Store; user: UserRow }, examId: string) {
  const exam = ctx.store.getExam(examId);
  if (!exam || exam.userId !== ctx.user.id) throw new TRPCError({ code: "NOT_FOUND", message: "Exam not found." });
  return exam;
}

function ownedStudent(ctx: { store: Store; user: UserRow }, studentId: string) {
  const student = ctx.store.getStudent(studentId);
  if (!student) throw new TRPCError({ code: "NOT_FOUND", message: "Student not found." });
  const exam = ownedExam(ctx, student.examId);
  return { student, exam };
}

async function loadMedia(store: Store, files: ReturnType<Store["listFiles"]>, label: string): Promise<MediaPart[]> {
  return Promise.all(files.map(async (f, i) => ({ label: `${label} ${i + 1}: ${f.originalName}`, mimeType: f.mimeType, bytes: await readUpload(f.storagePath) })));
}

function examBundle(store: Store, examId: string) {
  const exam = store.getExam(examId)!;
  const criteria = store.listCriteria(examId);
  const files = store.listFiles(examId).map(({ storagePath: _s, ...f }) => f);
  const evaluations = new Map(store.listEvaluations(examId).map(e => [e.studentId, e]));
  const students = store.listStudents(examId).map(s => ({
    ...s,
    files: files.filter(f => f.studentId === s.id),
    evaluation: evaluations.get(s.id) ?? null,
  }));
  return {
    exam,
    criteria,
    totalMarks: criteria.reduce((t, c) => t + c.maxMarks, 0),
    questionFiles: files.filter(f => f.kind === "question"),
    keyFiles: files.filter(f => f.kind === "key"),
    students,
    audit: store.listAudit(examId, 60),
  };
}

const examFields = z.object({
  title: z.string().trim().min(1).max(200),
  subject: z.string().trim().max(120).default(""),
  className: z.string().trim().max(120).default(""),
  strictness: z.enum(STRICTNESS).default("normal"),
});
const studentFields = z.object({ name: z.string().trim().min(1).max(160), rollNumber: z.string().trim().max(60).default("") });
const scoreInput = z.object({ criterionId: z.string(), awarded: z.number().min(0), feedback: z.string().max(2000).default(""), evidence: z.string().max(4000).default("") });

export const appRouter = router({
  system: router({
    status: publicProcedure.query(({ ctx }) => ({ aiConfigured: ctx.gemini.configured, model: ctx.gemini.model, allowSignup: ctx.allowSignup })),
  }),

  auth: router({
    me: publicProcedure.query(({ ctx }) => (ctx.user ? publicUser(ctx.user) : null)),
    register: publicProcedure
      .input(z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(254), password: z.string().min(8).max(200) }))
      .mutation(async ({ ctx, input }) => {
        if (!ctx.allowSignup) throw new TRPCError({ code: "FORBIDDEN", message: "Sign-ups are disabled on this server." });
        if (ctx.store.getUserByEmail(input.email)) throw new TRPCError({ code: "CONFLICT", message: "An account with this email already exists." });
        const user = ctx.store.createUser({ name: input.name, email: input.email, passwordHash: await hashPassword(input.password) });
        await issueSession(ctx.res, user.id);
        return publicUser(user);
      }),
    login: publicProcedure
      .input(z.object({ email: z.string().trim().email(), password: z.string().min(1) }))
      .mutation(async ({ ctx, input }) => {
        const user = ctx.store.getUserByEmail(input.email);
        if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
          throw new TRPCError({ code: "UNAUTHORIZED", message: "Incorrect email or password." });
        }
        await issueSession(ctx.res, user.id);
        return publicUser(user);
      }),
    logout: publicProcedure.mutation(({ ctx }) => {
      clearSession(ctx.res);
      return { ok: true };
    }),
    updateProfile: authed.input(z.object({ name: z.string().trim().min(1).max(120) })).mutation(({ ctx, input }) => publicUser(ctx.store.updateUser(ctx.user.id, input))),
    changePassword: authed
      .input(z.object({ current: z.string(), next: z.string().min(8).max(200) }))
      .mutation(async ({ ctx, input }) => {
        if (!(await verifyPassword(input.current, ctx.user.passwordHash))) throw new TRPCError({ code: "BAD_REQUEST", message: "Current password is incorrect." });
        ctx.store.updateUser(ctx.user.id, { passwordHash: await hashPassword(input.next) });
        return { ok: true };
      }),
  }),

  exams: router({
    list: authed.query(({ ctx }) => ctx.store.listExamSummaries(ctx.user.id)),
    create: authed.input(examFields).mutation(({ ctx, input }) => ctx.store.createExam(ctx.user.id, input)),
    get: authed.input(z.object({ examId: z.string() })).query(({ ctx, input }) => {
      ownedExam(ctx, input.examId);
      return examBundle(ctx.store, input.examId);
    }),
    update: authed
      .input(examFields.partial().extend({
        examId: z.string(),
        instructions: z.string().max(8000).optional(),
        answerKeyText: z.string().max(50000).optional(),
        passMark: z.number().min(0).max(100).optional(),
      }))
      .mutation(({ ctx, input }) => {
        ownedExam(ctx, input.examId);
        const { examId, ...patch } = input;
        return ctx.store.updateExam(examId, patch);
      }),
    duplicate: authed.input(z.object({ examId: z.string() })).mutation(({ ctx, input }) => {
      const src = ownedExam(ctx, input.examId);
      const copy = ctx.store.createExam(ctx.user.id, { title: `${src.title} (copy)`, subject: src.subject, className: src.className, strictness: src.strictness });
      ctx.store.updateExam(copy.id, { instructions: src.instructions, answerKeyText: src.answerKeyText, passMark: src.passMark });
      ctx.store.replaceCriteria(copy.id, ctx.store.listCriteria(src.id).map(c => ({ label: c.label, maxMarks: c.maxMarks, guidance: c.guidance })));
      return copy;
    }),
    delete: authed.input(z.object({ examId: z.string() })).mutation(async ({ ctx, input }) => {
      ownedExam(ctx, input.examId);
      ctx.store.deleteExam(input.examId);
      await removeExamUploads(input.examId);
      return { ok: true };
    }),
  }),

  rubric: router({
    save: authed
      .input(z.object({ examId: z.string(), criteria: z.array(criterionInputSchema.extend({ id: z.string().optional() })).max(200) }))
      .mutation(({ ctx, input }) => {
        ownedExam(ctx, input.examId);
        const out = ctx.store.replaceCriteria(input.examId, input.criteria);
        ctx.store.audit(input.examId, "rubric.saved", `${out.length} criteria, ${out.reduce((t, c) => t + c.maxMarks, 0)} marks`);
        return out;
      }),
    suggest: authed.input(z.object({ examId: z.string() })).mutation(async ({ ctx, input }) => {
      const exam = ownedExam(ctx, input.examId);
      const files = ctx.store.listFiles(exam.id);
      try {
        return await ctx.gemini.suggestRubric({
          title: exam.title, subject: exam.subject, instructions: exam.instructions, answerKeyText: exam.answerKeyText,
          questionFiles: await loadMedia(ctx.store, files.filter(f => f.kind === "question"), "Question paper page"),
          keyFiles: await loadMedia(ctx.store, files.filter(f => f.kind === "key"), "Answer key page"),
        });
      } catch (e) {
        throw new TRPCError({ code: "BAD_REQUEST", message: (e as Error).message });
      }
    }),
  }),

  students: router({
    add: authed
      .input(z.object({ examId: z.string(), students: z.array(studentFields).min(1).max(500) }))
      .mutation(({ ctx, input }) => {
        ownedExam(ctx, input.examId);
        const out = ctx.store.addStudents(input.examId, input.students);
        ctx.store.audit(input.examId, "students.added", `${out.length} student(s)`);
        return out;
      }),
    update: authed.input(studentFields.extend({ studentId: z.string() })).mutation(({ ctx, input }) => {
      ownedStudent(ctx, input.studentId);
      return ctx.store.updateStudent(input.studentId, input);
    }),
    remove: authed.input(z.object({ studentId: z.string() })).mutation(async ({ ctx, input }) => {
      const { student, exam } = ownedStudent(ctx, input.studentId);
      const files = ctx.store.listFiles(exam.id).filter(f => f.studentId === student.id);
      ctx.store.deleteStudent(student.id);
      await Promise.all(files.map(f => removeUpload(f.storagePath)));
      ctx.store.audit(exam.id, "student.removed", student.name);
      return { ok: true };
    }),
  }),

  files: router({
    remove: authed.input(z.object({ fileId: z.string() })).mutation(async ({ ctx, input }) => {
      const file = ctx.store.getFile(input.fileId);
      if (!file) throw new TRPCError({ code: "NOT_FOUND", message: "File not found." });
      ownedExam(ctx, file.examId);
      ctx.store.deleteFile(file.id);
      await removeUpload(file.storagePath);
      return { ok: true };
    }),
  }),

  grading: router({
    gradeWithAi: authed.input(z.object({ studentId: z.string() })).mutation(async ({ ctx, input }) => {
      const { student, exam } = ownedStudent(ctx, input.studentId);
      const current = ctx.store.getEvaluation(student.id);
      if (current?.status === "grading") throw new TRPCError({ code: "CONFLICT", message: "This student is already being graded." });
      if (current?.status === "approved") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This result is approved. Reopen it before re-grading." });
      const criteria = ctx.store.listCriteria(exam.id);
      const files = ctx.store.listFiles(exam.id);
      ctx.store.setEvaluationStatus(student.id, "grading");
      try {
        const result = await ctx.gemini.grade({
          exam, criteria, student,
          questionFiles: await loadMedia(ctx.store, files.filter(f => f.kind === "question"), "Question paper page"),
          keyFiles: await loadMedia(ctx.store, files.filter(f => f.kind === "key"), "Answer key page"),
          answerFiles: await loadMedia(ctx.store, files.filter(f => f.kind === "answer" && f.studentId === student.id), "Answer sheet page"),
        });
        const scores = normaliseScores(criteria, result.criteria);
        const flags = [...result.flags];
        if (result.criteria.length !== criteria.length) flags.push("AI did not return a score for every criterion; check zeros.");
        const saved = ctx.store.saveEvaluation(student.id, {
          status: "graded", scores, total: sumScores(scores), maxTotal: criteria.reduce((t, c) => t + c.maxMarks, 0),
          overallFeedback: result.overallFeedback, confidence: result.confidence, flags, source: "ai", model: ctx.gemini.model,
        });
        ctx.store.audit(exam.id, "ai.graded", `${student.name}: ${saved.total}/${saved.maxTotal}`);
        return saved;
      } catch (e) {
        const message = (e as Error).message || "Grading failed.";
        ctx.store.setEvaluationStatus(student.id, "failed", message);
        ctx.store.audit(exam.id, "ai.failed", `${student.name}: ${message}`);
        throw new TRPCError({ code: "BAD_REQUEST", message });
      }
    }),
    save: authed
      .input(z.object({
        studentId: z.string(),
        scores: z.array(scoreInput),
        overallFeedback: z.string().max(5000),
        teacherComment: z.string().max(5000),
        approve: z.boolean(),
      }))
      .mutation(({ ctx, input }) => {
        const { student, exam } = ownedStudent(ctx, input.studentId);
        const criteria = ctx.store.listCriteria(exam.id);
        const prev = ctx.store.getEvaluation(student.id);
        const scores: CriterionScore[] = normaliseScores(criteria, input.scores);
        const saved = ctx.store.saveEvaluation(student.id, {
          status: input.approve ? "approved" : "graded", scores, total: sumScores(scores),
          maxTotal: criteria.reduce((t, c) => t + c.maxMarks, 0), overallFeedback: input.overallFeedback, teacherComment: input.teacherComment,
          confidence: prev?.confidence ?? null, flags: prev?.flags ?? [], source: prev?.source === "ai" ? "ai" : "manual", model: prev?.model ?? null,
        });
        const changed = prev?.total !== saved.total ? ` (was ${prev?.total ?? "—"})` : "";
        ctx.store.audit(exam.id, input.approve ? "result.approved" : "result.edited", `${student.name}: ${saved.total}/${saved.maxTotal}${changed}`);
        return saved;
      }),
    reopen: authed.input(z.object({ studentId: z.string() })).mutation(({ ctx, input }) => {
      const { student, exam } = ownedStudent(ctx, input.studentId);
      ctx.store.setEvaluationStatus(student.id, "graded");
      ctx.store.audit(exam.id, "result.reopened", student.name);
      return ctx.store.getEvaluation(student.id);
    }),
    approveAll: authed.input(z.object({ examId: z.string() })).mutation(({ ctx, input }) => {
      ownedExam(ctx, input.examId);
      const graded = ctx.store.listEvaluations(input.examId).filter(e => e.status === "graded");
      for (const e of graded) {
        ctx.store.saveEvaluation(e.studentId, { ...e, status: "approved", source: e.source ?? "manual" });
      }
      ctx.store.audit(input.examId, "results.bulk_approved", `${graded.length} result(s)`);
      return { approved: graded.length };
    }),
  }),
});

export type AppRouter = typeof appRouter;
