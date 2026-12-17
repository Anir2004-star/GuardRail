import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { before, after, test, mock } from 'node:test';
import { OAuth2Client } from 'google-auth-library';
const database = process.env.GUARDRAIL_REGISTRATION_TEST_DATABASE;
assert.equal(process.env.NODE_ENV, 'test'); assert.match(database ?? '', /^guardrail_registration_test_[a-f0-9]{16}$/);
assert.equal(new URL(process.env.DATABASE_URL).pathname, `/${database}`);
assert.notEqual(database, process.env.GUARDRAIL_DEVELOPMENT_DATABASE);
process.env.GOOGLE_CLIENT_ID = '123456-test.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'isolated-test-secret';
process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.GOOGLE_STORAGE_REDIRECT_URI = 'http://localhost:4000/api/v1/google-storage/callback';
const { app } = await import('../../dist/app.js');
const { prisma, disconnectDatabase } = await import('../../dist/config/database.js');
const { registerVerifiedUser } = await import('../helpers/verified-user.mjs');
const { createAccessToken } = await import('../../dist/auth/access-tokens.js');
const { STORAGE_SCOPES } = await import('../../dist/services/google-storage-policy.js');
let owner, other, token, otherToken, server, base, nonce, wrongEmail = false, block = null, entered = null, tokenBlock = null, tokenEntered = null;
const refresh = 'isolated-private-provider-refresh-token';
const gmailDelete = 'https://mail.google.com/';
const driveWrite = 'https://www.googleapis.com/auth/drive';
let exchangeScopes = STORAGE_SCOPES;
let refreshScopes = STORAGE_SCOPES;
const providerDeletes = [];
const realFetch = globalThis.fetch;
before(async () => {
  const create = () => registerVerifiedUser({ firstName: 'Cloud', lastName: 'Owner', email: `cloud-${randomUUID()}@example.invalid`, password: 'Cloud test!12345' });
  owner = await create(); other = await create();
  token = (await createAccessToken(owner.id)).accessToken; otherToken = (await createAccessToken(other.id)).accessToken;
  mock.method(OAuth2Client.prototype, 'getToken', async () => {
    if (tokenBlock) { tokenEntered(); await tokenBlock; }
    return { tokens: { id_token: 'test-id', refresh_token: refresh, scope: exchangeScopes.join(' ') } };
  });
  mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => ({ sub: 'test-google-owner', email_verified: true, email: wrongEmail ? other.email : owner.email, nonce }) }));
  mock.method(OAuth2Client.prototype, 'getAccessToken', async () => ({ token: 'isolated-provider-access-token' }));
  mock.method(OAuth2Client.prototype, 'getTokenInfo', async () => ({ scopes: refreshScopes }));
  mock.method(globalThis, 'fetch', async (url, options) => {
    if (!String(url).startsWith('https://')) return realFetch(url, options);
    assert.equal(options.headers.Authorization, 'Bearer isolated-provider-access-token');
    const target = new URL(url);
    if (options.method === 'POST' && target.pathname.endsWith('/moveMail/trash')) {
      return Response.json({ id: 'moveMail', labelIds: ['TRASH'] });
    }
    if (options.method === 'DELETE') {
      providerDeletes.push(target.pathname.split('/').at(-1));
      return new Response(null, { status: 204 });
    }
    if (target.searchParams.get('format') === 'minimal') {
      return Response.json({ labelIds: [target.pathname.endsWith('/trashMail') ? 'TRASH' : 'INBOX'] });
    }
    if (target.searchParams.get('fields') === 'ownedByMe,trashed,capabilities(canDelete)') {
      return Response.json({ ownedByMe: !target.pathname.endsWith('/otherDrive'), trashed: !target.pathname.endsWith('/activeDrive'), capabilities: { canDelete: true } });
    }
    if (String(url).includes('/about?')) {
      if (block) { entered?.(); await block; }
      return Response.json({ user: { emailAddress: owner.email }, storageQuota: { usage: '2048', usageInDrive: '1024', limit: '4096' } });
    }
    if (String(url).includes('/drive/v3/files?')) return Response.json({ files: [{ id: 'drive1', name: 'Real test document', mimeType: 'text/plain', size: '100', modifiedTime: '2026-11-15T01:00:00Z' }], nextPageToken: 'more' });
    if (String(url).includes('/messages?')) { assert.ok(!String(url).includes('q=')); return Response.json({ messages: [{ id: 'abc123' }] }); }
    assert.ok(String(url).includes('format=metadata')); assert.ok(!String(url).includes('format=full'));
    return Response.json({ id: 'abc123', sizeEstimate: 300, internalDate: '1760000000000', payload: { headers: [{ name: 'Subject', value: 'Actual message subject' }] } });
  });
  server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { mock.restoreAll(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await disconnectDatabase(); });
