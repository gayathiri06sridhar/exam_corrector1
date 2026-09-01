import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isLocalDevelopmentMode = import.meta.env.DEV || import.meta.env.VITE_EXAM_CORRECTOR_LOCAL_TEST_MODE === "true";
export const supabase: SupabaseClient | null = url && anonKey ? createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } }) : null;
export const SUPABASE_ACCESS_TOKEN_KEY = "exam-corrector.supabase-access-token";
