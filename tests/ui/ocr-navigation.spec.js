import { test, expect } from '@playwright/test';

test('first visit shows home; a new tab restores workspace; Home stays accessible on mobile', async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem('hybridnotes_tour_done', '1'));
  await page.goto('/');
  await expect(page.locator('#launch-workspace-btn')).toBeVisible();
  await page.locator('#launch-workspace-btn').click();
  const next = await context.newPage();
  await next.setViewportSize({ width: 390, height: 844 });
  await next.goto('/');
  await expect(next.locator('#chat-home-btn')).toBeVisible();
  await expect(next.locator('#note-content')).toBeVisible();
  expect(await next.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await next.screenshot({ path: 'test-results/mobile-composer.png' });
  await next.locator('#chat-home-btn').click();
  await expect(next.locator('#launch-workspace-btn')).toBeVisible();
});

test('failed local OCR automatically invokes AI and inserts only text', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hybridnotes_tour_done', '1'));
  await page.route('**/src/vision.js', route => route.fulfill({ contentType: 'application/javascript', body: 'export async function extractText() { throw new Error("missing traineddata"); }' }));
  await page.route('**/src/ai.js', async route => {
    const response = await route.fetch();
    let body = await response.text();
    body = body.replace('export async function runAI(', 'async function originalRunAI(');
    body += '\nexport async function runAI() { window.ocrAiCalls = (window.ocrAiCalls || 0) + 1; return { text: "Raft uses consensus", source: "on-device", ms: 10 }; }';
    await route.fulfill({ response, body });
  });
  await page.goto('/');
  await page.locator('#launch-workspace-btn').click();
  await page.locator('#attach-file-input').setInputFiles({ name: 'slide.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/FCQAAAAASUVORK5CYII=', 'base64') });
  await page.locator('#image-action-extract').click();
  await expect(page.locator('#ocr-preview-text')).toHaveValue('Raft uses consensus');
  expect(await page.evaluate(() => window.ocrAiCalls)).toBe(1);
  await page.locator('#ocr-preview-confirm').click();
  await expect(page.locator('#note-content')).toHaveValue('Raft uses consensus');
  await expect(page.locator('#attachment-preview')).toBeHidden();
});

 test('photo option attaches pixels without running OCR', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hybridnotes_tour_done', '1'));
  await page.route('**/src/vision.js', route => route.fulfill({ contentType: 'application/javascript', body: 'export async function extractText() { window.ocrWasCalled = true; throw new Error("unexpected OCR"); }' }));
  await page.goto('/');
  await page.locator('#launch-workspace-btn').click();
  await page.locator('#attach-file-input').setInputFiles({ name: 'diagram.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/FCQAAAAASUVORK5CYII=', 'base64') });
  await page.locator('#image-action-send').click();
  await expect(page.locator('#attachment-preview')).toBeVisible();
  await expect(page.locator('#note-content')).toHaveValue('');
  await expect(page.locator('#run-ai-btn')).toBeEnabled();
  expect(await page.evaluate(() => Boolean(window.ocrWasCalled))).toBe(false);
 });
