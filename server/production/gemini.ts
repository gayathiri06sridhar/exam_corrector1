import { z } from "zod";
import { buildCorrectionInstruction, correctionModeSchema, rubricItemSchema } from "./correction";
import { getProductionConfig } from "./config";

export const geminiEvaluationSchema = z.object({
  overallScore: z.number().min(0).max(100),
  confidence: z.number().min(0).max(1),
  summary: z.string().min(1).max(2000),
  reviewRequired: z.boolean(),
  criterionScores: z.array(z.object({
    criterionId: z.string().min(1),
    awardedMarks: z.number().min(0),
    maxMarks: z.number().positive(),
    evidence: z.string().min(1).max(2000),
    sourceReferences: z.array(z.string().min(1).max(120)).max(20),
  })).min(1),
  feedback: z.array(z.string().min(1).max(500)).min(1).max(8),
  teacherReviewNote: z.string().min(1).max(2000),
});
export type GeminiEvaluation = z.infer<typeof geminiEvaluationSchema>;

/** JSON Schema sent to Gemini. Per-rubric constraints are added at request time. */
export const geminiEvaluationResponseJsonSchema = {
  type: "object",
  properties: {
    overallScore: { type: "number", minimum: 0, maximum: 100, description: "Normalized draft score from 0 to 100." },
    confidence: { type: "number", minimum: 0, maximum: 1, description: "Confidence in observable source evidence." },
    summary: { type: "string", description: "Concise draft assessment summary." },
    reviewRequired: { type: "boolean", description: "True when teacher review is required." },
    criterionScores: {
      type: "array",
      items: {
        type: "object",
        properties: {
          criterionId: { type: "string" },
          awardedMarks: { type: "number", minimum: 0 },
          maxMarks: { type: "number", exclusiveMinimum: 0 },
          evidence: { type: "string" },
          sourceReferences: { type: "array", items: { type: "string" } },
        },
        required: ["criterionId", "awardedMarks", "maxMarks", "evidence", "sourceReferences"],
      },
    },
    feedback: { type: "array", items: { type: "string" } },
    teacherReviewNote: { type: "string", description: "Specific instruction to the final teacher reviewer." },
  },
  required: ["overallScore", "confidence", "summary", "reviewRequired", "criterionScores", "feedback", "teacherReviewNote"],
} as const;

export const geminiFileSchema = z.object({
  name: z.string().min(1),
  uri: z.string().url(),
  mimeType: z.string().min(3),
  state: z.string().min(1),
});
export type GeminiFile = z.infer<typeof geminiFileSchema>;

type FetchLike = typeof fetch;

function geminiFileFromResponse(body: unknown): GeminiFile {
  const file = (body as { file?: { name?: string; uri?: string; mimeType?: string; state?: string } }).file;
  return geminiFileSchema.parse(file);
}

async function geminiError(response: Response, operation: string) {
  let detail = "";
  try {
    const body = await response.json() as { error?: { message?: unknown } };
    if (typeof body.error?.message === "string") detail = `: ${body.error.message.slice(0, 500)}`;
  } catch { /* Provider did not send parseable JSON. */ }
  return new Error(`Gemini ${operation} failed (HTTP ${response.status})${detail}`);
}

export async function uploadGeminiFile(input: { bytes: Uint8Array; mimeType: string; displayName: string }, env: NodeJS.ProcessEnv = process.env, fetcher: FetchLike = fetch): Promise<GeminiFile> {
  const config = getProductionConfig(env);
  const start = await fetcher(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(config.GEMINI_API_KEY)}`, {
    method: "POST",
    headers: {
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(input.bytes.byteLength),
      "X-Goog-Upload-Header-Content-Type": input.mimeType,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: input.displayName } }),
  });
  if (!start.ok) throw await geminiError(start, "file upload start");
  const uploadUrl = start.headers.get("x-goog-upload-url");
  if (!uploadUrl) throw new Error("Gemini file upload start did not return a resumable upload URL.");
  const upload = await fetcher(uploadUrl, {
    method: "POST",
    headers: { "Content-Length": String(input.bytes.byteLength), "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
    body: Buffer.from(input.bytes),
  });
  if (!upload.ok) throw await geminiError(upload, "file upload");
  return geminiFileFromResponse(await upload.json());
}

export async function waitForGeminiFileReady(fileName: string, env: NodeJS.ProcessEnv = process.env, fetcher: FetchLike = fetch, maxAttempts = 30, delayMs = 2_000): Promise<GeminiFile> {
  const config = getProductionConfig(env);
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/${fileName}?key=${encodeURIComponent(config.GEMINI_API_KEY)}`);
    if (!response.ok) throw await geminiError(response, "file status check");
    const file = geminiFileFromResponse({ file: await response.json() });
    if (file.state === "ACTIVE") return file;
    if (file.state === "FAILED") throw new Error("Gemini could not process the uploaded media.");
    if (attempt < maxAttempts - 1) await new Promise(resolve => setTimeout(resolve, delayMs));
  }
  throw new Error("Gemini media processing is still pending. Retry this evaluation later.");
}

