import { randomBytes } from "node:crypto";
import { OAuth2Client, CodeChallengeMethod } from "google-auth-library";
import { z } from "zod";
import { prisma } from "../config/database.js";
import { env } from "../config/env.js";
import { googleClientId, GoogleAuthError } from "../auth/google-identity.js";
import { assertGoogleOwner, hash, parseQuota, seal, STORAGE_SCOPES, unseal } from "./google-storage-policy.js";

export const storageCookie = "guardrail_google_storage";
export const callbackPath = "/api/v1/google-storage/callback";
const unavailable = () => new GoogleAuthError(503, "GOOGLE_STORAGE_UNAVAILABLE", "Google storage is unavailable. Check the connection setup and try again.");
function oauth() {
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  const redirect = process.env.GOOGLE_STORAGE_REDIRECT_URI;
  if (!secret || !redirect) throw unavailable();
  const url = new URL(redirect);
  if (url.pathname !== callbackPath || url.search || url.hash || url.username || url.password ||
    (env.NODE_ENV === "production" ? url.protocol !== "https:" : !["http:", "https:"].includes(url.protocol))) throw unavailable();
  // Validate the encryption key before Google consent begins.
  seal("configuration-check", "configuration");
  return new OAuth2Client({ clientId: googleClientId(), clientSecret: secret, redirectUri: redirect, transporterOptions: { timeout: 5000, retry: false } });
}
export function storageConfigured() { try { oauth(); return true; } catch { return false; } }
const driveWriteScope = "https://www.googleapis.com/auth/drive";
const driveMetadataScope = "https://www.googleapis.com/auth/drive.metadata.readonly";
const gmailMetadataScope = "https://www.googleapis.com/auth/gmail.metadata";
const gmailWriteScope = "https://www.googleapis.com/auth/gmail.modify";
export async function beginStorage(userId: string, email: string, driveTrash = false, gmailTrash = false) {
  const client = oauth();
  const state = randomBytes(32).toString("base64url"); const nonce = randomBytes(32).toString("base64url");
  const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
  if (!codeChallenge) throw unavailable();
  await prisma.$transaction(async (tx) => {
    await tx.googleStorageChallenge.deleteMany({ where: { OR: [{ userId }, { expiresAt: { lt: new Date() } }] } });
    await tx.googleStorageChallenge.create({ data: { stateHash: hash(state), userId, verifierCipher: seal(codeVerifier, userId), nonceHash: hash(nonce), expiresAt: new Date(Date.now() + 300000) } });
  });
  const scopes = STORAGE_SCOPES.map(scope => {
    if (driveTrash && scope === driveMetadataScope) return driveWriteScope;
    if (gmailTrash && scope === gmailMetadataScope) return gmailWriteScope;
    return scope;
  });
  return { state, url: client.generateAuthUrl({ access_type: "offline", prompt: "consent", scope: scopes, state, nonce, login_hint: email, code_challenge: codeChallenge, code_challenge_method: CodeChallengeMethod.S256, include_granted_scopes: false }) };
}
export async function completeStorage(input: unknown, cookie: string | undefined) {
  const parsed = z.object({ state: z.string().regex(/^[A-Za-z0-9_-]{43}$/), code: z.string().min(1).max(4096) }).safeParse(input);
  if (!parsed.success || !cookie || cookie !== parsed.data.state) throw unavailable();
  const stateHash = hash(parsed.data.state);
  const challenge = await prisma.googleStorageChallenge.findUnique({ where: { stateHash } });
  if (!challenge || !challenge.verifierCipher || challenge.expiresAt <= new Date()) throw unavailable();
  // Claim once but retain a tombstone until commit, so disconnect can cancel an in-flight exchange.
  const consumed = await prisma.googleStorageChallenge.updateMany({ where: { stateHash, expiresAt: { gt: new Date() }, verifierCipher: { not: "" } }, data: { verifierCipher: "" } });
  if (consumed.count !== 1) throw unavailable();
  const user = await prisma.user.findUnique({ where: { id: challenge.userId } });
  if (!user || (!user.emailVerifiedAt && !user.emailVerificationExempt)) throw unavailable();
  const client = oauth();
  try {
    const { tokens } = await client.getToken({ code: parsed.data.code, codeVerifier: unseal(challenge.verifierCipher, user.id) });
    const granted = tokens.scope?.split(" ") || [];
    if (!tokens.id_token || !tokens.refresh_token || !STORAGE_SCOPES.filter(s => s.startsWith("https:")).every(s => granted.includes(s) || (s === driveMetadataScope && granted.includes(driveWriteScope)) || (s === gmailMetadataScope && granted.includes(gmailWriteScope)))) throw unavailable();
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: googleClientId() });
    const claims = ticket.getPayload();
    if (!claims || typeof claims.nonce !== "string" || hash(claims.nonce) !== challenge.nonceHash) throw unavailable();
    assertGoogleOwner(user, claims);
    const refreshCipher = seal(tokens.refresh_token, user.id);
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${user.id}::uuid FOR UPDATE`;
      const pending = await tx.googleStorageChallenge.findUnique({ where: { stateHash } });
      const currentUser = await tx.user.findUnique({ where: { id: user.id } });
      if (!pending || pending.verifierCipher !== "" || pending.expiresAt <= new Date() || !currentUser || (!currentUser.emailVerifiedAt && !currentUser.emailVerificationExempt)) throw unavailable();
      assertGoogleOwner(currentUser, claims);
      await tx.googleStorageConnection.upsert({ where: { userId: user.id },
        create: { userId: user.id, subject: claims.sub, email: currentUser.email, refreshCipher },
        update: { subject: claims.sub, email: currentUser.email, refreshCipher, connectedAt: new Date() },
      });
      await tx.googleStorageChallenge.delete({ where: { stateHash } });
    });
  } catch (error) {
    if (error instanceof GoogleAuthError && error.code === "GOOGLE_ACCOUNT_MISMATCH") throw error;
    throw unavailable(); // Never log OAuth library errors, codes or tokens.
  } finally {
    await prisma.googleStorageChallenge.deleteMany({ where: { stateHash } });
  }
}
export async function disconnectStorage(userId: string) {
  // Delete local authorization first; any concurrent read rechecks this row before returning.
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
    await tx.googleStorageConnection.deleteMany({ where: { userId } });
    await tx.googleStorageChallenge.deleteMany({ where: { userId } });
  });
}
const text = z.string().max(2048);
const numericBytes = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER));
const driveFileId = z.string().regex(/^[A-Za-z0-9_-]{1,256}$/);
export async function trashItems(userId: string, email: string, input: unknown, source: "drive" | "gmail") {
  const selection = z.object({ ids: z.array(driveFileId).min(1).max(10) }).strict().safeParse(input);
  if (!selection.success) throw new GoogleAuthError(400, "INVALID_TRASH_SELECTION", "Select between one and ten items.");
  const connection = await prisma.googleStorageConnection.findUnique({ where: { userId } });
  if (!connection || connection.email.toLowerCase() !== email.toLowerCase()) throw new GoogleAuthError(403, "TRASH_PERMISSION_REQUIRED", "Connect this Google account to manage items.");

  const client = oauth();
  let providerToken: string;
  try {
    client.setCredentials({ refresh_token: unseal(connection.refreshCipher, userId) });
    const { token } = await client.getAccessToken();
    if (!token) throw unavailable();
    providerToken = token;
    const info = await client.getTokenInfo(token);
    const scope = source === "drive" ? driveWriteScope : gmailWriteScope;
    if (!info.scopes.includes(scope)) throw new GoogleAuthError(403, "TRASH_PERMISSION_REQUIRED", "Enable Google trash access and try again.");
  } catch (error) {
    if (error instanceof GoogleAuthError) throw error;
    throw unavailable();
  }

  const headers = { Authorization: `Bearer ${providerToken}`, "Content-Type": "application/json" };
  const signal = AbortSignal.timeout(12000);
  const results = await Promise.all([...new Set(selection.data.ids)].map(async id => {
    if (source === "gmail") {
      try {
        const latest = await prisma.googleStorageConnection.findUnique({ where: { userId }, select: { refreshCipher: true } });
        if (latest?.refreshCipher !== connection.refreshCipher) return { id, status: "skipped" };
        const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}/trash?fields=id,labelIds`;
        const result = await fetch(url, { method: "POST", headers, signal, redirect: "error" });
        if (!result.ok) return { id, status: result.status < 500 && result.status !== 408 ? "skipped" : "unknown" };
        const body = z.object({ id: z.literal(id), labelIds: z.array(z.string()) }).safeParse(await result.json());
        return { id, status: body.success && body.data.labelIds.includes("TRASH") ? "trashed" : "unknown" };
      } catch { return { id, status: "unknown" }; }
    }
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`;
    try {
      const item = await fetch(`${url}?fields=ownedByMe,trashed,capabilities(canTrash)`, { headers, signal, redirect: "error" });
      if (!item.ok) return { id, status: "skipped" };
      const metadata = z.object({ ownedByMe: z.boolean(), trashed: z.boolean(), capabilities: z.object({ canTrash: z.boolean() }) }).parse(await item.json());
      if (!metadata.ownedByMe) return { id, status: "skipped" };
      if (metadata.trashed) return { id, status: "trashed" };
      if (!metadata.capabilities.canTrash) return { id, status: "skipped" };
      const latest = await prisma.googleStorageConnection.findUnique({ where: { userId }, select: { refreshCipher: true } });
      if (latest?.refreshCipher !== connection.refreshCipher) return { id, status: "skipped" };
      const result = await fetch(`${url}?fields=trashed`, { method: "PATCH", headers, body: JSON.stringify({ trashed: true }), signal, redirect: "error" });
      if (!result.ok) return { id, status: result.status < 500 && result.status !== 408 ? "skipped" : "unknown" };
      const body = z.object({ trashed: z.literal(true) }).safeParse(await result.json());
      return { id, status: body.success ? "trashed" : "unknown" };
    } catch { return { id, status: "unknown" }; }
  }));
  return { results };
}
export async function readStorage(userId: string, email: string, trash = false, page?: { source: "gmail" | "drive"; cursor: string }) {
  const connection = await prisma.googleStorageConnection.findUnique({ where: { userId } });
  const configured = storageConfigured();
  if (!connection || connection.email.toLowerCase() !== email.toLowerCase()) return { configured, connected: false, email, connectedAt: null, snapshot: null };
  const base = { configured, connected: true, email, connectedAt: connection.connectedAt };
  if (!configured) return { ...base, snapshot: null, problem: "Google connection setup is incomplete." };
  try {
    const client = oauth(); client.setCredentials({ refresh_token: unseal(connection.refreshCipher, userId) });
    const access = await client.getAccessToken(); if (!access.token) throw unavailable();
    const signal = AbortSignal.timeout(8000);
    const get = async (url: string) => {
      const response = await fetch(url, { headers: { Authorization: `Bearer ${access.token}` }, signal, redirect: "error" });
      if (!response.ok) throw unavailable(); return response.json() as Promise<unknown>;
    };
    const cursor = page ? `&pageToken=${encodeURIComponent(page.cursor)}` : "";
    const [aboutRaw, filesRaw, messagesRaw] = await Promise.all([
      get("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota"),
      page?.source === "gmail" ? {} : get(`https://www.googleapis.com/drive/v3/files?pageSize=100&q=trashed%3D${trash}&orderBy=modifiedTime%20desc&fields=nextPageToken,incompleteSearch,files(id,name,mimeType,size,modifiedTime)${cursor}`),
      page?.source === "drive" ? {} : get(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=50&includeSpamTrash=${trash}${trash ? "&labelIds=TRASH" : ""}${cursor}`),
    ]);
    const about = z.object({ user: z.object({ emailAddress: z.email() }), storageQuota: z.unknown() }).parse(aboutRaw);
    if (about.user.emailAddress.toLowerCase() !== email.toLowerCase()) throw unavailable();
    const drive = z.object({ nextPageToken: z.string().optional(), incompleteSearch: z.boolean().optional(), files: z.array(z.object({ id: text, name: text, mimeType: text, size: numericBytes.optional(), modifiedTime: z.string().datetime({ offset: true }).optional() })).max(100).default([]) }).parse(filesRaw);
    const messageList = z.object({ messages: z.array(z.object({ id: z.string().regex(/^[a-zA-Z0-9_-]+$/).max(128) })).max(50).default([]), nextPageToken: z.string().optional() }).parse(messagesRaw);
    const gmail: { id: string; name: string; bytes: number; modifiedAt: string | null; type: string }[] = [];
    // Bounded concurrent metadata reads. No raw bodies, snippets or attachment contents are requested.
    for (let i = 0; i < messageList.messages.length; i += 10) {
      const batch = await Promise.all(messageList.messages.slice(i, i + 10).map(async ({ id }) => {
        const raw = await get(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&fields=id,sizeEstimate,internalDate,payload(headers)`);
        const msg = z.object({ id: text, sizeEstimate: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), internalDate: z.string().regex(/^\d+$/).optional(), payload: z.object({ headers: z.array(z.object({ name: text, value: text })).max(100).optional() }).optional() }).parse(raw);
        const timestamp = msg.internalDate ? Number(msg.internalDate) : NaN;
        return { id: msg.id, name: msg.payload?.headers?.find(h => h.name.toLowerCase() === "subject")?.value || "(No subject)", bytes: msg.sizeEstimate, modifiedAt: Number.isFinite(timestamp) && timestamp <= 8640000000000000 ? new Date(timestamp).toISOString() : null, type: "Email" };
      })); gmail.push(...batch);
    }
    const stillConnected = await prisma.googleStorageConnection.findUnique({ where: { userId } });
    if (!stillConnected || stillConnected.refreshCipher !== connection.refreshCipher) return { configured, connected: false, email, connectedAt: null, snapshot: null };
    return { ...base, snapshot: { fetchedAt: new Date().toISOString(), quota: parseQuota(about.storageQuota),
      drive: { items: drive.files.map(f => ({ id: f.id, name: f.name, bytes: f.size ?? null, type: f.mimeType, modifiedAt: f.modifiedTime ?? null })), partial: !!drive.nextPageToken || !!drive.incompleteSearch, nextCursor: drive.nextPageToken ?? null },
      gmail: { items: gmail, partial: !!messageList.nextPageToken, nextCursor: messageList.nextPageToken ?? null },
    } };
  } catch { return { ...base, snapshot: null, problem: "Google data could not be read. Enable Gmail and Drive APIs, check permissions, or reconnect your account." }; }
}
