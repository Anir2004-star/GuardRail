import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireAuthOrigin } from "../middleware/require-auth-origin.js";
import { beginStorage, callbackPath, completeStorage, disconnectStorage, readCleanupActivity, readStorage, readStorageQuota, storageCookie, trashItems } from "../services/google-storage.service.js";
import { z } from "zod";
import { GoogleAuthError } from "../auth/google-identity.js";

export const googleStorageRouter = Router();
googleStorageRouter.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const googleRequestLimit = () => rateLimit({ windowMs: 15 * 60000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false,
  handler: (_req, res) => { res.status(429).json({ error: { code: "TOO_MANY_REQUESTS", message: "Too many Google connection requests. Try again later." } }); },
});
const limit = googleRequestLimit();
const cookieOptions = { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax" as const, path: callbackPath };
googleStorageRouter.get("/callback", limit, async (req, res) => {
  // No bearer token or user ID in a redirect URL. State is single-use, expiring and browser-bound.
  const cookies = (req.headers.cookie ?? "").split(";").map(c => c.trim()).filter(c => c.startsWith(`${storageCookie}=`));
  const cookie = cookies.length === 1 ? cookies[0]!.slice(storageCookie.length + 1) : undefined;
  res.clearCookie(storageCookie, cookieOptions);
  let outcome = "failed";
  let page = "connections";
  try {
    const result = await completeStorage(req.query, cookie);
    outcome = result.outcome;
    if (result.upgrade) page = "cleanup";
  } catch {
    // Invalid or expired browser state uses the generic connection error.
  }
  res.set("Referrer-Policy", "no-referrer").redirect(303, `${env.FRONTEND_ORIGIN}/app/${page}?google=${outcome}`);
});
googleStorageRouter.get(["/activity", "/activity/:before"], googleRequestLimit(), requireAuth, async (req, res) => {
  const input = z.uuid().optional().safeParse(req.params.before);
  if (!input.success || Object.keys(req.query).length) throw new GoogleAuthError(400, "INVALID_PAGE", "Invalid activity page.");
  res.json(await readCleanupActivity(res.locals.authUser.id, input.data));
});
googleStorageRouter.get("/quota", googleRequestLimit(), requireAuth, async (req, res) => {
  if (Object.keys(req.query).length) throw new GoogleAuthError(400, "INVALID_REQUEST", "Query parameters are not supported.");
  res.json(await readStorageQuota(res.locals.authUser.id, res.locals.authUser.email));
});
googleStorageRouter.use(limit, requireAuth);
googleStorageRouter.use((req, _res, next) => {
  if (Object.keys(req.query).length) throw new GoogleAuthError(400, "INVALID_REQUEST", "Query parameters are not supported.");
  next();
});
googleStorageRouter.get("/", async (_req, res) => {
  res.json(await readStorage(res.locals.authUser.id, res.locals.authUser.email));
});
googleStorageRouter.get("/trash", async (_req, res) => {
  res.json(await readStorage(res.locals.authUser.id, res.locals.authUser.email, true));
});
googleStorageRouter.get("/page/:list/:source", async (req, res) => {
  const input = z.object({ list: z.enum(["active", "trash"]), source: z.enum(["gmail", "drive"]) }).safeParse(req.params);
  const cursor = req.headers["x-google-page-cursor"];
  if (!input.success || typeof cursor !== "string" || !/^[A-Za-z0-9_-]{1,8192}$/.test(cursor)) {
    throw new GoogleAuthError(400, "INVALID_PAGE", "Invalid Google page request.");
  }
  res.json(await readStorage(res.locals.authUser.id, res.locals.authUser.email, input.data.list === "trash", {
    source: input.data.source, cursor: Buffer.from(cursor, "base64url").toString("utf8"),
  }));
});
googleStorageRouter.post("/start", requireAuthOrigin, async (req, res) => {
  const input = z.object({ driveTrash: z.literal(true).optional(), gmailTrash: z.literal(true).optional(), gmailDelete: z.literal(true).optional() }).strict().safeParse(req.body);
  if (!input.success) throw new GoogleAuthError(400, "INVALID_REQUEST", "Invalid Google connection request.");
  const result = await beginStorage(res.locals.authUser.id, res.locals.authUser.email, input.data);
  res.cookie(storageCookie, result.state, { ...cookieOptions, maxAge: 300000 });
  res.json({ url: result.url });
});
googleStorageRouter.post("/drive/trash", requireAuthOrigin, async (req, res) => {
  res.json(await trashItems(res.locals.authUser.id, res.locals.authUser.email, req.body, "drive"));
});
googleStorageRouter.post("/gmail/trash", requireAuthOrigin, async (req, res) => {
  res.json(await trashItems(res.locals.authUser.id, res.locals.authUser.email, req.body, "gmail"));
});
googleStorageRouter.post("/:source/trash/delete", requireAuthOrigin, async (req, res) => {
  const source = z.enum(["drive", "gmail"]).safeParse(req.params.source);
  if (!source.success) throw new GoogleAuthError(400, "INVALID_REQUEST", "Choose Gmail or Drive Trash.");
  res.json(await trashItems(res.locals.authUser.id, res.locals.authUser.email, req.body, source.data, true));
});
googleStorageRouter.delete("/", requireAuthOrigin, async (_req, res) => {
  await disconnectStorage(res.locals.authUser.id);
  res.status(204).end();
});