export const geminiEvaluationInputSchema = z.object({
  correctionMode: correctionModeSchema,
  rubric: z.array(rubricItemSchema).min(1),
  questionFileUri: z.string().url(),
  answerFileUri: z.string().url(),
  questionMimeType: z.string().min(3),
  answerMimeType: z.string().min(3),
});

export function validateGeminiEvaluationForRubric(rawEvaluation: unknown, rubric: z.infer<typeof rubricItemSchema>[]): GeminiEvaluation {
  const evaluation = geminiEvaluationSchema.parse(rawEvaluation);
  const expected = new Map(rubric.map(item => [item.id, item]));
  const seen = new Set<string>();
  for (const score of evaluation.criterionScores) {
    const criterion = expected.get(score.criterionId);
    if (!criterion) throw new Error(`Gemini returned an unknown rubric criterion: ${score.criterionId}.`);
    if (seen.has(score.criterionId)) throw new Error(`Gemini returned duplicate scoring for rubric criterion: ${score.criterionId}.`);
    if (score.maxMarks !== criterion.maxMarks) throw new Error(`Gemini returned an incorrect maximum mark for rubric criterion: ${score.criterionId}.`);
    if (score.awardedMarks > criterion.maxMarks) throw new Error(`Gemini awarded marks above the rubric maximum for criterion: ${score.criterionId}.`);
    seen.add(score.criterionId);
  }
  if (seen.size !== expected.size) throw new Error("Gemini must return one score for every rubric criterion.");
  return evaluation;
}

export async function requestGeminiEvaluation(rawInput: z.input<typeof geminiEvaluationInputSchema>, env: NodeJS.ProcessEnv = process.env, fetcher: FetchLike = fetch): Promise<GeminiEvaluation> {
  const input = geminiEvaluationInputSchema.parse(rawInput);
  const config = getProductionConfig(env);
  const prompt = [
    "You are assisting a qualified teacher. Produce a draft assessment only; never claim to be the final authority.",
    buildCorrectionInstruction(input.correctionMode, input.rubric),
    "Inspect both provided files. Extract only observable answer evidence. If a page, image region, or video moment is unreadable, state that uncertainty, reduce confidence, and set reviewRequired to true.",
    "Return one score for every rubric criterion, use only criterion IDs supplied in the rubric, and never award more than the criterion maximum.",
  ].join("\n\n");
  const responseSchema = {
    ...geminiEvaluationResponseJsonSchema,
    properties: {
      ...geminiEvaluationResponseJsonSchema.properties,
      criterionScores: {
        ...geminiEvaluationResponseJsonSchema.properties.criterionScores,
        minItems: input.rubric.length,
        maxItems: input.rubric.length,
        items: {
          ...geminiEvaluationResponseJsonSchema.properties.criterionScores.items,
          properties: {
            ...geminiEvaluationResponseJsonSchema.properties.criterionScores.items.properties,
            criterionId: { type: "string", enum: input.rubric.map(item => item.id) },
          },
        },
      },
    },
  };
  const response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(config.GEMINI_API_KEY)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [
        { text: prompt },
        { fileData: { mimeType: input.questionMimeType, fileUri: input.questionFileUri } },
        { fileData: { mimeType: input.answerMimeType, fileUri: input.answerFileUri } },
      ] }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: responseSchema },
    }),
  });
  if (!response.ok) throw await geminiError(response, "evaluation request");
  const body = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const text = body.candidates?.[0]?.content?.parts?.find(part => typeof part.text === "string")?.text;
  if (!text) throw new Error("Gemini returned no structured evaluation content.");
  try {
    return validateGeminiEvaluationForRubric(JSON.parse(text), input.rubric);
  } catch (error) {
    throw new Error(`Gemini returned an invalid assessment result: ${error instanceof Error ? error.message : "Unknown validation error."}`);
  }
}
