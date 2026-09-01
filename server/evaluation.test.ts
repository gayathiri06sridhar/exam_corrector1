import { describe, expect, it } from "vitest";
import {
  buildDeterministicEvaluation,
  evaluateStudent,
  isQueueReady,
  structuredEvaluationSchema,
} from "./evaluation";

const student = { id: "student-001", name: "Taylor Jordan", rollNumber: "MTH-104" };

describe("exam evaluation utilities", () => {
  it("requires at least one ready student before evaluation can begin", () => {
    expect(isQueueReady([])).toBe(false);
    expect(isQueueReady([{ ...student, status: "draft" }])).toBe(false);
    expect(isQueueReady([{ ...student, status: "ready" }])).toBe(true);
  });

  it("produces reproducible correction-mode-aware deterministic scores", () => {
    const partialCredit = buildDeterministicEvaluation(student, "partial_credit");
    const normal = buildDeterministicEvaluation(student, "normal");
    const strict = buildDeterministicEvaluation(student, "strict");
    expect(partialCredit.score).toBeGreaterThan(normal.score);
    expect(normal.score).toBeGreaterThan(strict.score);
    expect(buildDeterministicEvaluation(student, "normal")).toEqual(normal);
  });

  it("validates teacher-reviewable structured LLM output", () => {
    const parsed = structuredEvaluationSchema.parse({
      score: 82,
      feedback: ["Correct method identified.", "Review the final arithmetic."],
      teacherReviewNote: "Confirm the final numeric result against the marking guide.",
      confidence: 0.78,
    });
    expect(parsed.score).toBe(82);
    expect(() => structuredEvaluationSchema.parse({ ...parsed, score: 102 })).toThrow();
  });

  it("uses deterministic results when extracted answer content or criteria are unavailable", async () => {
    const result = await evaluateStudent({ student, strictness: "normal" });
    expect(result.mode).toBe("deterministic");
    expect(result.score).toBe(buildDeterministicEvaluation(student, "normal").score);
  });

  it("uses the safe fallback when structured evaluation fails", async () => {
    const result = await evaluateStudent({
      student,
      strictness: "strict",
      answerContent: "A partially extracted student answer.",
      markingCriteria: "Award marks for identifying the expected method.",
      llmEvaluator: async () => { throw new Error("Evaluation service unavailable"); },
    });
    expect(result.mode).toBe("fallback");
    expect(result.score).toBe(buildDeterministicEvaluation(student, "strict").score);
  });
});
