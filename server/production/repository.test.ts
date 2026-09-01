import { describe, expect, it } from "vitest";
import { adjustCriterionScore, approveEvaluation, createEvaluationJob, transitionEvaluationJob } from "./repository";
import { getBearerAccessToken, type AuthenticatedTeacher } from "./supabase";

type Planned = { data?: unknown; error?: { message: string } | null };
type Plan = Record<string, { select?: Planned[]; single?: Planned[]; update?: Planned[]; insert?: Planned[]; upsert?: Planned[]; delete?: Planned[] }>;

function createDb(plan: Plan) {
  const filters: Array<{ table: string; column: string; value: unknown }> = [];
  const inserts: Array<{ table: string; value: unknown }> = [];
  const updates: Array<{ table: string; value: unknown }> = [];
  const take = (table: string, operation: keyof Plan[string]) => plan[table]?.[operation]?.shift() ?? { data: null, error: null };
  const from = (table: string) => {
    let operation: keyof Plan[string] = "select";
    const response = () => Promise.resolve(take(table, operation));
    const chain: any = {
      select: () => { if (operation === "select") operation = "select"; return chain; },
      insert: (value: unknown) => { operation = "insert"; inserts.push({ table, value }); return chain; },
      update: (value: unknown) => { operation = "update"; updates.push({ table, value }); return chain; },
      upsert: (value: unknown) => { operation = "upsert"; inserts.push({ table, value }); return chain; },
      delete: () => { operation = "delete"; return chain; },
      eq: (column: string, value: unknown) => { filters.push({ table, column, value }); return chain; },
      in: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: response,
      single: () => Promise.resolve(take(table, operation)),
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => response().then(resolve, reject),
    };
    return chain;
  };
  return { db: { from } as any, filters, inserts, updates };
}

const teacher: AuthenticatedTeacher = { id: "teacher-1", email: "teacher@example.test", displayName: "Test Teacher" };
const assessment = { id: "assessment-1", owner_id: teacher.id, status: "collecting", correction_mode: "normal", total_marks: 10 };

describe("production assessment repository", () => {
  it("requires a bearer access token before the server can resolve a teacher", () => {
    expect(() => getBearerAccessToken(undefined)).toThrow("access token is required");
    expect(getBearerAccessToken("Bearer synthetic-access-token")).toBe("synthetic-access-token");
  });

  it("reuses an existing active job instead of creating a duplicate for the same owned student", async () => {
    const mock = createDb({
      assessments: { select: [{ data: assessment, error: null }] },
      assessment_students: { select: [{ data: { id: "student-1" }, error: null }] },
      evaluation_jobs: { select: [{ data: null, error: null }, { data: { id: "active-job", status: "evaluating", attempt_count: 1 }, error: null }] },
    });
    await expect(createEvaluationJob(mock.db, teacher, { assessmentId: "assessment-1", studentId: "student-1", idempotencyKey: "request-1" })).resolves.toMatchObject({ id: "active-job", reused: true });
    expect(mock.filters).toContainEqual({ table: "assessments", column: "owner_id", value: teacher.id });
    expect(mock.inserts.filter(item => item.table === "evaluation_jobs")).toHaveLength(0);
  });

  it("persists an evaluation attempt and an audit event when a queued job starts evaluating", async () => {
    const job = { id: "job-1", assessment_id: "assessment-1", student_id: "student-1", owner_id: teacher.id, status: "queued", attempt_count: 0, overall_score: null };
    const mock = createDb({ evaluation_jobs: { select: [{ data: job, error: null }], update: [{ data: null, error: null }] }, audit_events: { insert: [{ data: null, error: null }] } });
    await expect(transitionEvaluationJob(mock.db, teacher, { jobId: "job-1", targetStatus: "evaluating", incrementAttempt: true })).resolves.toMatchObject({ status: "evaluating", attempt_count: 1 });
    expect(mock.updates).toContainEqual({ table: "evaluation_jobs", value: expect.objectContaining({ status: "evaluating", attempt_count: 1 }) });
    expect(mock.inserts).toContainEqual({ table: "audit_events", value: expect.objectContaining({ action: "evaluation_evaluating" }) });
  });

  it("stores a bounded criterion adjustment and records the teacher action", async () => {
    const job = { id: "job-1", assessment_id: "assessment-1", student_id: "student-1", owner_id: teacher.id, status: "review_required", attempt_count: 1, overall_score: 70 };
    const mock = createDb({
      criterion_scores: { select: [{ data: { id: "score-1", job_id: "job-1", max_marks: 8 }, error: null }], update: [{ data: { id: "score-1", teacher_awarded_marks: 7.5 }, error: null }] },
      evaluation_jobs: { select: [{ data: job, error: null }] }, audit_events: { insert: [{ data: null, error: null }] },
    });
    await expect(adjustCriterionScore(mock.db, teacher, { scoreId: "score-1", teacherAwardedMarks: 7.5, teacherNote: "Method evidence is sufficient." })).resolves.toMatchObject({ teacher_awarded_marks: 7.5 });
    expect(mock.inserts).toContainEqual({ table: "audit_events", value: expect.objectContaining({ action: "teacher_adjusted_criterion" }) });
  });

  it("writes the final teacher decision and audit record only for a reviewable owned job", async () => {
    const job = { id: "job-1", assessment_id: "assessment-1", student_id: "student-1", owner_id: teacher.id, status: "review_required", attempt_count: 1, overall_score: 70 };
    const mock = createDb({
      evaluation_jobs: { select: [{ data: job, error: null }] }, teacher_decisions: { upsert: [{ data: { job_id: "job-1", final_score: 75 }, error: null }] },
      assessments: { update: [{ data: null, error: null }] }, audit_events: { insert: [{ data: null, error: null }] },
    });
    await expect(approveEvaluation(mock.db, teacher, { jobId: "job-1", finalScore: 75, teacherNote: "Approved after source review." })).resolves.toMatchObject({ final_score: 75 });
    expect(mock.inserts).toContainEqual({ table: "teacher_decisions", value: expect.objectContaining({ owner_id: teacher.id, final_score: 75 }) });
    expect(mock.inserts).toContainEqual({ table: "audit_events", value: expect.objectContaining({ action: "teacher_approved_evaluation" }) });
  });
});
