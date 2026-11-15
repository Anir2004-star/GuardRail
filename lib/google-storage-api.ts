"use client";
import { z } from "zod";
import { authenticatedGet } from "./authenticated-api";
import { useAuthSession } from "@/components/auth-store";
import { restoreOrRenewSession } from "./session-coordinator";
const bytes = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const item = z.object({ id: z.string(), name: z.string(), bytes: bytes.nullable(), type: z.string(), modifiedAt: z.string().datetime({ offset: true }).nullable() });
export const googleStorageSchema = z.object({
  configured: z.boolean(), connected: z.boolean(), email: z.email(), connectedAt: z.string().datetime({ offset: true }).nullable(), problem: z.string().optional(),
  snapshot: z.object({ fetchedAt: z.string().datetime({ offset: true }), quota: z.object({ usedBytes: bytes, driveBytes: bytes.nullable(), limitBytes: bytes.nullable() }),
    gmail: z.object({ partial: z.boolean(), items: z.array(item).max(50) }), drive: z.object({ partial: z.boolean(), items: z.array(item).max(100) }),
  }).nullable(),
}).refine(value => !value.snapshot || value.connected);
export type GoogleStorage = z.infer<typeof googleStorageSchema>;
export function getGoogleStorage() { return authenticatedGet("/api/v1/google-storage", googleStorageSchema, { deduplicate: true }); }
export async function changeGoogleStorage(action: "connect" | "disconnect"): Promise<{ ok: boolean; message?: string }> {
  const original = useAuthSession.getState().session?.user.id;
  await restoreOrRenewSession();
  const session = useAuthSession.getState().session;
  if (!session || session.user.id !== original) return { ok: false, message: "Please sign in again." };
  try {
    const url = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");
    const response = await fetch(`${url}/api/v1/google-storage${action === "connect" ? "/start" : ""}`, {
      method: action === "connect" ? "POST" : "DELETE", credentials: "include", redirect: "error", cache: "no-store",
      headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
      ...(action === "connect" ? { body: "{}" } : {}), signal: AbortSignal.timeout(15000),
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
