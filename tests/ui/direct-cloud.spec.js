import { test, expect } from '@playwright/test';
test('cloud sends current masked input directly without a review dialog', async ({ page }) => {
  await page.route('**/src/ai.js', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('effectiveCloudModel.generateContent({ contents })', 'window.captureCloud({ contents })');
    await route.fulfill({ response, body });
  });
  await page.goto('/');
  const result = await page.evaluate(async () => {
    window.captureCloud = async payload => {
      window.sentPayload = payload;
      return { response: { text: () => 'Done', inferenceSource: 'IN_CLOUD' } };
    };
    const { runAI } = await import('/src/ai.js');
    return runAI({ prompt: 'Email me at sample@example.com', history: [{ role: 'user', text: 'Old private conversation' }], mode: 'ONLY_IN_CLOUD' });
  });
  expect(result.text).toBe('Done');
  const sent = await page.evaluate(() => JSON.stringify(window.sentPayload));
  expect(sent).not.toContain('sample@example.com');
  expect(sent).not.toContain('Old private conversation');
  await expect(page.getByRole('dialog', { name: 'Review cloud request' })).toHaveCount(0);
});
