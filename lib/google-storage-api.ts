"use client";
import { z } from "zod";
import { authenticatedGet } from "./authenticated-api";
import { useAuthSession } from "@/components/auth-store";
import { restoreOrRenewSession } from "./session-coordinator";
const bytes = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const item = z.object({ id: z.string(), name: z.string(), bytes: bytes.nullable(), type: z.string(), modifiedAt: z.string().datetime({ offset: true }).nullable() });
const googleConnection = z.object({
  configured: z.boolean(), connected: z.boolean(), email: z.email(), connectedAt: z.string().datetime({ offset: true }).nullable(), problem: z.string().optional(),
});
const googleQuotaSnapshot = z.object({
  fetchedAt: z.string().datetime({ offset: true }),
  quota: z.object({ usedBytes: bytes, driveBytes: bytes.nullable(), limitBytes: bytes.nullable() }),
});
export const googleStorageSchema = googleConnection.extend({
  snapshot: googleQuotaSnapshot.extend({
    gmail: z.object({ partial: z.boolean(), items: z.array(item).max(50), nextCursor: z.string().max(6144).nullish() }), drive: z.object({ partial: z.boolean(), items: z.array(item).max(100), nextCursor: z.string().max(6144).nullish() }),
  }).nullable(),
}).refine(value => !value.snapshot || value.connected);
const googleStorageQuotaSchema = googleConnection.extend({ snapshot: googleQuotaSnapshot.nullable() })
  .refine(value => !value.snapshot || value.connected);
export type GoogleStorageQuota = z.infer<typeof googleStorageQuotaSchema>;
export function getGoogleStorageQuota() {
  return authenticatedGet("/api/v1/google-storage/quota", googleStorageQuotaSchema);
}
export type GoogleStorage = z.infer<typeof googleStorageSchema>;
export function getGoogleStorage() { return authenticatedGet("/api/v1/google-storage", googleStorageSchema, { deduplicate: true }); }
export function getGoogleTrash() { return authenticatedGet("/api/v1/google-storage/trash", googleStorageSchema); }
const activitySchema = z.object({
  entries: z.array(z.object({
    id: z.uuid(),
    source: z.enum(["gmail", "drive"]),
    action: z.enum(["trashed", "deleted"]),
    itemCount: z.number().int().nonnegative(),
    submittedCount: z.number().int().positive().nullish(),
    createdAt: z.string().datetime({ offset: true }),
  })),
  earlierTotals: z.array(z.object({
    source: z.enum(["gmail", "drive"]),
    action: z.enum(["trashed", "deleted"]),
    itemCount: z.number().int().nonnegative(),
  })).default([]),
  nextCursor: z.uuid().nullable(),
});
export type CleanupActivityPage = z.infer<typeof activitySchema>;
export function getCleanupActivity(before?: string) {
  return authenticatedGet(`/api/v1/google-storage/activity${before ? `/${before}` : ""}`, activitySchema);
}
export function getGooglePage(list: "active" | "trash", source: "gmail" | "drive", cursor: string) {
  const encoded = btoa(Array.from(new TextEncoder().encode(cursor), byte => String.fromCharCode(byte)).join(""))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return authenticatedGet(`/api/v1/google-storage/page/${list}/${source}`, googleStorageSchema, { googlePageCursor: encoded });
}
export async function changeGoogleStorage(action: "connect" | "disconnect", driveTrash = false, gmailTrash = false, gmailDelete = false): Promise<{ ok: boolean; message?: string }> {
  const original = useAuthSession.getState().session?.user.id;
  await restoreOrRenewSession();
  const session = useAuthSession.getState().session;
  if (!session || session.user.id !== original) return { ok: false, message: "Please sign in again." };
  try {
    const url = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");
    const response = await fetch(`${url}/api/v1/google-storage${action === "connect" ? "/start" : ""}`, {
      method: action === "connect" ? "POST" : "DELETE", credentials: "include", redirect: "error", cache: "no-store",
      headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
      ...(action === "connect" ? { body: JSON.stringify({ ...(driveTrash && { driveTrash: true }), ...(gmailTrash && { gmailTrash: true }), ...(gmailDelete && { gmailDelete: true }) }) } : {}), signal: AbortSignal.timeout(15000),
    });
    if (useAuthSession.getState().session?.accessToken !== session.accessToken) return { ok: false, message: "Your session changed. Try again." };
    if (action === "disconnect" && response.status === 204) return { ok: true };
    if (!response.ok) return { ok: false, message: response.status === 503 ? "Google storage connection is not configured yet." : response.status === 429 ? "Too many requests. Please wait before trying again." : "Could not update the Google connection. Try again." };
    const result = z.object({ url: z.url() }).parse(await response.json());
    const destination = new URL(result.url);
    if (destination.origin !== "https://accounts.google.com" || destination.pathname !== "/o/oauth2/v2/auth") throw new Error("Unexpected authorization destination");
    window.location.assign(destination.href);
    return { ok: true };
  } catch { return { ok: false, message: "Could not reach the Google connection service. Try again." }; }
}

