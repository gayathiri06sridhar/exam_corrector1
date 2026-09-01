import { z } from "zod";

const productionConfigSchema = z.object({
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  GEMINI_API_KEY: z.string().min(20),
  GEMINI_MODEL: z.string().min(3),
});

export type ProductionConfig = z.infer<typeof productionConfigSchema>;
export type IntegrationMode = "production" | "local-test";

export function getIntegrationMode(env: NodeJS.ProcessEnv = process.env): IntegrationMode {
  return env.EXAM_CORRECTOR_LOCAL_TEST_MODE === "true" || env.NODE_ENV === "test" ? "local-test" : "production";
}

export function getProductionConfig(env: NodeJS.ProcessEnv = process.env): ProductionConfig {
  const result = productionConfigSchema.safeParse(env);
  if (!result.success) {
    const missing = result.error.issues.map(issue => issue.path.join(".")).join(", ");
    throw new Error(`Production integrations are not configured. Missing or invalid: ${missing}.`);
  }
  return result.data;
}

export function integrationReadiness(env: NodeJS.ProcessEnv = process.env) {
  if (getIntegrationMode(env) === "local-test") return { mode: "local-test" as const, ready: true, missing: [] };
  const result = productionConfigSchema.safeParse(env);
  return {
    mode: "production" as const,
    ready: result.success,
    missing: result.success ? [] : result.error.issues.map(issue => issue.path.join(".")),
  };
}
