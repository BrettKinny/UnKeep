import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const SETUP_TOKEN = 'playwright-setup-token-0000000001';
const CONTROL_URL = 'http://127.0.0.1:4174';
const NOTE_TITLE = 'Browser persistence';
const EDITED_TITLE = 'Browser persistence edited';
const EDITED_CONTENT = 'This edit must survive a full reload.';
const IMAGE_NAME = 'playwright-pixel.png';
const KEEP_IMPORT_TITLE = 'Google Keep image import';
const KEEP_IMPORT_IMAGE = 'keep-referenced-pixel.png';
const MODAL_DELETE_TITLE = 'Delete from expanded note';
const LINK_NOTE_TITLE = 'Launchable links';
const LINK_NOTE_URL = 'https://example.test/docs?from=unkeep#links';
const IMAGE_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6qAAAAABJRU5ErkJggg==',
  'base64',
);

/** The composer is either collapsed (a button) or expanded and autofocused on desktop. */
function composerReady(target: Page) {
  return target.getByRole('button', { name: 'Create a new note' })
    .or(target.getByLabel('Note content'));
}

/** Leave the composer expanded with the cursor in the content field. */
async function openComposer(target: Page) {
  const content = target.getByLabel('Note content');
  const create = target.getByRole('button', { name: 'Create a new note' });
  await expect(composerReady(target)).toBeVisible();
  if (await create.isVisible()) await create.click();
  // An empty composer stays expanded after focus leaves it; put the cursor back.
  await content.focus();
  await expect(content).toBeFocused();
}

/** Contents of every note in the local IndexedDB working copy. */
async function storedNoteContents(target: Page): Promise<string[]> {
  return target.evaluate(async () => {
    const contents: string[] = [];
    for (const info of await indexedDB.databases()) {
      if (!info.name?.startsWith('unkeep-vault-')) continue;
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        const request = indexedDB.open(info.name!);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const notes: Array<{ content?: string }> = await new Promise((resolve, reject) => {
        const request = db.transaction('notes').objectStore('notes').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      contents.push(...notes.map(note => note.content ?? ''));
    }
    return contents;
  });
}

interface RecoveryKitV2Fixture {
  version: 2;
  instanceId: string;
  recoveryKey: string;
  masterKeyEnvelope: {
    version: 1;
    algorithm: 'AES-GCM';
    keyId: string;
    iv: string;
    ciphertext: string;
  };
}

async function createLegacyRecoveryKit(kit: RecoveryKitV2Fixture): Promise<string> {
  const recoveryKeyBytes = Buffer.from(kit.recoveryKey, 'base64');
  const recoveryKey = await crypto.subtle.importKey(
    'raw',
    recoveryKeyBytes,
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );
  const masterKey = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: Buffer.from(kit.masterKeyEnvelope.iv, 'base64'),
      additionalData: new TextEncoder().encode(
        `unkeep:1:recovery-master-key:${kit.instanceId}:${kit.masterKeyEnvelope.keyId}`,
      ),
      tagLength: 128,
    },
    recoveryKey,
    Buffer.from(kit.masterKeyEnvelope.ciphertext, 'base64'),
  );
  const legacyRecoveryKeyBytes = crypto.getRandomValues(new Uint8Array(32));
  const legacyRecoveryKey = await crypto.subtle.importKey(
    'raw',
    legacyRecoveryKeyBytes,
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const keyId = 'legacy-e2e-recovery';
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: new TextEncoder().encode(`unkeep:1:recovery-master-key:${keyId}`),
      tagLength: 128,
    },
    legacyRecoveryKey,
    masterKey,
  );
  return JSON.stringify({
    version: 1,
    recoveryKey: Buffer.from(legacyRecoveryKeyBytes).toString('base64'),
    masterKeyEnvelope: {
      version: 1,
      algorithm: 'AES-GCM',
      keyId,
      iv: Buffer.from(iv).toString('base64'),
      ciphertext: Buffer.from(ciphertext).toString('base64'),
    },
  });
}

