import "dotenv/config";
import crypto from "node:crypto";
import path from "node:path";

const dataDir = path.resolve(process.env.DATA_DIR || "data");

function sessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) return process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === "production") {
    console.warn("[env] SESSION_SECRET is missing or shorter than 32 characters; using a random secret. Sessions will reset on restart.");
  }
  return crypto.randomBytes(32).toString("hex");
}

export const ENV = {
  port: Number(process.env.PORT || 3000),
  dataDir,
  databaseFile: path.join(dataDir, "exam-corrector.db"),
  uploadDir: path.join(dataDir, "uploads"),
  sessionSecret: sessionSecret(),
  geminiApiKey: process.env.GEMINI_API_KEY ?? "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
  geminiBaseUrl: process.env.GEMINI_BASE_URL || "",
  allowSignup: process.env.ALLOW_SIGNUP !== "false",
  secureCookies: process.env.SECURE_COOKIES === "true",
};
