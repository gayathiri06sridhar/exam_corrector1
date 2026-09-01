import {
  bigint,
  boolean,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/mysql-core";

/** Core user table backing the platform OAuth flow. Production Supabase identities are stored independently in Supabase Auth. */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const examWorkflows = mysqlTable("examWorkflows", {
  id: varchar("id", { length: 64 }).primaryKey(),
  accessKey: varchar("accessKey", { length: 64 }).notNull().unique(),
  teacherName: varchar("teacherName", { length: 160 }).notNull(),
  teacherEmail: varchar("teacherEmail", { length: 320 }).notNull(),
  subject: varchar("subject", { length: 240 }).default("").notNull(),
  markingCriteria: text("markingCriteria"),
  strictness: mysqlEnum("strictness", ["strict", "normal", "partial_credit"])
    .default("normal")
    .notNull(),
  status: mysqlEnum("status", ["draft", "ready", "evaluating", "completed"])
    .default("draft")
    .notNull(),
  questionPaperFileId: varchar("questionPaperFileId", { length: 64 }),
  questionPaperName: varchar("questionPaperName", { length: 255 }),
  evaluatedAt: timestamp("evaluatedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const examStudents = mysqlTable("examStudents", {
  id: varchar("id", { length: 64 }).primaryKey(),
  workflowId: varchar("workflowId", { length: 64 }).notNull(),
  name: varchar("name", { length: 180 }).notNull(),
  rollNumber: varchar("rollNumber", { length: 96 }).notNull(),
  status: mysqlEnum("status", ["draft", "ready", "evaluating", "completed"])
    .default("draft")
    .notNull(),
  extractedAnswerContent: text("extractedAnswerContent"),
  score: int("score"),
  feedbackJson: text("feedbackJson"),
  evaluationMode: mysqlEnum("evaluationMode", ["deterministic", "llm", "fallback"]),
  evaluatedAt: timestamp("evaluatedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const examFiles = mysqlTable("examFiles", {
  id: varchar("id", { length: 64 }).primaryKey(),
  workflowId: varchar("workflowId", { length: 64 }).notNull(),
  studentId: varchar("studentId", { length: 64 }),
  kind: mysqlEnum("kind", ["question_paper", "answer_sheet"]).notNull(),
  storageKey: varchar("storageKey", { length: 512 }).notNull(),
  storageUrl: varchar("storageUrl", { length: 768 }).notNull(),
  originalName: varchar("originalName", { length: 255 }).notNull(),
  mimeType: varchar("mimeType", { length: 120 }).notNull(),
  byteSize: bigint("byteSize", { mode: "number" }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const evaluationRuns = mysqlTable("evaluationRuns", {
  id: varchar("id", { length: 64 }).primaryKey(),
  workflowId: varchar("workflowId", { length: 64 }).notNull(),
  usedLlm: boolean("usedLlm").default(false).notNull(),
  outcome: mysqlEnum("outcome", ["completed", "fallback"]).notNull(),
  completedAt: timestamp("completedAt").defaultNow().notNull(),
});

export const evaluationFeedback = mysqlTable("evaluationFeedback", {
  id: varchar("id", { length: 64 }).primaryKey(),
  workflowId: varchar("workflowId", { length: 64 }).notNull(),
  studentId: varchar("studentId", { length: 64 }).notNull(),
  kind: mysqlEnum("kind", ["observation", "teacher_note"]).notNull(),
  position: int("position").notNull(),
  content: varchar("content", { length: 360 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type ExamWorkflow = typeof examWorkflows.$inferSelect;
export type ExamStudent = typeof examStudents.$inferSelect;
export type ExamFile = typeof examFiles.$inferSelect;
