import { test, expect } from './fixtures.js';

const seedAlarmPage = () => {
  localStorage.setItem('ha_url', 'http://localhost:8123');
  localStorage.setItem('ha_auth_method', 'token');
  localStorage.setItem('ha_token', 'test_token');
  localStorage.setItem('tunet_active_page', 'alarm');
  localStorage.setItem(
    'tunet_pages_config',
    JSON.stringify({ header: [], pages: ['home', 'alarm'], home: [], alarm: [] })
  );
  localStorage.setItem(
    'tunet_page_settings',
    JSON.stringify({ alarm: { type: 'alarm', label: 'Alarm', icon: 'Shield' } })
  );
  localStorage.setItem('tunet_card_settings', JSON.stringify({}));
};

test.describe('alarm page', () => {
  test.beforeEach(async ({ page, mockHAConnection }) => {
    await page.addInitScript(seedAlarmPage);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/#/page/alarm');
    await expect(page.getByTestId('alarm-status')).toBeVisible();
  });

  test('shows the panel state, its sensors and a camera', async ({ page }) => {
    await expect(page.getByTestId('alarm-status')).toContainText('Disarmed');
    await expect(page.getByTestId('alarm-sensor-binary_sensor.front_door')).toContainText(
      'Front Door'
    );
    await expect(page.getByTestId('alarm-camera-camera.entrance')).toBeVisible();
  });

  test('asks for the code before disarming', async ({ page }) => {
    await page.getByRole('button', { name: 'Disarm' }).click();
    await expect(page.getByLabel('Code')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('takes the start page from the page manager setting', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('tunet_start_page', 'alarm');
      localStorage.setItem('tunet_active_page', 'home');
    });
    await page.goto('/');
    await page.reload();
    await expect(page).toHaveURL(/#\/page\/alarm/);

    // A route left over from the previous session must not win over the start page.
    await page.goto('/#/page/home');
    await expect(page).toHaveURL(/#\/page\/alarm/);
  });
});