const trashResponse = z.object({
  results: z.array(z.object({ id: z.string(), status: z.enum(["trashed", "deleted", "skipped", "unknown"]) })),
  activityRecorded: z.boolean().optional(),
});
export const cleanupActivityWarning = "Activity history could not be saved for part of this cleanup.";
export class TrashPermissionRequired extends Error {
  constructor(public readonly owner: string) { super("Google needs permission to move these items to Trash."); }
}
export async function requestTrashPermission(error: TrashPermissionRequired, permanentSource?: "drive" | "gmail") {
  if (useAuthSession.getState().session?.user.id !== error.owner) return { ok: false, message: "Your session changed. Try again." };
  if (permanentSource) return changeGoogleStorage("connect", permanentSource === "drive", false, permanentSource === "gmail");
  return changeGoogleStorage("connect", true, true);
}
export async function moveDriveItemsToTrash(ids: string[]) {
  return moveItemsToTrash(ids, "drive");
}
export async function moveItemsToTrash(ids: string[], source: "drive" | "gmail") {
  return updateTrashItems(ids, source, false);
}
export async function deleteItemsFromTrash(ids: string[], source: "drive" | "gmail") {
  return updateTrashItems(ids, source, true);
}
async function updateTrashItems(ids: string[], source: "drive" | "gmail", permanent: boolean) {
  const owner = useAuthSession.getState().session?.user.id;
  if (!owner) throw new Error("Sign in again to update Trash.");
  const operationId = crypto.randomUUID();
  const results: Array<{ id: string; status: "trashed" | "deleted" | "skipped" | "unknown" | "notSent" }> = [];
  let activityRecorded = true;
  const remaining = [...new Set(ids)];
  while (remaining.length > 0) {
    const batch = remaining.splice(0, 10);
    try {
      await restoreOrRenewSession();
      if (useAuthSession.getState().session?.user.id !== owner) throw new Error("Your session changed.");
      const outcome = await updateTrashBatch(batch, source, permanent, operationId);
      results.push(...outcome.results);
      if (outcome.activityRecorded === false) activityRecorded = false;
    } catch (error) {
      if (!results.length) throw error;
      results.push(...batch.map(id => ({ id, status: "unknown" as const })), ...remaining.map(id => ({ id, status: "notSent" as const })));
      break;
    }
  }
  return { results, activityRecorded };
}
async function updateTrashBatch(ids: string[], source: "drive" | "gmail", permanent: boolean, operationId: string) {
  const session = useAuthSession.getState().session;
  if (!session || session.expiresAt <= Date.now()) throw new Error("Your session expired. Sign in again to update Trash.");
  const api = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");
  const response = await fetch(`${api}/api/v1/google-storage/${source}/trash${permanent ? "/delete" : ""}`, {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ids, operationId }), signal: AbortSignal.timeout(25000),
  });
  if (response.status === 403) {
    const body = await response.json().catch(() => null);
    if (body?.error?.code === "TRASH_PERMISSION_REQUIRED") throw new TrashPermissionRequired(session.user.id);
  }
  if (!response.ok) throw new Error("The result could not be confirmed. Check Trash before trying again.");
  return trashResponse.parse(await response.json());
}
