import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  examFiles,
  examStudents,
  examWorkflows,
  evaluationFeedback,
  evaluationRuns,
  InsertUser,
  users,
} from "../drizzle/schema";
import type { EvaluationResult, Strictness } from "./evaluation";
import { ENV } from "./_core/env";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;
  const values: InsertUser = { ...user, lastSignedIn: user.lastSignedIn ?? new Date() };
  await db.insert(users).values(values).onDuplicateKeyUpdate({
    set: {
      name: user.name ?? null,
      email: user.email ?? null,
      loginMethod: user.loginMethod ?? null,
      lastSignedIn: values.lastSignedIn,
      role: user.role ?? (user.openId === ENV.ownerOpenId ? "admin" : "user"),
    },
  });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}

export async function getWorkflowBundle(workflowId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable.");
  const workflow = await db.select().from(examWorkflows).where(eq(examWorkflows.id, workflowId)).limit(1);
  if (!workflow[0]) return null;
  const [students, files, feedback] = await Promise.all([
    db.select().from(examStudents).where(eq(examStudents.workflowId, workflowId)),
    db.select().from(examFiles).where(eq(examFiles.workflowId, workflowId)),
    db.select().from(evaluationFeedback).where(eq(evaluationFeedback.workflowId, workflowId)),
  ]);
  return { workflow: workflow[0], students, files, feedback };
}

export async function assertWorkflowAccess(workflowId: string, accessKey: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable.");
  const workspace = await db.select().from(examWorkflows).where(and(
    eq(examWorkflows.id, workflowId),
    eq(examWorkflows.accessKey, accessKey)
  )).limit(1);
  return workspace[0] ?? null;
}

export async function createWorkflow(input: { id: string; accessKey: string; teacherName: string; teacherEmail: string }) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable.");
  const existing = await db.select().from(examWorkflows).where(eq(examWorkflows.id, input.id)).limit(1);
  if (existing[0]) {
    if (existing[0].accessKey !== input.accessKey) return null;
    await db.update(examWorkflows).set({ teacherName: input.teacherName, teacherEmail: input.teacherEmail }).where(eq(examWorkflows.id, input.id));
  } else {
    await db.insert(examWorkflows).values(input);
  }
  return getWorkflowBundle(input.id);
}

export async function updateWorkflowConfig(input: {
  workflowId: string;
  subject: string;
  strictness: Strictness;
  markingCriteria?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable.");
  await db
    .update(examWorkflows)
    .set({
      subject: input.subject,
      strictness: input.strictness,
      markingCriteria: input.markingCriteria?.trim() || null,
      status: "draft",
    })
    .where(eq(examWorkflows.id, input.workflowId));
  return getWorkflowBundle(input.workflowId);
}

export async function addStudent(input: { id: string; workflowId: string; name: string; rollNumber: string }) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable.");
  await db.insert(examStudents).values(input);
  return getWorkflowBundle(input.workflowId);
}

export async function removeStudent(workflowId: string, studentId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable.");
  await db.delete(examFiles).where(and(eq(examFiles.workflowId, workflowId), eq(examFiles.studentId, studentId)));
  await db.delete(examStudents).where(and(eq(examStudents.workflowId, workflowId), eq(examStudents.id, studentId)));
  return getWorkflowBundle(workflowId);
}

export async function createFileRecord(input: {
  id: string;
  workflowId: string;
  studentId?: string;
  kind: "question_paper" | "answer_sheet";
  storageKey: string;
  storageUrl: string;
  originalName: string;
  mimeType: string;
  byteSize: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable.");
  await db.insert(examFiles).values({ ...input, studentId: input.studentId ?? null });
  if (input.kind === "question_paper") {
    await db.update(examWorkflows).set({
      questionPaperFileId: input.id,
      questionPaperName: input.originalName,
      status: "draft",
    }).where(eq(examWorkflows.id, input.workflowId));
  }
  if (input.kind === "answer_sheet" && input.studentId) {
    await db.update(examStudents).set({ status: "ready" }).where(and(
      eq(examStudents.workflowId, input.workflowId),
      eq(examStudents.id, input.studentId)
    ));
  }
  return getWorkflowBundle(input.workflowId);
}

export async function saveEvaluationResults(input: {
  workflowId: string;
  results: Array<{ studentId: string; result: EvaluationResult }>;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable.");
  const evaluatedAt = new Date();
  let usedLlm = false;
  let usedFallback = false;
  await db.delete(evaluationFeedback).where(eq(evaluationFeedback.workflowId, input.workflowId));
  for (const item of input.results) {
    usedLlm ||= item.result.mode === "llm";
    usedFallback ||= item.result.mode === "fallback";
    await db.update(examStudents).set({
      status: "completed",
      score: item.result.score,
      feedbackJson: null,
      evaluationMode: item.result.mode,
      evaluatedAt,
    }).where(and(eq(examStudents.workflowId, input.workflowId), eq(examStudents.id, item.studentId)));
    await db.insert(evaluationFeedback).values([
      ...item.result.feedback.map((content, position) => ({
        id: crypto.randomUUID(),
        workflowId: input.workflowId,
        studentId: item.studentId,
        kind: "observation" as const,
        position,
        content,
      })),
      {
        id: crypto.randomUUID(),
        workflowId: input.workflowId,
        studentId: item.studentId,
        kind: "teacher_note" as const,
        position: item.result.feedback.length,
        content: item.result.teacherReviewNote,
      },
    ]);
  }
  await db.update(examWorkflows).set({ status: "completed", evaluatedAt }).where(eq(examWorkflows.id, input.workflowId));
  await db.insert(evaluationRuns).values({
    id: crypto.randomUUID(),
    workflowId: input.workflowId,
    usedLlm,
    outcome: usedFallback ? "fallback" : "completed",
  });
  return getWorkflowBundle(input.workflowId);
}

export async function clearWorkflow(workflowId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable.");
  await db.delete(examFiles).where(eq(examFiles.workflowId, workflowId));
  await db.delete(evaluationFeedback).where(eq(evaluationFeedback.workflowId, workflowId));
  await db.delete(examStudents).where(eq(examStudents.workflowId, workflowId));
  await db.delete(evaluationRuns).where(eq(evaluationRuns.workflowId, workflowId));
  await db.update(examWorkflows).set({
    subject: "",
    markingCriteria: null,
    strictness: "normal",
    status: "draft",
    questionPaperFileId: null,
    questionPaperName: null,
    evaluatedAt: null,
  }).where(eq(examWorkflows.id, workflowId));
  return getWorkflowBundle(workflowId);
}