test.describe.serial('UnKeep browser vault', () => {
  let context: BrowserContext;
  let page: Page;
  let recoveryKit: RecoveryKitV2Fixture;

  test.beforeAll(async ({ browser, baseURL }) => {
    context = await browser.newContext({
      baseURL,
      acceptDownloads: true,
      permissions: ['clipboard-read', 'clipboard-write'],
      viewport: { width: 1280, height: 900 },
    });
    page = await context.newPage();
  });

  test.afterAll(async () => {
    await context.close();
  });

  async function relayStatus(): Promise<{ initialized: boolean; instanceId: string }> {
    const response = await page.request.get('/api/v1/status');
    expect(response.ok()).toBe(true);
    return response.json() as Promise<{ initialized: boolean }>;
  }

  test('keeps the relay unclaimed while the first device downloads and confirms its recovery kit', async () => {
    await page.goto('/');
    await expect(page.getByLabel('Sync server')).toHaveValue('http://127.0.0.1:4173');
    await expect.poll(async () => (await relayStatus()).initialized).toBe(false);

    await page.getByRole('button', { name: 'Connect' }).click();
    await page.getByLabel('Setup token').fill(SETUP_TOKEN);
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('heading', { name: 'Save your recovery kit' })).toBeVisible();
    const initialize = page.getByRole('button', { name: 'Initialize and open UnKeep' });
    await expect(initialize).toBeDisabled();
    await expect.poll(async () => (await relayStatus()).initialized).toBe(false);

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download recovery kit' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('unkeep-recovery-kit.json');
    const downloadPath = await download.path();
    expect(downloadPath).not.toBeNull();
    recoveryKit = JSON.parse(
      await readFile(downloadPath as string, 'utf8'),
    ) as RecoveryKitV2Fixture;
    expect(recoveryKit).toMatchObject({
      version: 2,
      instanceId: (await relayStatus()).instanceId,
    });
    expect(recoveryKit.recoveryKey).toEqual(expect.any(String));
    expect(recoveryKit.masterKeyEnvelope).toEqual(expect.any(Object));

    await expect(page.getByRole('checkbox', { name: 'I saved it somewhere safe' })).toBeChecked();
    await expect(initialize).toBeEnabled();
    await expect.poll(async () => (await relayStatus()).initialized).toBe(false);

    await initialize.click();
    await expect(composerReady(page)).toBeVisible();
    await expect.poll(async () => (await relayStatus()).initialized).toBe(true);
  });

  test('warns before associating a legacy kit and cancellation persists no access', async ({ browser }) => {
    const legacyKit = await createLegacyRecoveryKit(recoveryKit);
    const recoveryContext = await browser.newContext({ baseURL: page.url() });
    const recoveryPage = await recoveryContext.newPage();
    try {
      await recoveryPage.goto('/');
      await recoveryPage.getByRole('button', { name: 'Connect' }).click();
      await recoveryPage.locator('input[type="file"]').setInputFiles({
        name: 'legacy-recovery-kit.json',
        mimeType: 'application/json',
        buffer: Buffer.from(legacyKit),
      });
      await expect(recoveryPage.getByRole('heading', { name: 'Legacy recovery kit' })).toBeVisible();
      await recoveryPage.getByRole('button', { name: 'Cancel' }).click();
      await recoveryPage.reload();
      await expect(recoveryPage.getByRole('button', { name: 'Connect' })).toBeVisible();

      await recoveryPage.getByRole('button', { name: 'Connect' }).click();
      await recoveryPage.locator('input[type="file"]').setInputFiles({
        name: 'legacy-recovery-kit.json',
        mimeType: 'application/json',
        buffer: Buffer.from(legacyKit),
      });
      await recoveryPage.getByRole('button', { name: 'Associate kit with this relay' }).click();
      await recoveryPage.getByLabel('Operator recovery token').fill('playwright-recovery-token-00000001');
      await recoveryPage.getByRole('button', { name: 'Recover access' }).click();
      await expect(composerReady(recoveryPage)).toBeVisible();
    } finally {
      await recoveryContext.close();
    }
  });

  test('persists a created and edited note across a full reload', async () => {
    await openComposer(page);
    await page.getByLabel('Note title').fill(NOTE_TITLE);
    await page.getByLabel('Note content').fill('Created through the public browser interface.');
    await page.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('button', { name: `Edit note: ${NOTE_TITLE}` }).click();
    const editor = page.getByRole('dialog', { name: 'Edit note' });
    // Notes open in preview mode; clicking the body switches to editing.
    await expect(editor.getByLabel('Note title')).toHaveCount(0);
    await expect(editor.getByRole('heading', { name: NOTE_TITLE })).toBeVisible();
    await expect(editor.getByLabel('Add attachment')).toHaveCount(0);
    await expect(editor.getByRole('button', { name: 'Convert to checklist' })).toHaveCount(0);

    // Drag-selecting preview text to copy it must not switch to editing.
    const body = editor.getByText('Created through the public browser interface.', { exact: true });
    const box = await body.boundingBox();
    if (!box) throw new Error('preview body has no bounding box');
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).not.toBe('');
    await expect(editor.getByLabel('Note content')).toHaveCount(0);

    // Keyboard users reach editing through an explicit button.
    const editTextButton = editor.getByRole('button', { name: 'Edit text', exact: true });
    await editTextButton.focus();
    await expect(editTextButton).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(editor.getByLabel('Note content')).toBeFocused();
    await editor.getByRole('button', { name: 'Preview Markdown' }).click();

    await body.click();
    await expect(editor.getByLabel('Note content')).toBeFocused();
    await editor.getByLabel('Note title').fill(EDITED_TITLE);
    await editor.getByLabel('Note content').fill(EDITED_CONTENT);
    await editor.getByRole('button', { name: 'Close' }).click();

    // The editor deliberately debounces writes for 500 ms.
    await page.waitForTimeout(650);
    await expect(page.getByRole('button', { name: `Edit note: ${EDITED_TITLE}` })).toBeVisible();
    await expect(page.getByText(EDITED_CONTENT, { exact: true })).toBeVisible();

    await page.reload();
    await expect(composerReady(page)).toBeVisible();
    await expect(page.getByRole('button', { name: `Edit note: ${EDITED_TITLE}` })).toBeVisible();
    await expect(page.getByText(EDITED_CONTENT, { exact: true })).toBeVisible();
  });

  test('opens notes in preview, enters editing on title click, and launches note links from cards, the editor, and Markdown preview', async () => {
    await context.route('https://example.test/**', route => route.fulfill({
      contentType: 'text/html',
      body: '<title>External link target</title>',
    }));

    await openComposer(page);
    await page.getByLabel('Note title').fill(LINK_NOTE_TITLE);
    await page.getByLabel('Note content').fill(LINK_NOTE_URL);
    await page.getByRole('button', { name: 'Close' }).click();

    const editTarget = page.getByRole('button', { name: `Edit note: ${LINK_NOTE_TITLE}` });
    const card = editTarget.locator('..');
    const cardLink = card.getByRole('link', { name: LINK_NOTE_URL });
    const cardPopupPromise = page.waitForEvent('popup');
    await cardLink.click();
    const cardPopup = await cardPopupPromise;
    await expect(cardPopup).toHaveURL(LINK_NOTE_URL);
    await cardPopup.close();
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toHaveCount(0);

    await editTarget.click({ position: { x: 8, y: 8 } });
    const editor = page.getByRole('dialog', { name: 'Edit note' });
    await expect(editor.getByLabel('Note content')).toHaveCount(0);
    const previewLink = editor.getByRole('link', { name: LINK_NOTE_URL });
    await expect(previewLink).toBeVisible();
    const previewPopupPromise = page.waitForEvent('popup');
    await previewLink.click();
    const previewPopup = await previewPopupPromise;
    await expect(previewPopup).toHaveURL(LINK_NOTE_URL);
    await previewPopup.close();
    // Following a link inside the preview must not switch the note to editing.
    await expect(editor.getByLabel('Note content')).toHaveCount(0);

    // Clicking the title switches to editing and focuses the title field.
    await editor.getByRole('button', { name: LINK_NOTE_TITLE, exact: true }).click();
    await expect(editor.getByLabel('Note title')).toBeFocused();
    await expect(editor.getByLabel('Note content')).toHaveValue(LINK_NOTE_URL);
    const editorLink = editor.getByRole('link', { name: LINK_NOTE_URL });
    const editorPopupPromise = page.waitForEvent('popup');
    await editorLink.click();
    const editorPopup = await editorPopupPromise;
    await expect(editorPopup).toHaveURL(LINK_NOTE_URL);
    await editorPopup.close();

    await editor.getByRole('button', { name: 'Preview Markdown' }).click();
    await expect(editor.getByLabel('Note content')).toHaveCount(0);
    await expect(editor.getByRole('link', { name: LINK_NOTE_URL })).toBeVisible();
    await editor.getByRole('button', { name: 'Back to editing' }).click();
    await expect(editor.getByLabel('Note content')).toHaveValue(LINK_NOTE_URL);

    await editor.getByRole('button', { name: 'Convert to checklist' }).click();
    await expect(editor.getByRole('link', { name: LINK_NOTE_URL })).toBeVisible();
    await editor.getByRole('button', { name: 'Preview checklist' }).click();
    await expect(editor.getByRole('link', { name: LINK_NOTE_URL })).toBeVisible();
    await editor.getByRole('button', { name: 'Close' }).click();
  });

  test('refreshes the open editor after converting changed checklist items to text', async () => {
    await openComposer(page);
    await page.getByLabel('Note title').fill('Checklist editor snapshot');
    await page.getByLabel('Note content').fill('Original checklist item');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Edit note: Checklist editor snapshot', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Edit note' });
    await editor.getByText('Original checklist item', { exact: true }).click();
    await editor.getByRole('button', { name: 'Convert to checklist' }).click();
    await editor.getByLabel('Checklist item', { exact: true }).fill('Changed checklist text');
    await editor.getByRole('button', { name: 'Convert to text' }).click();
    await expect(editor.getByLabel('Note content')).toHaveValue('☐ Changed checklist text');
    await editor.getByRole('button', { name: 'Close' }).click();
  });

  test('preserves saved text when a second tab pins an older snapshot', async () => {
    const title = 'Shared tab edit protection';
    const valuableText = 'This text was saved by the first tab and must not be overwritten.';
    await openComposer(page);
    await page.getByLabel('Note title').fill(title);
    await page.getByLabel('Note content').fill('Original text before the second tab opened.');
    await page.getByRole('button', { name: 'Close' }).click();
    const second = await context.newPage();
    try {
      await second.goto('/');
      const secondCard = second.getByRole('button', { name: `Edit note: ${title}`, exact: true }).locator('..');
      await expect(secondCard).toBeVisible();

      await page.getByRole('button', { name: `Edit note: ${title}`, exact: true }).click();
      const editor = page.getByRole('dialog', { name: 'Edit note' });
      await editor.getByText('Original text before the second tab opened.', { exact: true }).click();
      const saved = page.waitForResponse(response => response.request().method() === 'PUT'
        && /\/api\/v1\/notes\//.test(response.url()) && response.ok());
      await editor.getByLabel('Note content').fill(valuableText);
      await editor.getByRole('button', { name: 'Close' }).click();
      await saved;

      // Exercise the public lifecycle wake-up, including acknowledgement of
      // the shared cursor, before the second tab submits its stale action.
      const firstPull = page.waitForResponse(response => response.url().includes('/api/v1/changes?'));
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await firstPull;
      await expect(page.locator('[role="status"][title="Synced"]')).toBeVisible();
      const secondPull = second.waitForResponse(response => response.url().includes('/api/v1/changes?'));
      await second.evaluate(() => window.dispatchEvent(new Event('online')));
      await secondPull;
      await expect(second.locator('[role="status"][title="Synced"]')).toBeVisible();

      await secondCard.hover();
      await secondCard.getByRole('button', { name: 'Pin', exact: true }).click();
      const finalPull = second.waitForResponse(response => response.url().includes('/api/v1/changes?'));
      await second.evaluate(() => window.dispatchEvent(new Event('online')));
      await finalPull;
      await expect(second.locator('[role="status"][title="Synced"]')).toBeVisible();

      await page.reload();
      // A conflict copy is acceptable; silently discarding saved text is not.
      await expect(page.getByText(valuableText, { exact: true })).toBeVisible();
    } finally {
      await second.close();
    }
  });

  test('moves a note through the recoverable Trash view and restores it', async () => {
    const editButton = page.getByRole('button', { name: `Edit note: ${EDITED_TITLE}` });
    const card = editButton.locator('..');
    await card.hover();
    await card.getByRole('button', { name: 'Move to Trash' }).click();
    await expect(editButton).toHaveCount(0);

    await page.getByRole('button', { name: 'Open UnKeep menu' }).click();
    await page.getByRole('menuitem', { name: 'Trash' }).click();
    await expect(page.getByRole('heading', { name: 'Trash' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Select note' })).toBeVisible();
    const trashedOpenButton = page.getByRole('button', { name: `View trashed note: ${EDITED_TITLE}` });
    const trashedCard = trashedOpenButton.locator('..');
    await trashedOpenButton.click({ position: { x: 8, y: 8 } });
    const trashedDialog = page.getByRole('dialog', { name: 'View trashed note' });
    await expect(trashedDialog).toBeVisible();
    await expect(trashedDialog.getByRole('heading', { name: EDITED_TITLE })).toBeVisible();
    await trashedDialog.getByRole('heading', { name: EDITED_TITLE }).click();
    await trashedDialog.getByText(EDITED_CONTENT, { exact: true }).click();
    await expect(trashedDialog.getByLabel('Note title')).toHaveCount(0);
    await expect(trashedDialog.getByLabel('Note content')).toHaveCount(0);
    await expect(trashedDialog.getByRole('button', { name: 'Preview Markdown' })).toHaveCount(0);
    await trashedDialog.getByRole('button', { name: 'Close' }).click();
    await expect(trashedDialog).toBeHidden();
    await trashedCard.getByRole('button', { name: 'Restore note' }).click();
    await expect(page.getByText('Trash is empty')).toBeVisible();

    await page.getByRole('button', { name: 'Back to notes' }).click();
    await expect(page.getByRole('button', { name: `Edit note: ${EDITED_TITLE}` })).toBeVisible();
    const staleUndo = page.getByRole('button', { name: 'Undo' });
    if (await staleUndo.count()) {
      await staleUndo.last().click();
      await expect(staleUndo).toHaveCount(0);
    }
  });

  test('moves and restores a note from the expanded editor', async () => {
    await openComposer(page);
    await page.getByLabel('Note title').fill(MODAL_DELETE_TITLE);
    await page.getByRole('button', { name: 'Close' }).click();

    const card = page.getByRole('button', { name: `Edit note: ${MODAL_DELETE_TITLE}` });
    await expect(card).toBeVisible();
    await card.click({ position: { x: 8, y: 8 } });

    const editor = page.getByRole('dialog', { name: 'Edit note' });
    await editor.getByRole('button', { name: 'Move to Trash' }).click();
    await expect(editor).not.toBeVisible();
    await expect(card).toHaveCount(0);
    const movedToast = page.getByText('Moved to Trash', { exact: true }).last().locator('..');
    await expect(movedToast).toBeVisible();

    await movedToast.getByRole('button', { name: 'Undo' }).click();
    await expect(card).toBeVisible();
  });

  test('keeps an attached image visible after reload', async () => {
    await page.getByRole('button', { name: `Edit note: ${EDITED_TITLE}` }).click();
    const editor = page.getByRole('dialog', { name: 'Edit note' });
    await editor.getByRole('button', { name: 'Back to editing' }).click();
    await editor.getByLabel('Add attachment').setInputFiles({
      name: IMAGE_NAME,
      mimeType: 'image/png',
      buffer: IMAGE_BYTES,
    });

    const editorImage = editor.getByRole('img', { name: IMAGE_NAME });
    await expect(editorImage).toBeVisible();
    await expect.poll(() => editorImage.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    await editor.getByRole('button', { name: 'Close' }).click();

    await expect(page.getByRole('img', { name: IMAGE_NAME })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: `Edit note: ${EDITED_TITLE}` })).toBeVisible();
    const reloadedImage = page.getByRole('img', { name: IMAGE_NAME });
    await expect(reloadedImage).toBeVisible();
    await expect.poll(() => reloadedImage.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  });

  test('imports a Google Keep note with its referenced image and reloads the decoded bytes', async () => {
    await page.getByRole('button', { name: 'Open UnKeep menu' }).click();
    await page.getByRole('menuitem', { name: 'Import notes…' }).click();
    const importer = page.getByRole('dialog', { name: 'Import notes' });
    await importer.locator('#keep-import-files').setInputFiles([
      {
        name: 'keep-image-note.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({
          title: KEEP_IMPORT_TITLE,
          textContent: 'Imported with referenced media.',
          attachments: [{ filePath: KEEP_IMPORT_IMAGE, mimetype: 'image/png' }],
        })),
      },
      {
        name: KEEP_IMPORT_IMAGE,
        mimeType: 'image/png',
        buffer: IMAGE_BYTES,
      },
    ]);
    await expect(importer.getByText('Ready to import from Google Keep.')).toBeVisible();
    await importer.getByRole('button', { name: 'Import 1 notes' }).click();
    await expect(importer.getByText('Imported 1 notes!')).toBeVisible();
    await importer.getByRole('button', { name: 'Done' }).click();

    await expect(page.getByRole('button', { name: `Edit note: ${KEEP_IMPORT_TITLE}` })).toBeVisible();
    const importedImage = page.getByRole('img', { name: KEEP_IMPORT_IMAGE });
    await expect(importedImage).toBeVisible();
    await expect.poll(() => importedImage.evaluate(
      (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
    )).toBe(true);

    await page.reload();
    await expect(page.getByRole('button', { name: `Edit note: ${KEEP_IMPORT_TITLE}` })).toBeVisible();
    const reloadedImage = page.getByRole('img', { name: KEEP_IMPORT_IMAGE });
    await expect(reloadedImage).toBeVisible();
    await expect.poll(() => reloadedImage.evaluate(
      (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
    )).toBe(true);
  });

  test('cold-starts the installed app and local vault while the relay is unavailable', async ({ request, baseURL }) => {
    await expect.poll(async () => page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return Boolean(registration.active && navigator.serviceWorker.controller);
    }), { timeout: 10_000 }).toBe(true);

    const pauseResponse = await request.post(`${CONTROL_URL}/pause`);
    expect(pauseResponse.ok()).toBe(true);
    await page.close();
    await context.setOffline(true);
    try {
      page = await context.newPage();
      const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
      expect(response?.fromServiceWorker()).toBe(true);
      expect(await page.evaluate(() => navigator.onLine)).toBe(false);
      await expect.poll(() => page.evaluate(async () => {
        try {
          await fetch('/api/v1/status');
          return false;
        } catch {
          return true;
        }
      })).toBe(true);
      await expect(composerReady(page)).toBeVisible();
      await expect(page.getByRole('button', { name: `Edit note: ${EDITED_TITLE}` })).toBeVisible();
      await expect(page.getByRole('img', { name: IMAGE_NAME })).toBeVisible();
    } finally {
      await context.setOffline(false);
      const resumeResponse = await request.post(`${CONTROL_URL}/resume`);
      expect(resumeResponse.ok()).toBe(true);
      await expect.poll(async () => {
        try {
          return (await request.get(`${baseURL}/api/v1/status`)).ok();
        } catch {
          return false;
        }
      }).toBe(true);
    }

    await page.reload();
    await expect(page.getByRole('button', { name: `Edit note: ${EDITED_TITLE}` })).toBeVisible();
  });

  test('durably saves a received Quick Send snapshot', async () => {
    await page.getByRole('button', { name: `Edit note: ${EDITED_TITLE}` }).click();
    const editor = page.getByRole('dialog', { name: 'Edit note' });
    await editor.getByRole('button', { name: 'Share note' }).click();
    await editor.getByRole('menuitem', {
      name: 'Copy unencrypted Quick Send link',
    }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('/recv#');
    const quickSendUrl = await page.evaluate(() => navigator.clipboard.readText());
    await editor.getByRole('button', { name: 'Close' }).click();

    await page.goto(quickSendUrl);
    await expect(page.getByRole('heading', { name: EDITED_TITLE })).toBeVisible();
    await expect(page.getByText(EDITED_CONTENT, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Save to UnKeep' }).click();
    await expect(page.getByText('Saved!', { exact: true })).toBeVisible();

    await page.goto('/');
    const savedCards = page.getByRole('button', { name: `Edit note: ${EDITED_TITLE}` });
    await expect(savedCards).toHaveCount(2);
    await page.reload();
    await expect(savedCards).toHaveCount(2);
  });


  test('drives the note grid from the keyboard', async () => {
    await page.goto('/');
    await expect(composerReady(page)).toBeVisible();
    const shortcutsDialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    const cards = page.locator('[data-note-id]');
    const active = page.locator('[data-note-id].outline-2');
    const noteCount = await cards.count();
    expect(noteCount).toBeGreaterThan(1);

    // The composer holds the cursor on load, so arrows would type into it.
    // Escape leaves it and hands the keyboard to the grid.
    await expect(page.getByLabel('Note content')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Create a new note' })).toBeVisible();

    // `?` opens the help, Escape closes it; the app menu offers it too.
    await page.keyboard.press('?');
    await expect(shortcutsDialog).toBeVisible();
    await expect(shortcutsDialog.getByText('Move the selected note to Trash')).toBeVisible();
    await expect(shortcutsDialog.getByText('Create a new list')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(shortcutsDialog).toBeHidden();
    await page.getByRole('button', { name: 'Open UnKeep menu' }).click();
    await page.getByRole('menuitem', { name: /Keyboard shortcuts/ }).click();
    await expect(shortcutsDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(shortcutsDialog).toBeHidden();

    // `/` focuses search, and typing there must not trigger shortcuts.
    await page.keyboard.press('/');
    await expect(page.getByLabel('Search notes')).toBeFocused();
    await page.keyboard.type('n?');
    await expect(shortcutsDialog).toBeHidden();
    await expect(page.getByLabel('Search notes')).toHaveValue('n?');
    await page.getByLabel('Search notes').fill('');
    await page.keyboard.press('Escape');

    // Arrows move the selection; vim keys deliberately do not.
    await page.keyboard.press('ArrowDown');
    await expect(active).toHaveCount(1);
    const firstActive = await active.getAttribute('data-note-id') as string;
    await page.keyboard.press('ArrowRight');
    await expect(active).not.toHaveAttribute('data-note-id', firstActive);
    await page.keyboard.press('ArrowLeft');
    await expect(active).toHaveAttribute('data-note-id', firstActive);
    await page.keyboard.press('j');
    await page.keyboard.press('k');
    await expect(active).toHaveAttribute('data-note-id', firstActive);

    // Keys are inert while the app menu is open, and Escape only closes the menu.
    await page.getByRole('button', { name: 'Open UnKeep menu' }).click();
    await page.keyboard.press('Delete');
    await expect(cards).toHaveCount(noteCount);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(active).toHaveAttribute('data-note-id', firstActive);

    // Enter on a focused control keeps its native activation.
    await expect(page.getByRole('button', { name: 'Open UnKeep menu' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();

    // Arrow keys carry real focus to the selected card, so Enter opens it.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await expect(active).toHaveAttribute('data-note-id', firstActive);
    await expect(active.getByRole('button', { name: /^Edit note:/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toBeHidden();

    // Delete moves the selected note to Trash and Undo brings it back.
    await page.keyboard.press('Delete');
    await expect(cards).toHaveCount(noteCount - 1);
    await page.getByRole('button', { name: 'Undo' }).last().click();
    await expect(cards).toHaveCount(noteCount);

    // In Trash, the keyboard can browse and view but never delete.
    await page.locator(`[data-note-id="${firstActive}"]`).hover();
    await page.locator(`[data-note-id="${firstActive}"]`).getByRole('button', { name: 'Move to Trash' }).click();
    await expect(cards).toHaveCount(noteCount - 1);
    await page.getByRole('button', { name: 'Open UnKeep menu' }).click();
    await page.getByRole('menuitem', { name: 'Trash' }).click();
    await expect(page.getByRole('heading', { name: 'Trash' })).toBeVisible();
    await expect(page.getByRole('menu')).toBeHidden();
    // Arrow selection measures rendered cards, so wait for the trashed card first.
    await expect(cards).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await expect(active).toHaveAttribute('data-note-id', firstActive);
    await page.keyboard.press('Delete');
    await page.keyboard.press('Backspace');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(cards).toHaveCount(1);
    await page.getByRole('button', { name: 'Restore note' }).click();
    await expect(page.getByText('Trash is empty')).toBeVisible();

    // `n` returns to notes with the composer ready for typing.
    await page.keyboard.press('n');
    await expect(page.getByLabel('Note content')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(cards).toHaveCount(noteCount);
  });

  test('opens with the cursor in the composer; Ctrl+Enter saves and keeps it ready', async () => {
    await page.goto('/');
    const content = page.getByLabel('Note content');
    await expect(content).toBeFocused();

    const first = 'Pasted straight after opening the app';
    await page.keyboard.insertText(first);
    await page.keyboard.press('Control+Enter');
    await expect(page.getByText(first, { exact: true })).toBeVisible();
    // The composer stays open, empty and focused for the next paste.
    await expect(content).toBeFocused();
    await expect(content).toHaveValue('');

    const second = 'Second paste without touching the mouse';
    await page.keyboard.insertText(second);
    await page.keyboard.press('Control+Enter');
    await expect(page.getByText(second, { exact: true })).toBeVisible();

    // Closing the window right after saving must not lose either note. The save
    // is not debounced, so it lands in the IndexedDB working copy within a few
    // milliseconds; wait for that (not a timer) before the reload.
    await expect.poll(() => storedNoteContents(page)).toContain(second);
    await page.reload();
    await expect(page.getByText(first, { exact: true })).toBeVisible();
    await expect(page.getByText(second, { exact: true })).toBeVisible();
    await expect(page.getByLabel('Note content')).toBeFocused();
  });

  test('converts a text draft into a checklist from the composer toolbar', async () => {
    await page.goto('/');
    await expect(composerReady(page)).toBeVisible();
    if (await page.getByLabel('Note content').isVisible()) {
      await page.keyboard.press('Escape');
    }
    await expect(page.getByRole('button', { name: 'Create a new note' })).toBeVisible();

    const items = page.getByLabel('List item', { exact: true });
    // Toggling a text draft into a list keeps the draft open, one item per non-blank line.
    await page.getByRole('button', { name: 'Create a new note' }).click();
    await page.getByLabel('Note content').fill('Pack charger\n\nBook taxi');
    await page.getByRole('button', { name: 'Show checkboxes' }).click();
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toHaveValue('Pack charger');
    await expect(items.nth(1)).toHaveValue('Book taxi');
    await expect(items.first()).toBeFocused();
    await page.getByRole('button', { name: 'Hide checkboxes' }).click();
    await expect(page.getByLabel('Note content')).toHaveValue('Pack charger\nBook taxi');
    await expect(page.getByLabel('Note content')).toBeFocused();
    await page.getByLabel('Note content').fill('');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Create a new note' })).toBeVisible();
  });

  test('starts a new list with the l keyboard shortcut', async () => {
    await page.goto('/');
    await expect(composerReady(page)).toBeVisible();
    if (await page.getByLabel('Note content').isVisible()) {
      await page.keyboard.press('Escape');
    }
    await expect(page.getByRole('button', { name: 'Create a new note' })).toBeVisible();
    await page.keyboard.press('l');

    const items = page.getByLabel('List item', { exact: true });
    await expect(items).toHaveCount(1);
    await expect(items.first()).toBeFocused();
    const item = 'Shortcut checklist item';
    await page.keyboard.insertText(item);
    await page.keyboard.press('Control+Enter');
    const card = page.getByRole('button', { name: `Edit note: ${item}`, exact: true }).locator('..');
    await expect(card).toBeVisible();
    await expect(card.locator('ul li')).toHaveCount(1);
    await expect(card.locator('ul li').first()).toContainText(item);
    // Ctrl+Enter keeps the composer in list mode, ready for the next list.
    await expect(items).toHaveCount(1);
    await expect(items.first()).toBeFocused();
    await expect(items.first()).toHaveValue('');

    // A list draft with only a title still saves as a checklist.
    const listTitle = 'Title-only list';
    await page.getByLabel('Note title').fill(listTitle);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByLabel('List item', { exact: true })).toHaveCount(0);
    // The card is short enough that its action row covers the centre; click the title.
    await page.getByRole('button', { name: `Edit note: ${listTitle}`, exact: true }).click({ position: { x: 24, y: 16 } });
    await expect(page.getByRole('button', { name: 'Edit checklist' })).toHaveCount(1);
    await page.keyboard.press('Escape');
  });

  test('pastes clipboard screenshots in the composer, note editor, and main grid', async () => {
    const pastePng = async (name: string) => {
      await page.evaluate(
        ({ bytes, fileName }) => {
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(new File([new Uint8Array(bytes)], fileName, { type: 'image/png' }));
          const target = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : document.body;
          target.dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: dataTransfer,
            bubbles: true,
            cancelable: true,
          }));
        },
        { bytes: [...IMAGE_BYTES], fileName: name },
      );
    };

    await page.goto('/');
    await openComposer(page);

    // 1. Paste a screenshot into the new-note composer, preview it, and save with a title.
    const composerTitle = 'Composer clipboard screenshot';
    await pastePng('composer-shot.png');
    await expect(page.getByRole('img', { name: 'composer-shot.png' })).toBeVisible();
    await page.getByLabel('Note title').fill(composerTitle);
    await page.keyboard.press('Control+Enter');
    await expect(page.getByRole('button', { name: `Edit note: ${composerTitle}` })).toBeVisible();
    const composerCardImg = page.getByRole('img', { name: 'composer-shot.png' });
    await expect(composerCardImg).toBeVisible();
    await expect.poll(() => composerCardImg.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

    // 2. Open the note and paste a second screenshot directly into NoteEditor.
    await page.getByRole('button', { name: `Edit note: ${composerTitle}` }).click();
    const editor = page.getByRole('dialog', { name: 'Edit note' });
    await expect(editor).toBeVisible();
    await pastePng('editor-shot.png');
    const editorImg = editor.getByRole('img', { name: 'editor-shot.png' });
    await expect(editorImg).toBeVisible();
    await expect.poll(() => editorImg.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await editor.getByRole('button', { name: 'Close' }).click();
    await expect(editor).toBeHidden();

    // 3. Leave the composer and paste a screenshot onto the main grid to create a new note.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await pastePng('grid-shot.png');
    const gridImg = page.getByRole('img', { name: 'grid-shot.png' });
    await expect(gridImg).toBeVisible();
    await expect.poll(() => gridImg.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

    // All three pasted screenshots must survive a full reload.
    await page.reload();
    for (const fileName of ['composer-shot.png', 'editor-shot.png', 'grid-shot.png']) {
      const reloaded = page.getByRole('img', { name: fileName });
      await expect(reloaded).toBeVisible();
      await expect.poll(() => reloaded.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    }
  });

  test('attaches an arbitrary file from the new-note composer and keeps it after reload', async () => {
    const title = 'Composer file attachment';
    const fileName = 'playwright-report.txt';
    const fileContents = 'Attachment chosen from the new-note composer.';

    await page.goto('/');
    await openComposer(page);
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.getByTitle('Add attachment').click();
    await (await fileChooserPromise).setFiles({
      name: fileName,
      mimeType: 'text/plain',
      buffer: Buffer.from(fileContents),
    });
    const pendingChip = page.getByText(fileName, { exact: true });
    await expect(pendingChip).toBeVisible();

    await page.getByLabel('Note title').fill(title);
    await page.getByRole('button', { name: 'Close' }).click();
    const editButton = page.getByRole('button', { name: `Edit note: ${title}`, exact: true });
    await expect(editButton).toBeVisible();
    const card = editButton.locator('..');
    const cardChip = card.getByText(fileName, { exact: true });
    await expect(cardChip).toBeVisible();

    const attachmentLink = card.getByRole('link', { name: new RegExp(fileName.replace('.', '\\.')) });
    const downloadPromise = page.waitForEvent('download');
    await attachmentLink.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(fileName);
    const downloadPath = await download.path();
    expect(downloadPath).not.toBeNull();
    expect(await readFile(downloadPath as string, 'utf8')).toBe(fileContents);

    await page.reload();
    await expect(editButton).toBeVisible();
    await expect(card.getByText(fileName, { exact: true })).toBeVisible();
  });
});
