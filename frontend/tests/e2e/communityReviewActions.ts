import { expect, type Locator, type Page } from '@playwright/test';

export async function returnToSubmissionQueue(page: Page) {
  const back = page.locator('.back-to-queue');
  if (await back.isVisible()) await back.click();
}

export async function openSubmission(page: Page, index = 0) {
  await returnToSubmissionQueue(page);
  const row = page.locator('.submission-row:visible').nth(index);
  const chooser = page.getByRole('combobox', { name: 'Review submission', exact: true });
  await expect(row.or(chooser)).toBeVisible();
  const detail = page.locator('.review-detail');
  await expect(detail).toBeHidden();

  if (await chooser.isVisible()) {
    await expect(chooser).toHaveValue('');
    await expect(chooser.locator('option[value=""]')).toHaveAttribute('disabled', '');
    await chooser.selectOption({ index: index + 1 });
  } else {
    await row.click();
  }
  await expect(detail).toBeVisible();
}

async function openDisclosure(summary: Locator) {
  await expect(summary).toBeVisible();
  if (!(await summary.evaluate(element => (element.parentElement as HTMLDetailsElement).open))) {
    await summary.click();
  }
}

export async function openQueueFilters(page: Page) {
  await returnToSubmissionQueue(page);
  await openDisclosure(page.locator('.queue-filters > summary'));
}

export async function openOtherDecisions(page: Page) {
  await openDisclosure(page.locator('.other-actions > summary'));
}