const headers = bearer => ({ Authorization: `Bearer ${bearer}`, Origin: process.env.FRONTEND_ORIGIN || 'http://localhost:3000', 'Content-Type': 'application/json' });
const read = bearer => realFetch(`${base}/api/v1/google-storage`, { headers: headers(bearer) });
async function start(permissions = {}) {
  const response = await realFetch(`${base}/api/v1/google-storage/start`, { method: 'POST', headers: headers(token), body: JSON.stringify(permissions) });
  assert.equal(response.status, 200);
  const { url } = await response.json(); const parsed = new URL(url); nonce = parsed.searchParams.get('nonce');
  assert.equal(parsed.origin, 'https://accounts.google.com'); assert.equal(parsed.searchParams.get('login_hint'), owner.email);
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(!url.includes('client_secret'));
  return { state: parsed.searchParams.get('state'), cookie: response.headers.get('set-cookie').split(';')[0], params: parsed.searchParams };
}
const callback = (attempt, cookie = attempt.cookie) => realFetch(`${base}/api/v1/google-storage/callback?state=${attempt.state}&code=test-code`, { headers: cookie ? { Cookie: cookie } : {}, redirect: 'manual' });
test('Google metadata requires authenticated owner and separate consent; no invented connection', async () => {
  assert.equal((await realFetch(`${base}/api/v1/google-storage`)).status, 401);
  const response = await read(token); assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { configured: true, connected: false, email: owner.email, connectedAt: null, snapshot: null });
  assert.equal((await realFetch(`${base}/api/v1/google-storage/start`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
});
test('browser-bound one-use callback rejects another email and replay', async () => {
  const attempt = await start();
  assert.match((await callback(attempt, '')).headers.get('location'), /google=failed$/);
  wrongEmail = true;
  assert.match((await callback(attempt)).headers.get('location'), /google=wrong-account$/);
  wrongEmail = false;
  assert.equal(await prisma.googleStorageConnection.count({ where: { userId: owner.id } }), 0);
  assert.match((await callback(attempt)).headers.get('location'), /google=failed$/);
});
test('real provider metadata and quota are scoped to owner and private credentials never returned', async () => {
  const attempt = await start(); assert.match((await callback(attempt)).headers.get('location'), /google=connected$/);
  const connection = await prisma.googleStorageConnection.findUnique({ where: { userId: owner.id } });
  assert.ok(!connection.refreshCipher.includes(refresh));
  const response = await read(token); const data = await response.json(); assert.equal(data.connected, true);
  assert.equal(data.snapshot.quota.usedBytes, 2048); assert.equal(data.snapshot.drive.items[0].name, 'Real test document');
  const quotaResponse = await realFetch(`${base}/api/v1/google-storage/quota`, { headers: headers(token) });
  assert.equal(quotaResponse.status, 200);
  const quotaOnly = (await quotaResponse.json()).snapshot;
  assert.deepEqual(quotaOnly.quota, data.snapshot.quota);
  assert.deepEqual(Object.keys(quotaOnly).sort(), ['fetchedAt', 'quota']);
  assert.equal(data.snapshot.drive.partial, true); assert.equal(data.snapshot.gmail.items[0].name, 'Actual message subject');
  assert.ok(!JSON.stringify(data).includes(refresh)); assert.ok(!JSON.stringify(data).includes('isolated-provider-access-token'));
  assert.equal((await (await read(otherToken)).json()).connected, false);
  await realFetch(`${base}/api/v1/google-storage`, { method: 'DELETE', headers: headers(otherToken) });
  assert.equal(await prisma.googleStorageConnection.count({ where: { userId: owner.id } }), 1);
});
test('Trash consent must grant full Gmail access on the saved authorization before reporting success', async () => {
  const requestPermission = () => start({ gmailDelete: true });
  const previous = await prisma.googleStorageConnection.findUniqueOrThrow({ where: { userId: owner.id } });
  const declined = await requestPermission();
  assert.ok(declined.params.get('scope').split(' ').includes(gmailDelete));
  assert.equal(declined.params.get('include_granted_scopes'), 'true');
  assert.match((await callback(declined)).headers.get('location'), /\/app\/cleanup\?google=permission-missing$/);
  exchangeScopes = [...STORAGE_SCOPES, gmailDelete];
  assert.match((await callback(await requestPermission())).headers.get('location'), /google=permission-not-saved$/);
  assert.equal((await prisma.googleStorageConnection.findUniqueOrThrow({ where: { userId: owner.id } })).refreshCipher, previous.refreshCipher);
  refreshScopes = [...exchangeScopes, driveWrite];
  assert.match((await callback(await requestPermission())).headers.get('location'), /\/app\/cleanup\?google=trash-access-granted$/);
  assert.deepEqual(providerDeletes, []);
});
test('permanent deletion requires authorization and only sends Google deletes for eligible Trash items', async () => {
  const deleteItems = (source, ids, requestHeaders = headers(token), operationId) => realFetch(`${base}/api/v1/google-storage/${source}/trash/delete`, {
    method: 'POST', headers: requestHeaders, body: JSON.stringify({ ids, operationId }),
  });
  refreshScopes = ['https://www.googleapis.com/auth/gmail.modify', driveWrite];
  assert.equal((await deleteItems('gmail', ['trashMail'])).status, 403);
  assert.equal((await deleteItems('drive', ['trashDrive'], headers(otherToken))).status, 403);
  assert.deepEqual(providerDeletes, []);
  refreshScopes = [...refreshScopes, gmailDelete];
  const gmail = await deleteItems('gmail', ['trashMail', 'activeMail']);
  assert.equal(gmail.status, 200);
  assert.deepEqual((await gmail.json()).results.map(item => item.status), ['deleted', 'skipped']);
  const driveOperation = randomUUID();
  const drive = await deleteItems('drive', ['trashDrive'], headers(token), driveOperation);
  assert.equal(drive.status, 200);
  assert.deepEqual((await drive.json()).results.map(item => item.status), ['deleted']);
  const driveNext = await deleteItems('drive', ['activeDrive', 'otherDrive'], headers(token), driveOperation);
  assert.equal(driveNext.status, 200);
  assert.deepEqual((await driveNext.json()).results.map(item => item.status), ['skipped', 'skipped']);
  assert.deepEqual(providerDeletes, ['trashMail', 'trashDrive']);
  const moved = await realFetch(`${base}/api/v1/google-storage/gmail/trash`, {
    method: 'POST', headers: headers(token), body: JSON.stringify({ ids: ['moveMail'], operationId: randomUUID() }),
  });
  assert.equal(moved.status, 200);
  assert.equal((await moved.json()).activityRecorded, true);
  const activity = `${base}/api/v1/google-storage/activity`;
  await prisma.googleCleanupActivity.create({ data: { userId: owner.id, source: 'gmail', action: 'deleted', itemCount: 4 } });
  assert.equal((await realFetch(activity)).status, 401);
  const ownerActivity = await (await realFetch(activity, { headers: headers(token) })).json();
  assert.equal(ownerActivity.nextCursor, null);
  assert.deepEqual(ownerActivity.entries.map(({ source, action, itemCount }) => ({ source, action, itemCount })), [
    { source: 'gmail', action: 'trashed', itemCount: 1 },
    { source: 'drive', action: 'deleted', itemCount: 1 },
  ]);
  assert.deepEqual(ownerActivity.earlierTotals, [{ source: 'gmail', action: 'deleted', itemCount: 5 }]);
  assert.equal(ownerActivity.entries.find(entry => entry.source === 'drive').submittedCount, 3);
  assert.deepEqual(await (await realFetch(activity, { headers: headers(otherToken) })).json(), { entries: [], earlierTotals: [], nextCursor: null });
  const otherAccountCursor = await realFetch(`${activity}/${ownerActivity.entries[0].id}`, { headers: headers(otherToken) });
  assert.equal(otherAccountCursor.status, 400);
  const older = await (await realFetch(`${activity}/${ownerActivity.entries[0].id}`, { headers: headers(token) })).json();
  assert.deepEqual(older.entries, ownerActivity.entries.slice(1));
});
test('disconnect during a read discards late metadata and clears pending authorization', async () => {
  let release; block = new Promise(resolve => { release = resolve; });
  const providerEntered = new Promise(resolve => { entered = resolve; });
  const pending = read(token);
  await providerEntered;
  await realFetch(`${base}/api/v1/google-storage`, { method: 'DELETE', headers: headers(token) });
  release(); block = null; entered = null;
  const data = await (await pending).json(); assert.equal(data.connected, false); assert.equal(data.snapshot, null);
  assert.equal(await prisma.googleStorageChallenge.count({ where: { userId: owner.id } }), 0);
});
test('disconnect cancels an OAuth callback already exchanging its code', async () => {
  const attempt = await start();
  let release; tokenBlock = new Promise(resolve => { release = resolve; });
  const exchangeEntered = new Promise(resolve => { tokenEntered = resolve; });
  const pending = callback(attempt);
  await exchangeEntered;
  await realFetch(`${base}/api/v1/google-storage`, { method: 'DELETE', headers: headers(token) });
  release(); tokenBlock = null; tokenEntered = null;
  assert.match((await pending).headers.get('location'), /google=failed$/);
  assert.equal(await prisma.googleStorageConnection.count({ where: { userId: owner.id } }), 0);
});
