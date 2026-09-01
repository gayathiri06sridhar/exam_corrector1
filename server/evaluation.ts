import { z } from "zod";
import { invokeLLM } from "./_core/llm";

export const strictnessSchema = z.enum(["strict", "normal", "partial_credit"]);
export type Strictness = z.infer<typeof strictnessSchema>;

export type QueueStudent = {
  id: string;
  name: string;
  rollNumber: string;
  status: "draft" | "ready" | "evaluating" | "completed";
};

export const structuredEvaluationSchema = z.object({
  score: z.number().int().min(0).max(100),
  feedback: z.array(z.string().min(1).max(280)).min(2).max(5),
  teacherReviewNote: z.string().min(1).max(360),
  confidence: z.number().min(0).max(1),
});

export type StructuredEvaluation = z.infer<typeof structuredEvaluationSchema>;

export type EvaluationResult = StructuredEvaluation & {
  mode: "deterministic" | "llm" | "fallback";
};

const feedbackByStrictness: Record<Strictness, string[]> = {
  normal: [
    "Applies the expected method with a generally sound sequence of steps.",
    "Award marks for a substantively correct method and conclusion, with reasonable tolerance for minor presentation errors.",
    "The explanation is broadly aligned with the expected answer standard; check final working before approval.",
  ],
  strict: [
    "The response should be checked closely for formal notation and exact terminology.",
    "Award marks only for clearly evidenced method steps and accurate conclusions.",
    "Teacher review should confirm each required element against the marking criteria.",
  ],
  partial_credit: [
    "Award marks proportionally for every demonstrated concept or method step.",
    "Document the missing evidence that prevented full marks for each criterion.",
    "Teacher review should confirm each partial award against the selected rubric.",
  ],
};

function stableNumber(input: string): number {
  let value = 0;
  for (let index = 0; index < input.length; index += 1) {
    value = (value * 31 + input.charCodeAt(index)) % 10_000;
  }
  return value;
}

export function isQueueReady(students: QueueStudent[]): boolean {
  return students.length > 0 && students.every(student => student.status === "ready");
}

export function buildDeterministicEvaluation(
  student: Pick<QueueStudent, "id" | "name" | "rollNumber">,
  strictness: Strictness
): EvaluationResult {
  const baseline = 62 + (stableNumber(`${student.id}|${student.name}|${student.rollNumber}`) % 27);
  const adjustment = strictness === "partial_credit" ? 7 : strictness === "strict" ? -7 : 0;
  const score = Math.max(0, Math.min(100, baseline + adjustment));
  return {
    score,
    feedback: feedbackByStrictness[strictness],
    teacherReviewNote: `Prototype score generated deterministically using the ${strictness} evaluation setting. Verify against the original answer sheet before finalising marks.`,
    confidence: 0.5,
    mode: "deterministic",
  };
}

export async function evaluateWithLlm(input: {
  student: Pick<QueueStudent, "id" | "name" | "rollNumber">;
  strictness: Strictness;
  answerContent: string;
  markingCriteria: string;
}): Promise<EvaluationResult> {
  const response = await invokeLLM({
    model: "gpt-5-mini",
    maxTokens: 900,
    messages: [
      {
        role: "system",
        content:
          "You assist a teacher with a non-final academic assessment. Evaluate only the supplied extracted answer against the supplied marking criteria. Be concise, explain evidence rather than guessing, and return valid structured JSON only.",
      },
      {
        role: "user",
        content: `Student: ${input.student.name} (${input.student.rollNumber})\nEvaluation strictness: ${input.strictness}\n\nMarking criteria:\n${input.markingCriteria}\n\nExtracted answer content:\n${input.answerContent}`,
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "exam_evaluation",
        strict: true,
        schema: {
          type: "object",
          properties: {
            score: { type: "integer", minimum: 0, maximum: 100 },
            feedback: {
              type: "array",
              items: { type: "string" },
              minItems: 2,
              maxItems: 5,
            },
            teacherReviewNote: { type: "string" },
            confidence: { type: "number", minimum: 0, maximum: 1 },
          },
          required: ["score", "feedback", "teacherReviewNote", "confidence"],
          additionalProperties: false,
        },
      },
    },
  });

  const content = response.choices[0]?.message.content;
  if (typeof content !== "string") {
    throw new Error("The evaluation service returned no structured content.");
  }

  const parsed = structuredEvaluationSchema.parse(JSON.parse(content));
  return { ...parsed, mode: "llm" };
}

export async function evaluateStudent(input: {
  student: Pick<QueueStudent, "id" | "name" | "rollNumber">;
  strictness: Strictness;
  answerContent?: string | null;
  markingCriteria?: string | null;
  llmEvaluator?: typeof evaluateWithLlm;
}): Promise<EvaluationResult> {
  if (input.answerContent?.trim() && input.markingCriteria?.trim()) {
    try {
      const runStructuredEvaluation = input.llmEvaluator ?? evaluateWithLlm;
      return await runStructuredEvaluation({
        student: input.student,
        strictness: input.strictness,
        answerContent: input.answerContent.trim(),
        markingCriteria: input.markingCriteria.trim(),
      });
    } catch (error) {
      console.warn("[Evaluation] Structured LLM review failed; using deterministic fallback.", error);
      return { ...buildDeterministicEvaluation(input.student, input.strictness), mode: "fallback" };
    }
  }

  return buildDeterministicEvaluation(input.student, input.strictness);
}
