import { expect, test } from './fixtures.js';

test.describe('mobile layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('keeps the settings trigger visible and tappable', async ({ authenticatedPage: page }) => {
    await expect(page.getByTestId('settings-dropdown-trigger')).toBeVisible();

    const layout = await page.evaluate(() => {
      const main = document.getElementById('main-content');
      const trigger = document.querySelector('[data-testid="settings-dropdown-trigger"]');
      const rect = trigger.getBoundingClientRect();
      const hit = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2
      );
      return {
        paddingTop: parseFloat(getComputedStyle(main).paddingTop),
        triggerTop: rect.top,
        triggerRight: rect.right,
        hitIsTrigger: hit === trigger || trigger.contains(hit),
        viewportWidth: window.innerWidth,
      };
    });

    expect(layout.paddingTop).toBeGreaterThanOrEqual(16);
    expect(layout.triggerTop).toBeGreaterThanOrEqual(16);
    expect(layout.triggerRight).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.hitIsTrigger).toBe(true);

    await page.getByTestId('settings-dropdown-trigger').click();
    await expect(page.getByTestId('settings-dropdown-menu')).toBeVisible();
    await expect(page.getByTestId('settings-menu-system')).toBeVisible();
  });
});
