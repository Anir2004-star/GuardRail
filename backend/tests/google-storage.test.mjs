import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seal, unseal, assertGoogleOwner, parseQuota } from '../dist/services/google-storage-policy.js';

test('provider secrets are authenticated encrypted and owner-bound', () => {
  process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
  const cipher = seal('private-refresh-token', 'owner-a');
  assert.ok(!cipher.includes('private-refresh-token'));
  assert.equal(unseal(cipher, 'owner-a'), 'private-refresh-token');
  assert.throws(() => unseal(cipher, 'owner-b'));
  assert.throws(() => unseal(cipher.slice(0, -3) + 'xyz', 'owner-a'));
});
test('only the registered verified Google identity can connect', () => {
  assert.doesNotThrow(() => assertGoogleOwner({ email: 'User@gmail.com', googleSubject: null }, { email: 'user@gmail.com', email_verified: true, sub: '123' }));
  for (const claims of [{ email: 'other@gmail.com', email_verified: true, sub: '123' }, { email: 'user@gmail.com', email_verified: false, sub: '123' }, { email: 'user@gmail.com', email_verified: true, sub: 'different' }]) {
    assert.throws(() => assertGoogleOwner({ email: 'user@gmail.com', googleSubject: '123' }, claims));
  }
});
test('quota preserves unknown limits and never invents a Gmail breakdown', () => {
  assert.deepEqual(parseQuota({ usage: '1200', usageInDrive: '700', limit: '1500' }), { usedBytes: 1200, driveBytes: 700, limitBytes: 1500 });
  assert.deepEqual(parseQuota({ usage: '1200' }), { usedBytes: 1200, driveBytes: null, limitBytes: null });
  assert.throws(() => parseQuota({ usage: '-1' }));
  assert.throws(() => parseQuota({ usage: '9007199254740992' }));
});
