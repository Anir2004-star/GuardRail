import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireAuthOrigin } from "../middleware/require-auth-origin.js";
import { beginStorage, callbackPath, completeStorage, disconnectStorage, readStorage, storageCookie } from "../services/google-storage.service.js";
import { GoogleAuthError } from "../auth/google-identity.js";

export const googleStorageRouter = Router();
googleStorageRouter.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const limit = rateLimit({ windowMs: 15 * 60000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false,
  handler: (_req, res) => { res.status(429).json({ error: { code: "TOO_MANY_REQUESTS", message: "Too many Google connection requests. Try again later." } }); },
});
const cookieOptions = { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax" as const, path: callbackPath };
googleStorageRouter.get("/callback", limit, async (req, res) => {
  // No bearer token or user ID in a redirect URL. State is single-use, expiring and browser-bound.
  const cookies = (req.headers.cookie ?? "").split(";").map(c => c.trim()).filter(c => c.startsWith(`${storageCookie}=`));
  const cookie = cookies.length === 1 ? cookies[0]!.slice(storageCookie.length + 1) : undefined;
  res.clearCookie(storageCookie, cookieOptions);
  let outcome = "failed";
  try { await completeStorage(req.query, cookie); outcome = "connected"; }
  catch (error) { if (error instanceof GoogleAuthError && error.code === "GOOGLE_ACCOUNT_MISMATCH") outcome = "wrong-account"; }
  res.set("Referrer-Policy", "no-referrer").redirect(303, `${env.FRONTEND_ORIGIN}/app/connections?google=${outcome}`);
});
googleStorageRouter.use(limit, requireAuth);
googleStorageRouter.use((req, _res, next) => {
  if (Object.keys(req.query).length) throw new GoogleAuthError(400, "INVALID_REQUEST", "Query parameters are not supported.");
  next();
});
googleStorageRouter.get("/", async (_req, res) => {
  res.json(await readStorage(res.locals.authUser.id, res.locals.authUser.email));
});
googleStorageRouter.post("/start", requireAuthOrigin, async (req, res) => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body) || Object.keys(req.body).length) throw new GoogleAuthError(400, "INVALID_REQUEST", "Send an empty JSON object.");
  const result = await beginStorage(res.locals.authUser.id, res.locals.authUser.email);
  res.cookie(storageCookie, result.state, { ...cookieOptions, maxAge: 300000 });
  res.json({ url: result.url });
});
googleStorageRouter.delete("/", requireAuthOrigin, async (_req, res) => {
  await disconnectStorage(res.locals.authUser.id);
  res.status(204).end();
});
