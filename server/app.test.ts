import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "exam-corrector-test-"));

const { Store } = await import("./db");
const { GeminiClient } = await import("./gemini");
const { appRouter } = await import("./routers");
const { hashPassword } = await import("./auth");
const { saveUpload } = await import("./storage");

type Store = InstanceType<typeof Store>;

/** A fake fetch that answers Gemini generateContent with a canned JSON payload and records requests. */
function fakeGemini(payload: (body: any) => unknown) {
  const calls: any[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push(body);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload(body)) }] } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { client: new GeminiClient({ apiKey: "test-key", model: "gemini-test", fetchImpl }), calls };
}

function fakeRes() {
  const cookies: Record<string, string> = {};
  return { cookies, cookie: (k: string, v: string) => (cookies[k] = v), clearCookie: (k: string) => delete cookies[k] } as any;
}

let store: Store;
async function callerFor(userId: string | null, gemini = fakeGemini(() => ({})).client) {
  const user = userId ? store.getUser(userId) : null;
  return appRouter.createCaller({ req: {} as any, res: fakeRes(), user, store, gemini, allowSignup: true });
}

beforeEach(() => {
  store = new Store(":memory:");
});

describe("auth", () => {
  it("registers, rejects duplicates and checks passwords", async () => {
    const anon = await callerFor(null);
    const u = await anon.auth.register({ name: "Ms Rao", email: "Rao@School.org", password: "password123" });
    expect(u.email).toBe("rao@school.org");
    await expect(anon.auth.register({ name: "x", email: "rao@school.org", password: "password123" })).rejects.toThrow(/already exists/);
    await expect(anon.auth.login({ email: "rao@school.org", password: "wrong-pass" })).rejects.toThrow(/Incorrect/);
    expect((await anon.auth.login({ email: "RAO@school.org", password: "password123" })).id).toBe(u.id);
  });

  it("blocks protected procedures when signed out", async () => {
    await expect((await callerFor(null)).exams.list()).rejects.toThrow(/sign in/i);
  });
});

describe("exam workflow", () => {
  async function setup() {
    const teacher = store.createUser({ email: "t@x.org", name: "T", passwordHash: await hashPassword("password123") });
    const api = await callerFor(teacher.id);
    const exam = await api.exams.create({ title: "Algebra quiz", subject: "Maths", className: "10B", strictness: "normal" });
    const criteria = await api.rubric.save({ examId: exam.id, criteria: [{ label: "Q1", maxMarks: 4, guidance: "factorise" }, { label: "Q2", maxMarks: 6, guidance: "" }] });
    const [asha, ben] = await api.students.add({ examId: exam.id, students: [{ name: "Asha", rollNumber: "1" }, { name: "Ben", rollNumber: "2" }] });
    const storagePath = await saveUpload(exam.id, Buffer.from("fake image bytes"), "image/png");
    store.addFile({ examId: exam.id, studentId: asha.id, kind: "answer", originalName: "asha.png", mimeType: "image/png", byteSize: 16, storagePath });
    return { teacher, api, exam, criteria, asha, ben };
  }

  it("isolates exams between teachers", async () => {
    const { exam } = await setup();
    const other = store.createUser({ email: "o@x.org", name: "O", passwordHash: "x" });
    const otherApi = await callerFor(other.id);
    expect(await otherApi.exams.list()).toEqual([]);
    await expect(otherApi.exams.get({ examId: exam.id })).rejects.toThrow(/not found/i);
  });

  it("grades with AI, clamps marks, then lets the teacher edit and approve", async () => {
    const { teacher, exam, criteria, asha } = await setup();
    const g = fakeGemini(() => ({
      criteria: [
        { criterionId: criteria[0].id, awarded: 9, evidence: "x=3", feedback: "Good" },
        { criterionId: criteria[1].id, awarded: 2.3, evidence: "partial", feedback: "Show steps" },
      ],
      overallFeedback: "Solid work.", confidence: 0.8, flags: [],
    }));
    const api = await callerFor(teacher.id, g.client);
    const ev = await api.grading.gradeWithAi({ studentId: asha.id });
    expect(ev.scores.map(s => s.awarded)).toEqual([4, 2.5]);
    expect(ev).toMatchObject({ total: 6.5, maxTotal: 10, status: "graded", source: "ai", model: "gemini-test" });

    // The request sent to Gemini contains the rubric ids, the strictness prompt and the answer sheet image.
    const req = g.calls[0];
    expect(JSON.stringify(req.contents)).toContain(criteria[0].id);
    expect(req.systemInstruction.parts[0].text).toContain("NORMAL");
    expect(req.contents[0].parts.some((p: any) => p.inline_data?.mime_type === "image/png")).toBe(true);

    const approved = await api.grading.save({
      studentId: asha.id, approve: true, overallFeedback: "Solid work.", teacherComment: "Well done",
      scores: [{ criterionId: criteria[0].id, awarded: 3, feedback: "", evidence: "" }, { criterionId: criteria[1].id, awarded: 6, feedback: "", evidence: "" }],
    });
    expect(approved).toMatchObject({ status: "approved", total: 9, teacherComment: "Well done" });
    await expect(api.grading.gradeWithAi({ studentId: asha.id })).rejects.toThrow(/approved/);

    const bundle = await api.exams.get({ examId: exam.id });
    expect(bundle.audit.map(a => a.action)).toEqual(expect.arrayContaining(["ai.graded", "result.approved"]));
    const summary = (await api.exams.list())[0];
    expect(summary).toMatchObject({ studentCount: 2, gradedCount: 1, approvedCount: 1, avgPercent: 90, totalMarks: 10 });
  });

  it("marks the evaluation failed with a message when the student has no sheet", async () => {
    const { teacher, ben } = await setup();
    const api = await callerFor(teacher.id);
    await expect(api.grading.gradeWithAi({ studentId: ben.id })).rejects.toThrow(/no answer sheet/);
    expect(store.getEvaluation(ben.id)).toMatchObject({ status: "failed" });
  });

  it("reports that AI is not configured instead of inventing scores", async () => {
    const { teacher, asha } = await setup();
    const api = await callerFor(teacher.id, new GeminiClient({ apiKey: "", model: "m" }));
    await expect(api.grading.gradeWithAi({ studentId: asha.id })).rejects.toThrow(/not configured/);
  });

  it("keeps criterion ids when the rubric is edited and duplicates exams without students", async () => {
    const { api, exam, criteria } = await setup();
    const next = await api.rubric.save({ examId: exam.id, criteria: [{ id: criteria[1].id, label: "Q2 renamed", maxMarks: 6, guidance: "" }] });
    expect(next).toHaveLength(1);
    expect(next[0].id).toBe(criteria[1].id);
    const copy = await api.exams.duplicate({ examId: exam.id });
    const b = await api.exams.get({ examId: copy.id });
    expect(b.criteria.map(c => c.label)).toEqual(["Q2 renamed"]);
    expect(b.students).toHaveLength(0);
  });

  it("bulk-approves graded results", async () => {
    const { api, exam, criteria, asha } = await setup();
    await api.grading.save({ studentId: asha.id, approve: false, overallFeedback: "", teacherComment: "", scores: [{ criterionId: criteria[0].id, awarded: 2, feedback: "", evidence: "" }] });
    expect(await api.grading.approveAll({ examId: exam.id })).toEqual({ approved: 1 });
    expect(store.getEvaluation(asha.id)?.status).toBe("approved");
  });
});
