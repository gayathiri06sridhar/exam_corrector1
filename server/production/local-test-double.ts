import { randomUUID } from "node:crypto";
import { geminiEvaluationSchema, type GeminiEvaluation } from "./gemini";
import { validateMediaDescriptor, type MediaDescriptor } from "./media";
import type { CorrectionMode, RubricItem } from "./correction";

export function createLocalMediaGateway() {
  const objects = new Map<string, Uint8Array>();
  return {
    upload(input: { assessmentId: string; ownerId: string; media: MediaDescriptor; bytes: Uint8Array }) {
      const media = validateMediaDescriptor(input.media);
      if (input.bytes.byteLength !== media.byteSize) throw new Error("Synthetic media byte length did not match metadata.");
      const objectPath = `local/${input.ownerId}/${input.assessmentId}/${randomUUID()}-${media.originalName}`;
      objects.set(objectPath, input.bytes);
      return { objectPath, kind: media.kind, byteSize: input.bytes.byteLength };
    },
    has(objectPath: string) { return objects.has(objectPath); },
  };
}

export function createLocalGeminiEvaluator() {
  return async (input: { correctionMode: CorrectionMode; rubric: RubricItem[] }): Promise<GeminiEvaluation> => {
    const maximum = input.rubric.reduce((total, item) => total + item.maxMarks, 0);
    const multiplier = input.correctionMode === "strict" ? 0.68 : input.correctionMode === "normal" ? 0.78 : 0.84;
    const criteria = input.rubric.map(item => ({ criterionId: item.id, awardedMarks: Number((item.maxMarks * multiplier).toFixed(2)), maxMarks: item.maxMarks, evidence: "Synthetic test evidence: observable method step registered for teacher review.", sourceReferences: ["synthetic:page-1"] }));
    return geminiEvaluationSchema.parse({
      overallScore: Number(((criteria.reduce((sum, item) => sum + item.awardedMarks, 0) / maximum) * 100).toFixed(2)),
      confidence: 0.72,
      summary: "Synthetic local evaluation used exclusively to verify the scoring contract.",
      reviewRequired: true,
      criterionScores: criteria,
      feedback: ["Verify the source material before approval.", "Synthetic evaluation does not represent a production Gemini response."],
      teacherReviewNote: "Teacher approval is required before this assessment is final.",
    });
  };
}
