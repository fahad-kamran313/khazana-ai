import { expect, test } from '@playwright/test';

test('dashboard renders in offline mode and every inspector tab works', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  await expect(page.getByTestId('health-indicator')).toBeVisible();
  await expect(page.getByTestId('pakistan-map')).toBeVisible();
  await expect(page.getByTestId('filter-match-count')).toContainText('10/10');

  // Layers are drawn on every site and can be stacked
  await expect(page.getByTestId('layer-clay_alteration')).toBeChecked();
  await page.getByTestId('layer-terrain').check();
  await expect(page.getByTestId('map-layers-panel')).toContainText('2 on');
  const drawn = () =>
    page.evaluate(() => {
      const map = (window as unknown as { __khazanaMap?: { getStyle(): { layers: { id: string }[] } | undefined } }).__khazanaMap;
      return map?.getStyle()?.layers.filter((l) => l.id.startsWith('overlay:')).length ?? 0;
    });
  await expect.poll(drawn, { timeout: 45_000 }).toBe(18);

  // Select a site through search
  await page.getByLabel('Search mineral sites').fill('reko');
  await page.getByRole('option', { name: /Reko Diq/ }).click();
  await expect(page.getByRole('heading', { name: /Reko Diq/i })).toBeVisible();

  // No model names are hardcoded in the UI
  await expect(page.getByText(/claude|gemini|gpt/i)).toHaveCount(0);

  await page.getByTestId('tab-analysis').click();
  await expect(page.getByTestId('screening-disclaimer').first()).toContainText('Screening information only');
  await expect(page.getByTestId('run-analysis-button')).toContainText('10 km');
  await expect(page.getByTestId('analysis-results-card')).toBeVisible();
  await expect(page.getByTestId('radius-25')).toBeDisabled();

  await page.getByTestId('tab-chat').click();
  await expect(page.getByTestId('offline-chat-notice')).toContainText('AI geologist requires a live connection');

  await page.getByTestId('tab-brief').click();
  await expect(page.getByTestId('brief-preview')).toBeVisible();
  await expect(page.getByTestId('print-brief-button')).toBeVisible();

  // Site without coordinates exposes its localities
  await page.getByLabel('Search mineral sites').fill('muslim');
  await page.getByRole('option', { name: /Muslim Bagh/ }).click();
  await page.getByTestId('tab-details').click();
  await expect(page.getByTestId('location-not-available')).toBeVisible();
  await page.getByTestId('tab-analysis').click();
  await expect(page.getByTestId('analysis-target')).toHaveValue('MB001');

  await page.screenshot({ path: 'test-results/dashboard-1440x900.png', fullPage: false });
});
