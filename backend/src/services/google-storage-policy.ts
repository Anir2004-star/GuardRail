import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { GoogleAuthError } from "../auth/google-identity.js";

export const STORAGE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/drive.metadata.readonly", "https://www.googleapis.com/auth/gmail.metadata"];
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function key() {
  const value = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) throw new GoogleAuthError(503, "GOOGLE_STORAGE_UNAVAILABLE", "Google storage connection is not configured yet.");
  return Buffer.from(value, "hex");
}
export function seal(value: string, owner: string) {
  const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(`guardrail:google-storage:${owner}`));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}
export function unseal(value: string, owner: string) {
  const raw = Buffer.from(value, "base64url");
  if (raw.length < 29) throw new Error("Invalid provider credential");
  const cipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  cipher.setAAD(Buffer.from(`guardrail:google-storage:${owner}`)); cipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString("utf8");
}
export function assertGoogleOwner(user: { email: string; googleSubject: string | null }, claims: { email?: string; email_verified?: boolean; sub?: string }) {
  if (!claims.sub || claims.email_verified !== true || claims.email?.toLowerCase() !== user.email.toLowerCase() || (user.googleSubject && user.googleSubject !== claims.sub)) {
    throw new GoogleAuthError(403, "GOOGLE_ACCOUNT_MISMATCH", "Connect the same verified Google email registered with Guardrail.");
  }
}
const bytes = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER));
export function parseQuota(input: unknown) {
  const data = z.object({ usage: bytes, usageInDrive: bytes.optional(), limit: bytes.optional() }).parse(input);
  return { usedBytes: data.usage, driveBytes: data.usageInDrive ?? null, limitBytes: data.limit ?? null };
}
