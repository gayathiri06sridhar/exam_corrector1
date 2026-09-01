import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { getProductionConfig } from "./config";
import { privateMediaPath, validateMediaDescriptor, type MediaDescriptor } from "./media";

export type AuthenticatedTeacher = { id: string; email: string | null; displayName: string | null };
const bucket = "assessment-media";

export function getBearerAccessToken(authorization: string | undefined) {
  const token = authorization?.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new Error("A Supabase access token is required.");
  return token;
}

export function getSupabaseServerClient(env: NodeJS.ProcessEnv = process.env) {
  const config = getProductionConfig(env);
  return createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function getAuthenticatedTeacher(authorization: string | undefined, env: NodeJS.ProcessEnv = process.env): Promise<AuthenticatedTeacher> {
  const token = getBearerAccessToken(authorization);
  const client = getSupabaseServerClient(env);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new Error("The Supabase access token is invalid or expired.");
  return { id: data.user.id, email: data.user.email ?? null, displayName: String(data.user.user_metadata?.full_name ?? data.user.user_metadata?.name ?? "").trim() || null };
}

export async function createPrivateUploadIntent(input: { teacher: AuthenticatedTeacher; assessmentId: string; media: MediaDescriptor }, env: NodeJS.ProcessEnv = process.env) {
  const media = validateMediaDescriptor(input.media);
  const client = getSupabaseServerClient(env);
  const mediaId = randomUUID();
  const objectPath = privateMediaPath(input.teacher.id, input.assessmentId, mediaId, media.originalName);
  const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(objectPath, { upsert: false });
  if (error || !data) throw new Error(`Supabase could not create a private upload intent: ${error?.message ?? "unknown error"}`);
  return { mediaId, objectPath, bucket, signedUrl: data.signedUrl, token: data.token, kind: media.kind };
}

export async function createPrivateReadUrl(objectPath: string, expiresInSeconds = 300, env: NodeJS.ProcessEnv = process.env) {
  const client = getSupabaseServerClient(env);
  const { data, error } = await client.storage.from(bucket).createSignedUrl(objectPath, expiresInSeconds);
  if (error || !data) throw new Error(`Supabase could not create a private preview URL: ${error?.message ?? "unknown error"}`);
  return data.signedUrl;
}
