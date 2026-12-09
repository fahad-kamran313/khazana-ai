import { expect, test } from '@playwright/test';

test('single-screen geospatial dashboard renders cleanly at 1440x900 in offline mode', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  // Wait for default curated site (PK001 Reko Diq) to load
  await expect(page.getByRole('heading', { name: /Reko Diq/i })).toBeVisible();
  await expect(page.getByTestId('health-indicator')).toBeVisible();
  await expect(page.getByTestId('pakistan-map')).toBeVisible();

  // Verify no out-of-scope 3D toggle or hardcoded model name
  await expect(page.getByRole('button', { name: /^3D$/i })).toHaveCount(0);

  // Switch through all 4 inspector tabs
  await page.getByTestId('tab-analysis').click();
  await expect(page.getByTestId('screening-disclaimer')).toContainText(
    'Screening Information Only — Not a Resource Estimate',
  );
  await expect(page.getByTestId('run-analysis-button')).toContainText('10 km');

  await page.getByTestId('tab-chat').click();
  await expect(page.getByText(/claude|gemini|gpt/i)).toHaveCount(0);
  await page.getByRole('button', { name: /Explain clay alteration/i }).click();
  await expect(page.getByText(/Cached Clay & Alteration Index/i)).toBeVisible();

  // Capture 1440x900 screenshot on Chat tab (matching Design Image 3 layout)
  await page.waitForTimeout(800);
  await page.screenshot({
    path: 'test-results/dashboard-1440x900-chat.png',
    fullPage: false,
  });

  await page.getByTestId('tab-brief').click();
  await expect(page.getByTestId('brief-preview')).toBeVisible();
  await expect(page.getByTestId('print-brief-button')).toBeVisible();
});
