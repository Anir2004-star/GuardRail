import { test, expect } from '@playwright/test';
const user = { id: '71e23186-bc0e-4f4c-bdf5-ac0df68cf038', name: 'Actual Owner', firstName: 'Actual', middleName: null, lastName: 'Owner', email: 'actual@example.org', createdAt: '2026-11-01T12:00:00.000Z' };
test('account pages discard legacy sample data and display only owner/provider results', async ({ page, context, baseURL }) => {
  const headers = { 'Access-Control-Allow-Origin': new URL(baseURL!).origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Google-Page-Cursor', 'Access-Control-Allow-Methods': 'GET, POST, DELETE' };
  await context.addCookies([{ name: 'guardrail_refresh', value: 'A'.repeat(43), domain: 'localhost', path: '/api/v1/auth', httpOnly: true }]);
  await context.route('**/api/v1/auth/**', route => route.fulfill({ headers, json: new URL(route.request().url()).pathname.endsWith('/me') ? { user } : { user, accessToken: 'real-owner-access', tokenType: 'Bearer', expiresIn: 900 } }));
  let connected = false;
  let moreDriveItems = false;
  await context.route('**/api/v1/google-storage', route => route.fulfill(route.request().method() === 'OPTIONS' ? { status: 204, headers } : { headers, json: { configured: true, connected, email: user.email, connectedAt: connected ? '2026-11-15T01:00:00Z' : null, snapshot: connected ? { fetchedAt: '2026-11-15T01:01:00Z', quota: { usedBytes: 2048, driveBytes: 1024, limitBytes: 4096 }, gmail: { partial: true, items: [{ id: 'email1', name: 'Real provider subject', bytes: 123, type: 'Email', modifiedAt: null }] }, drive: { partial: moreDriveItems, nextCursor: moreDriveItems ? 'drive-next' : null, items: [{ id: 'file1', name: 'Tiny file.pdf', bytes: 200, type: 'application/pdf', modifiedAt: null }, { id: 'copy1', name: 'Tiny file (2).pdf', bytes: 200, type: 'application/pdf', modifiedAt: null }, { id: 'folder1', name: 'Old folder', bytes: null, type: 'application/vnd.google-apps.folder', modifiedAt: null }] } } : null } }));
  await page.addInitScript(() => localStorage.setItem('guardrail-frontend-demo-v1', JSON.stringify({ state: { profile: { name: 'Fake Sample', email: 'sample@example.com' }, items: [{ name: 'Secret fake file' }] }, version: 3 })));
  await page.goto('/app/dashboard');
  await expect(page.getByRole('heading', { name: 'Storage overview' })).toBeVisible();
  await expect(page.getByText('Google storage is not connected.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('12 GB');
  await expect(page.locator('main')).not.toContainText('Fake Sample');
  await expect(page.locator('main')).toContainText(user.email);
  await expect(page.getByRole('heading', { name: 'What would you like to organize or clean up?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Review with context' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent source updates' })).toBeVisible();
  connected = true;
  await page.getByRole('button', { name: 'Refresh account data' }).click();
  await expect(page.locator('main')).toContainText('2.0 KiB');
  await page.goto('/app/search');
  await expect(page.getByText('Real provider subject')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Secret fake file');
  await page.goto('/app/cleanup');
  await expect(page.getByRole('heading', { name: 'Suggested folders and labels' })).toBeVisible();
  await page.getByText('Other messages (1)', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Real provider subject', exact: true })).toBeVisible();
  await expect(page.getByText('Possible Drive copies (1 groups)', { exact: true })).toBeVisible();
  let submitted: string[] = [];
  await context.route('**/api/v1/google-storage/drive/trash', async route => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    submitted = route.request().postDataJSON().ids;
    await route.fulfill({ headers, json: { results: submitted.map(id => ({ id, status: 'trashed' })) } });
  });
  const copyRow = page.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: 'Tiny file (2).pdf (File)', exact: true }) });
  await expect(copyRow.getByRole('link', { name: 'Open in Google Drive' })).toHaveAttribute('href', 'https://drive.google.com/file/d/copy1/view');
  await page.getByRole('button', { name: 'Select all Drive items', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Move to Drive Trash (3)' })).toBeEnabled();
  await page.getByRole('button', { name: 'Clear Drive selection', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Move to Drive Trash (0)' })).toBeDisabled();
  await page.getByRole('button', { name: 'Select all in Existing Drive folders', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Old folder (Folder)' })).toBeChecked();
  await page.getByRole('button', { name: 'Select all in Tiny file.pdf copies', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Move to Drive Trash (3)' })).toBeEnabled();
  await page.getByRole('button', { name: 'Clear selection in Tiny file.pdf copies', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Old folder (Folder)' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Tiny file (2).pdf (File)' })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'Tiny file (2).pdf (File)' }).check();
  await expect(page.getByText('The selected folder’s contents will also move to Trash.')).toBeVisible();
  expect(submitted).toEqual([]);
  await page.getByRole('button', { name: 'Move to Drive Trash (2)' }).click();
  await expect(page.getByText('2 items moved to Drive Trash or already there.')).toBeVisible();
  expect(submitted).toEqual(['copy1', 'folder1']);
  const nextFiles = Array.from({ length: 11 }, (_, index) => ({ id: `additional${index}`, name: `Additional file ${index}.pdf`, bytes: index + 1, type: 'application/pdf', modifiedAt: null }));
  await context.route('**/api/v1/google-storage/page/active/drive', async route => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    expect(route.request().headers()['x-google-page-cursor']).toBe(Buffer.from('drive-next').toString('base64url'));
    await route.fulfill({ headers, json: { configured: true, connected: true, email: user.email, connectedAt: null, snapshot: {
      fetchedAt: '2026-11-15T01:01:00Z', quota: { usedBytes: 2048, driveBytes: 1024, limitBytes: 4096 },
      gmail: { partial: false, items: [] }, drive: { partial: false, items: nextFiles },
    } } });
  });
  const batchSizes: number[] = [];
  const batchOperations = new Set<string>();
  await context.route('**/api/v1/google-storage/drive/trash', async route => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    const { ids, operationId } = route.request().postDataJSON() as { ids: string[]; operationId: string };
    batchSizes.push(ids.length);
    batchOperations.add(operationId);
    await route.fulfill({ headers, json: { results: ids.map(id => ({ id, status: 'trashed' })) } });
  });
  moreDriveItems = true;
  await page.getByRole('button', { name: 'Refresh account data' }).click();
  await expect(page.getByRole('button', { name: /Load more (Gmail messages|Drive items)/ })).toHaveCount(0);
  await page.getByText('Suggested folders and Gmail labels are previews.', { exact: false }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('checkbox', { name: 'Additional file 10.pdf (File)' })).toBeVisible();
  await page.getByRole('button', { name: 'Select all in Documents', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Tiny file.pdf (File)', exact: true }).uncheck();
  await page.getByRole('button', { name: 'Move to Drive Trash (11)' }).click();
  await expect(page.getByText('11 items moved to Drive Trash or already there.')).toBeVisible();
  expect(batchSizes).toEqual([10, 1]);
  expect([...batchOperations]).toEqual([expect.stringMatching(/^[\da-f-]{36}$/i)]);
  let gmailSubmitted: string[] = [];
  await context.route('**/api/v1/google-storage/gmail/trash', async route => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    gmailSubmitted = route.request().postDataJSON().ids;
    await route.fulfill({ headers, json: { results: gmailSubmitted.map(id => ({ id, status: 'trashed' })) } });
  });
  await context.route('**/api/v1/google-storage/trash', async route => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    await route.fulfill({ headers, json: { configured: true, connected: true, email: user.email, connectedAt: null, snapshot: {
      fetchedAt: '2026-11-15T01:01:00Z', quota: { usedBytes: 2048, driveBytes: 1024, limitBytes: 4096 },
      gmail: { partial: false, items: [{ id: 'email1', name: 'Real provider subject', bytes: 123, type: 'Email', modifiedAt: null }] },
      drive: { partial: false, items: [] },
    } } });
  });
  await page.getByRole('button', { name: 'Select all in Other messages', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Real provider subject', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Clear selection in Other messages', exact: true }).click();
  await page.getByRole('button', { name: 'Select all Gmail messages', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Real provider subject', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Move Gmail selection to Trash (1)' }).click();
  await expect(page.getByText('1 moved to Gmail Trash.')).toBeVisible();
  expect(gmailSubmitted).toEqual(['email1']);
  await page.getByText('Trash', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Gmail Trash', exact: true })).toBeVisible();
  const mailTrash = page.getByRole('region', { name: 'Gmail Trash' });
  const trashMessage = mailTrash.getByRole('checkbox', { name: 'Real provider subject', exact: true });
  const deleteButton = mailTrash.getByRole('button', { name: 'Delete permanently' });
  await expect(trashMessage).toBeVisible();
  await expect(deleteButton).toBeDisabled();
  let deletedIds: string[] = [];
  let deletionAllowed = false;
  await context.route('**/api/v1/google-storage/gmail/trash/delete', async route => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    if (!deletionAllowed) {
      await route.fulfill({ status: 403, headers, json: { error: { code: 'TRASH_PERMISSION_REQUIRED' } } });
      return;
    }
    deletedIds = route.request().postDataJSON().ids;
    await route.fulfill({ headers, json: { results: deletedIds.map(id => ({ id, status: 'deleted' })) } });
  });
  await mailTrash.getByRole('button', { name: 'Select all Gmail Trash items', exact: true }).click();
  await expect(trashMessage).toBeChecked();
  await mailTrash.getByRole('button', { name: 'Clear Gmail Trash selection', exact: true }).click();
  await expect(trashMessage).not.toBeChecked();
  await mailTrash.getByRole('button', { name: 'Select all Gmail Trash items', exact: true }).click();
  page.once('dialog', dialog => dialog.dismiss());
  await deleteButton.click();
  expect(deletedIds).toEqual([]);
  page.once('dialog', dialog => dialog.accept());
  await deleteButton.click();
  await expect(mailTrash.getByRole('button', { name: 'Grant Gmail deletion permission' })).toBeVisible();
  await expect(trashMessage).toBeVisible();
  deletionAllowed = true;
  page.once('dialog', dialog => dialog.accept());
  await deleteButton.click();
  await expect(trashMessage).toHaveCount(0);
  await expect(mailTrash.getByRole('status')).toHaveCount(0);
  expect(deletedIds).toEqual(['email1']);
  await context.route('**/api/v1/google-storage/activity', route => route.fulfill({
    headers,
    json: {
      entries: [{ id: user.id, source: 'gmail', action: 'deleted', submittedCount: 1, itemCount: deletedIds.length, createdAt: '2026-12-16T05:00:00Z' }],
      earlierTotals: [{ source: 'drive', action: 'deleted', itemCount: 26 }],
      nextCursor: null,
    },
  }));
  await page.goto('/app/activity');
  await expect(page.getByRole('row', { name: /Permanent deletion Gmail 1 1/ })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByText('Earlier cleanup totals', { exact: true }).click();
  await expect(page.getByText('26 Google Drive items permanently deleted', { exact: true })).toBeVisible();
  await page.goto('/app/assistant');
  await expect(page.getByRole('heading', { name: 'AI Assistant', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Assistant scope' }).selectOption('gmail');
  await page.getByRole('button', { name: 'Review large items', exact: true }).click();
  await expect(page.locator('.assistant-history')).toContainText('Real provider subject');
  await expect(page.locator('.assistant-history')).not.toContainText('Fake Sample');
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page.locator('.assistant-message')).toHaveCount(0);
});
