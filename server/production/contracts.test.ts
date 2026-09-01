import { describe, expect, it } from "vitest";
import { buildCorrectionInstruction, correctionModeSchema } from "./correction";
import { integrationReadiness } from "./config";
import { createLocalGeminiEvaluator, createLocalMediaGateway } from "./local-test-double";
import { validateMediaDescriptor } from "./media";
import { privateMediaPath } from "./media";
import { requestGeminiEvaluation, uploadGeminiFile, validateGeminiEvaluationForRubric, waitForGeminiFileReady } from "./gemini";

const rubric = [{ id: "method", label: "Correct method", maxMarks: 8, requiredEvidence: "Shows the required method", acceptedAlternatives: [], deductions: [] }];
const productionEnv = { SUPABASE_URL: "https://example.test", SUPABASE_ANON_KEY: "a".repeat(20), SUPABASE_SERVICE_ROLE_KEY: "s".repeat(20), GEMINI_API_KEY: "g".repeat(20), GEMINI_MODEL: "gemini-test" } as NodeJS.ProcessEnv;

describe("production assessment contracts", () => {
  it("keeps production integrations unavailable without credentials while allowing explicit local test mode", () => {
    expect(integrationReadiness({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toMatchObject({ ready: false, mode: "production" });
    expect(integrationReadiness({ EXAM_CORRECTOR_LOCAL_TEST_MODE: "true" } as NodeJS.ProcessEnv)).toEqual({ ready: true, mode: "local-test", missing: [] });
  });

  it("accepts approved PDF, image, and video descriptors and rejects invalid answer ownership", () => {
    expect(validateMediaDescriptor({ originalName: "paper.pdf", mimeType: "application/pdf", byteSize: 100, role: "question_paper" }).kind).toBe("pdf");
    expect(validateMediaDescriptor({ originalName: "answer.jpg", mimeType: "image/jpeg", byteSize: 100, role: "answer_submission", studentId: "5f52fbbe-2d93-4b0f-b50b-1fe0c40e1e32" }).kind).toBe("image");
    expect(validateMediaDescriptor({ originalName: "response.mp4", mimeType: "video/mp4", byteSize: 100, role: "answer_submission", studentId: "5f52fbbe-2d93-4b0f-b50b-1fe0c40e1e32" }).kind).toBe("video");
    expect(() => validateMediaDescriptor({ originalName: "answer.png", mimeType: "image/png", byteSize: 100, role: "answer_submission" })).toThrow("must belong to a student");
    expect(privateMediaPath("teacher-1", "assessment-1", "media-1", "answer sheet.pdf")).toBe("teachers/teacher-1/assessments/assessment-1/media-1-answer-sheet.pdf");
  });

  it("expresses the requested strict, normal, and partial-credit policies", () => {
    expect(correctionModeSchema.options).toEqual(["strict", "normal", "partial_credit"]);
    expect(buildCorrectionInstruction("partial_credit", rubric)).toContain("proportionally");
  });

  it("uses only local synthetic media and evaluation doubles in tests", async () => {
    const storage = createLocalMediaGateway();
    const media = storage.upload({ assessmentId: "assessment-1", ownerId: "teacher-1", media: { originalName: "synthetic.mp4", mimeType: "video/mp4", byteSize: 4, role: "answer_submission", studentId: "5f52fbbe-2d93-4b0f-b50b-1fe0c40e1e32" }, bytes: new Uint8Array([1, 2, 3, 4]) });
    expect(storage.has(media.objectPath)).toBe(true);
    const evaluator = createLocalGeminiEvaluator();
    await expect(evaluator({ correctionMode: "normal", rubric })).resolves.toMatchObject({ reviewRequired: true, overallScore: 78 });
  });

  it("parses a ready Gemini file state through an injected synthetic transport", async () => {
    const fetcher = async () => new Response(JSON.stringify({ name: "files/synthetic", uri: "https://example.test/files/synthetic", mimeType: "video/mp4", state: "ACTIVE" }), { status: 200 });
    await expect(waitForGeminiFileReady("files/synthetic", productionEnv, fetcher, 1, 0)).resolves.toMatchObject({ state: "ACTIVE" });
  });

  it("uploads a synthetic video to the Gemini File API contract without using a real key", async () => {
    let requestCount = 0;
    const fetcher = async () => {
      requestCount += 1;
      if (requestCount === 1) return new Response(null, { status: 200, headers: { "x-goog-upload-url": "https://upload.example.test/session" } });
      return new Response(JSON.stringify({ file: { name: "files/synthetic-video", uri: "https://example.test/files/synthetic-video", mimeType: "video/mp4", state: "PROCESSING" } }), { status: 200 });
    };
    await expect(uploadGeminiFile({ bytes: new Uint8Array([1, 2, 3]), mimeType: "video/mp4", displayName: "synthetic-video.mp4" }, productionEnv, fetcher)).resolves.toMatchObject({ state: "PROCESSING" });
  });

  it("validates a schema-constrained synthetic Gemini assessment response", async () => {
    const response = { candidates: [{ content: { parts: [{ text: JSON.stringify({ overallScore: 80, confidence: 0.8, summary: "Synthetic structured result.", reviewRequired: true, criterionScores: [{ criterionId: "method", awardedMarks: 6.4, maxMarks: 8, evidence: "Synthetic visible method evidence.", sourceReferences: ["synthetic:video-00:02"] }], feedback: ["Teacher review is required."], teacherReviewNote: "Confirm against the original submission." }) }] } }] };
    let requestBody: Record<string, any> | undefined;
    const fetcher = async (_input: RequestInfo | URL, init?: RequestInit) => { requestBody = JSON.parse(String(init?.body)); return new Response(JSON.stringify(response), { status: 200 }); };
    await expect(requestGeminiEvaluation({ correctionMode: "normal", rubric, questionFileUri: "https://example.test/files/question", answerFileUri: "https://example.test/files/answer", questionMimeType: "application/pdf", answerMimeType: "video/mp4" }, productionEnv, fetcher)).resolves.toMatchObject({ overallScore: 80, reviewRequired: true });
    expect(requestBody?.generationConfig.responseJsonSchema.required).toContain("criterionScores");
    expect(requestBody?.generationConfig.responseJsonSchema.properties.criterionScores.items.properties.criterionId.enum).toEqual(["method"]);
  });

  it("rejects Gemini scores that do not map exactly to the teacher rubric", () => {
    const result = { overallScore: 80, confidence: 0.8, summary: "Synthetic", reviewRequired: true, criterionScores: [{ criterionId: "other", awardedMarks: 9, maxMarks: 9, evidence: "Synthetic", sourceReferences: ["synthetic"] }], feedback: ["Review"], teacherReviewNote: "Confirm" };
    expect(() => validateGeminiEvaluationForRubric(result, rubric)).toThrow("unknown rubric criterion");
  });
});
