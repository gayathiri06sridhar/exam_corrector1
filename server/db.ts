import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import type { CriterionInput, CriterionScore, EvaluationStatus, FileKind, Strictness } from "@shared/grading";

export type UserRow = { id: string; email: string; name: string; passwordHash: string; createdAt: string };
export type ExamRow = {
  id: string; userId: string; title: string; subject: string; className: string; strictness: Strictness;
  instructions: string; answerKeyText: string; passMark: number; createdAt: string; updatedAt: string;
};
export type CriterionRow = { id: string; examId: string; position: number; label: string; maxMarks: number; guidance: string };
export type StudentRow = { id: string; examId: string; name: string; rollNumber: string; createdAt: string };
export type FileRow = { id: string; examId: string; studentId: string | null; kind: FileKind; originalName: string; mimeType: string; byteSize: number; storagePath: string; createdAt: string };
export type EvaluationRow = {
  studentId: string; examId: string; status: EvaluationStatus; scores: CriterionScore[]; total: number; maxTotal: number;
  overallFeedback: string; teacherComment: string; confidence: number | null; flags: string[]; source: "ai" | "manual" | null;
  model: string | null; error: string | null; gradedAt: string | null; approvedAt: string | null; updatedAt: string;
};
export type AuditRow = { id: string; examId: string; action: string; detail: string; createdAt: string };

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS exams (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', class_name TEXT NOT NULL DEFAULT '',
  strictness TEXT NOT NULL DEFAULT 'normal', instructions TEXT NOT NULL DEFAULT '', answer_key_text TEXT NOT NULL DEFAULT '',
  pass_mark REAL NOT NULL DEFAULT 40,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS criteria (
  id TEXT PRIMARY KEY, exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, label TEXT NOT NULL, max_marks REAL NOT NULL, guidance TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY, exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  name TEXT NOT NULL, roll_number TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id TEXT REFERENCES students(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  original_name TEXT NOT NULL, mime_type TEXT NOT NULL, byte_size INTEGER NOT NULL, storage_path TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS evaluations (
  student_id TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending', scores_json TEXT NOT NULL DEFAULT '[]',
  total REAL NOT NULL DEFAULT 0, max_total REAL NOT NULL DEFAULT 0,
  overall_feedback TEXT NOT NULL DEFAULT '', teacher_comment TEXT NOT NULL DEFAULT '',
  confidence REAL, flags_json TEXT NOT NULL DEFAULT '[]', source TEXT, model TEXT, error TEXT,
  graded_at TEXT, approved_at TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY, exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_exams_user ON exams(user_id);
CREATE INDEX IF NOT EXISTS idx_students_exam ON students(exam_id);
CREATE INDEX IF NOT EXISTS idx_files_exam ON files(exam_id);
CREATE INDEX IF NOT EXISTS idx_audit_exam ON audit(exam_id, created_at);
`;

type Raw = Record<string, any>;

const mapUser = (r: Raw): UserRow => ({ id: r.id, email: r.email, name: r.name, passwordHash: r.password_hash, createdAt: r.created_at });
const mapExam = (r: Raw): ExamRow => ({
  id: r.id, userId: r.user_id, title: r.title, subject: r.subject, className: r.class_name, strictness: r.strictness,
  instructions: r.instructions, answerKeyText: r.answer_key_text, passMark: r.pass_mark, createdAt: r.created_at, updatedAt: r.updated_at,
});
const mapCriterion = (r: Raw): CriterionRow => ({ id: r.id, examId: r.exam_id, position: r.position, label: r.label, maxMarks: r.max_marks, guidance: r.guidance });
const mapStudent = (r: Raw): StudentRow => ({ id: r.id, examId: r.exam_id, name: r.name, rollNumber: r.roll_number, createdAt: r.created_at });
const mapFile = (r: Raw): FileRow => ({
  id: r.id, examId: r.exam_id, studentId: r.student_id, kind: r.kind, originalName: r.original_name, mimeType: r.mime_type,
  byteSize: r.byte_size, storagePath: r.storage_path, createdAt: r.created_at,
});
const mapEvaluation = (r: Raw): EvaluationRow => ({
  studentId: r.student_id, examId: r.exam_id, status: r.status, scores: JSON.parse(r.scores_json), total: r.total, maxTotal: r.max_total,
  overallFeedback: r.overall_feedback, teacherComment: r.teacher_comment, confidence: r.confidence, flags: JSON.parse(r.flags_json),
  source: r.source, model: r.model, error: r.error, gradedAt: r.graded_at, approvedAt: r.approved_at, updatedAt: r.updated_at,
});

export class Store {
  readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(SCHEMA);
  }

  private tx<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  // ---- users
  createUser(input: { email: string; name: string; passwordHash: string }) {
    const id = nanoid();
    this.db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)").run(id, input.email.toLowerCase(), input.name, input.passwordHash);
    return this.getUser(id)!;
  }
  getUser(id: string) {
    const r = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    return r ? mapUser(r) : null;
  }
  getUserByEmail(email: string) {
    const r = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase());
    return r ? mapUser(r) : null;
  }
  updateUser(id: string, patch: { name?: string; passwordHash?: string }) {
    if (patch.name) this.db.prepare("UPDATE users SET name = ? WHERE id = ?").run(patch.name, id);
    if (patch.passwordHash) this.db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(patch.passwordHash, id);
    return this.getUser(id)!;
  }

  // ---- exams
  createExam(userId: string, input: { title: string; subject: string; className: string; strictness: Strictness }) {
    const id = nanoid();
    this.db.prepare("INSERT INTO exams (id, user_id, title, subject, class_name, strictness) VALUES (?, ?, ?, ?, ?, ?)").run(
      id, userId, input.title, input.subject, input.className, input.strictness,
    );
    this.audit(id, "exam.created", input.title);
    return this.getExam(id)!;
  }
  getExam(id: string) {
    const r = this.db.prepare("SELECT * FROM exams WHERE id = ?").get(id);
    return r ? mapExam(r) : null;
  }
  updateExam(id: string, patch: Partial<Pick<ExamRow, "title" | "subject" | "className" | "strictness" | "instructions" | "answerKeyText" | "passMark">>) {
    const cols: Record<string, string> = {
      title: "title", subject: "subject", className: "class_name", strictness: "strictness",
      instructions: "instructions", answerKeyText: "answer_key_text", passMark: "pass_mark",
    };
    const entries = Object.entries(patch).filter(([k, v]) => v !== undefined && k in cols);
    if (entries.length) {
      const sql = `UPDATE exams SET ${entries.map(([k]) => `${cols[k]} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`;
      this.db.prepare(sql).run(...entries.map(([, v]) => v as string | number), id);
    }
    return this.getExam(id)!;
  }
  deleteExam(id: string) {
    this.db.prepare("DELETE FROM exams WHERE id = ?").run(id);
  }
  touchExam(id: string) {
    this.db.prepare("UPDATE exams SET updated_at = datetime('now') WHERE id = ?").run(id);
  }
  listExamSummaries(userId: string) {
    const rows = this.db.prepare(`
      SELECT e.*,
        (SELECT COUNT(*) FROM students s WHERE s.exam_id = e.id) AS student_count,
        (SELECT COUNT(*) FROM evaluations v WHERE v.exam_id = e.id AND v.status IN ('graded','approved')) AS graded_count,
        (SELECT COUNT(*) FROM evaluations v WHERE v.exam_id = e.id AND v.status = 'approved') AS approved_count,
        (SELECT AVG(CASE WHEN v.max_total > 0 THEN v.total * 100.0 / v.max_total END) FROM evaluations v WHERE v.exam_id = e.id AND v.status IN ('graded','approved')) AS avg_percent,
        (SELECT COALESCE(SUM(max_marks), 0) FROM criteria c WHERE c.exam_id = e.id) AS total_marks
      FROM exams e WHERE e.user_id = ? ORDER BY e.updated_at DESC
    `).all(userId);
    return rows.map(r => ({
      ...mapExam(r), studentCount: Number(r.student_count), gradedCount: Number(r.graded_count), approvedCount: Number(r.approved_count),
      avgPercent: r.avg_percent == null ? null : Math.round(Number(r.avg_percent) * 10) / 10, totalMarks: Number(r.total_marks),
    }));
  }

  // ---- criteria
  listCriteria(examId: string) {
    return this.db.prepare("SELECT * FROM criteria WHERE exam_id = ? ORDER BY position").all(examId).map(mapCriterion);
  }
  /** Replace the rubric. Existing ids are kept so recorded scores stay attached. */
  replaceCriteria(examId: string, items: (CriterionInput & { id?: string })[]) {
    return this.tx(() => {
      const existing = new Set(this.listCriteria(examId).map(c => c.id));
      const keep = new Set<string>();
      items.forEach((item, position) => {
        if (item.id && existing.has(item.id)) {
          keep.add(item.id);
          this.db.prepare("UPDATE criteria SET position = ?, label = ?, max_marks = ?, guidance = ? WHERE id = ?").run(position, item.label, item.maxMarks, item.guidance, item.id);
        } else {
          this.db.prepare("INSERT INTO criteria (id, exam_id, position, label, max_marks, guidance) VALUES (?, ?, ?, ?, ?, ?)").run(nanoid(), examId, position, item.label, item.maxMarks, item.guidance);
        }
      });
      for (const id of existing) if (!keep.has(id)) this.db.prepare("DELETE FROM criteria WHERE id = ?").run(id);
      this.touchExam(examId);
      return this.listCriteria(examId);
    });
  }

  // ---- students
  listStudents(examId: string) {
    return this.db.prepare("SELECT * FROM students WHERE exam_id = ? ORDER BY created_at, rowid").all(examId).map(mapStudent);
  }
  getStudent(id: string) {
    const r = this.db.prepare("SELECT * FROM students WHERE id = ?").get(id);
    return r ? mapStudent(r) : null;
  }
  addStudents(examId: string, list: { name: string; rollNumber: string }[]) {
    return this.tx(() => {
      const out = list.map(s => {
        const id = nanoid();
        this.db.prepare("INSERT INTO students (id, exam_id, name, roll_number) VALUES (?, ?, ?, ?)").run(id, examId, s.name, s.rollNumber);
        this.db.prepare("INSERT INTO evaluations (student_id, exam_id) VALUES (?, ?)").run(id, examId);
        return this.getStudent(id)!;
      });
      this.touchExam(examId);
      return out;
    });
  }
  updateStudent(id: string, patch: { name: string; rollNumber: string }) {
    this.db.prepare("UPDATE students SET name = ?, roll_number = ? WHERE id = ?").run(patch.name, patch.rollNumber, id);
    return this.getStudent(id)!;
  }
  deleteStudent(id: string) {
    this.db.prepare("DELETE FROM students WHERE id = ?").run(id);
  }

  // ---- files
  addFile(input: Omit<FileRow, "id" | "createdAt"> & { id?: string }) {
    const id = input.id ?? nanoid();
    this.db.prepare("INSERT INTO files (id, exam_id, student_id, kind, original_name, mime_type, byte_size, storage_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      id, input.examId, input.studentId, input.kind, input.originalName, input.mimeType, input.byteSize, input.storagePath,
    );
    this.touchExam(input.examId);
    return this.getFile(id)!;
  }
  getFile(id: string) {
    const r = this.db.prepare("SELECT * FROM files WHERE id = ?").get(id);
    return r ? mapFile(r) : null;
  }
  listFiles(examId: string) {
    return this.db.prepare("SELECT * FROM files WHERE exam_id = ? ORDER BY created_at, rowid").all(examId).map(mapFile);
  }
  deleteFile(id: string) {
    this.db.prepare("DELETE FROM files WHERE id = ?").run(id);
  }

  // ---- evaluations
  getEvaluation(studentId: string) {
    const r = this.db.prepare("SELECT * FROM evaluations WHERE student_id = ?").get(studentId);
    return r ? mapEvaluation(r) : null;
  }
  listEvaluations(examId: string) {
    return this.db.prepare("SELECT * FROM evaluations WHERE exam_id = ?").all(examId).map(mapEvaluation);
  }
  setEvaluationStatus(studentId: string, status: EvaluationStatus, error: string | null = null) {
    this.db.prepare("UPDATE evaluations SET status = ?, error = ?, updated_at = datetime('now') WHERE student_id = ?").run(status, error, studentId);
  }
  saveEvaluation(studentId: string, input: {
    status: EvaluationStatus; scores: CriterionScore[]; total: number; maxTotal: number; overallFeedback: string;
    confidence: number | null; flags: string[]; source: "ai" | "manual"; model: string | null; teacherComment?: string;
  }) {
    this.db.prepare(`UPDATE evaluations SET status = ?, scores_json = ?, total = ?, max_total = ?, overall_feedback = ?, confidence = ?,
      flags_json = ?, source = ?, model = ?, error = NULL, teacher_comment = COALESCE(?, teacher_comment),
      graded_at = COALESCE(graded_at, datetime('now')), approved_at = CASE WHEN ? = 'approved' THEN datetime('now') ELSE NULL END,
      updated_at = datetime('now') WHERE student_id = ?`).run(
      input.status, JSON.stringify(input.scores), input.total, input.maxTotal, input.overallFeedback, input.confidence,
      JSON.stringify(input.flags), input.source, input.model, input.teacherComment ?? null, input.status, studentId,
    );
    if (input.source === "ai") this.db.prepare("UPDATE evaluations SET graded_at = datetime('now') WHERE student_id = ?").run(studentId);
    return this.getEvaluation(studentId)!;
  }
  /** Any 'grading' rows left from a crashed process are reset so they can be retried. */
  resetStuckGrading() {
    this.db.prepare("UPDATE evaluations SET status = 'failed', error = 'Grading was interrupted. Retry.' WHERE status = 'grading'").run();
  }

  // ---- audit
  audit(examId: string, action: string, detail = "") {
    this.db.prepare("INSERT INTO audit (id, exam_id, action, detail) VALUES (?, ?, ?, ?)").run(nanoid(), examId, action, detail.slice(0, 500));
  }
  listAudit(examId: string, limit = 100) {
    return this.db.prepare("SELECT * FROM audit WHERE exam_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?").all(examId, limit)
      .map(r => ({ id: r.id, examId: r.exam_id, action: r.action, detail: r.detail, createdAt: r.created_at }) as AuditRow);
  }
}
