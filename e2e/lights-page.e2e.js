import { test, expect } from './fixtures.js';

const seedLightsPage = () => {
  localStorage.setItem('ha_url', 'http://localhost:8123');
  localStorage.setItem('ha_auth_method', 'token');
  localStorage.setItem('ha_token', 'test_token');
  localStorage.setItem('tunet_active_page', 'lights');
  localStorage.setItem(
    'tunet_pages_config',
    JSON.stringify({ header: [], pages: ['home', 'lights'], home: [], lights: [] })
  );
  localStorage.setItem(
    'tunet_page_settings',
    JSON.stringify({
      lights: {
        type: 'lights',
        label: 'Lights',
        icon: 'Lightbulb',
        lightsView: 'gallery',
        lightsSort: 'name-az',
      },
    })
  );
  localStorage.setItem('tunet_card_settings', JSON.stringify({}));
};

test.describe('lights page', () => {
  test.beforeEach(async ({ page, mockHAConnection }) => {
    await page.addInitScript(seedLightsPage);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/#/page/lights');
    await expect(page.getByText('Bedroom Light', { exact: true })).toBeVisible();
  });

  test('opens the full light controls when a lamp is tapped', async ({ page }) => {
    await page
      .locator('[data-lights-tile="light.bedroom"]')
      .click({ position: { x: 220, y: 60 } });
    await expect(page.getByRole('heading', { name: /Bedroom Light/i })).toBeVisible();
    await expect(page.getByText('Brightness', { exact: false }).first()).toBeVisible();
  });

  test('includes virtual switches and scenes', async ({ page }) => {
    await expect(page.locator('[data-lights-tile="input_boolean.movie_mode"]')).toBeVisible();
    await expect(page.locator('[data-lights-tile="scene.movie_night"]')).toBeVisible();
    await expect(page.locator('[data-lights-tile="scene.movie_night"]')).toContainText('Scene');
  });

  test('includes MQTT switches from zigbee2mqtt', async ({ page }) => {
    const tile = page.locator('[data-lights-tile="switch.julgran_vardagsrum"]');
    await expect(tile).toBeVisible();
    await expect(tile).toContainText('Julgran Vardagsrum');

    await tile.getByRole('button', { name: /Julgran Vardagsrum: On/i }).click();

    await expect(tile.getByRole('button', { name: /Julgran Vardagsrum: Off/i })).toBeVisible();
    const calls = await page.evaluate(() => window.__e2eServiceCalls || []);
    expect(calls).toContainEqual({
      domain: 'switch',
      service: 'toggle',
      service_data: { entity_id: 'switch.julgran_vardagsrum' },
    });
  });

  test('places a switch in the room it is assigned to', async ({ page }) => {
    await page.getByRole('button', { name: 'Room view' }).click();

    const room = page.getByRole('button', { name: /^Vardagsrum/ });
    await expect(room).toBeVisible();

    await room.click();
    await expect(page.locator('[data-lights-tile="switch.julgran_vardagsrum"]')).toBeVisible();
  });

  test('keeps the last device reachable in the customize panel on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 520 });
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('button', { name: /Customize devices/i }).click();

    const dialog = page.getByRole('dialog', { name: /Customize/i });
    await expect(dialog).toBeVisible();

    // The panel must fit inside the visible viewport; a taller panel pushes its
    // own scroll bottom off-screen and the last rows become unreachable.
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize();
    expect(box.height).toBeLessThanOrEqual(viewport.height + 1);

    const lastDevice = dialog.getByRole('switch').last();
    await lastDevice.scrollIntoViewIfNeeded();
    await expect(lastDevice).toBeInViewport();
    await lastDevice.click();
    await expect(lastDevice).toHaveAttribute('aria-checked', 'false');
  });

  test('customize panel lets you pick icon and illustration', async ({ page }) => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('button', { name: /Customize devices/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Customize devices', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Appearance' }).first().click();
    await expect(page.getByText('Icon', { exact: true })).toBeVisible();
    await expect(page.getByText('Illustration', { exact: true })).toBeVisible();

    await page.locator('button[title="Choose image"]').first().click();
    await expect(page.locator('button[title="Pendant"]')).toBeVisible();
  });

  test('group lamps use the same amber accent as single lamps', async ({ page }) => {
    const group = page.locator('[data-lights-tile="light.hall_group"]');
    await expect(
      group.getByRole('button', { name: /Hall Group.*Open controls/i }).locator('svg')
    ).toHaveCSS('color', 'rgb(246, 166, 35)');
    await expect(group.getByRole('button', { name: /Hall Group: Off/i })).toHaveCSS(
      'color',
      'rgb(246, 166, 35)'
    );

    const whiteOnlyGroup = page.locator('[data-lights-tile="light.white_group"]');
    await expect(
      whiteOnlyGroup.getByRole('button', { name: /White Group.*Open controls/i }).locator('svg')
    ).toHaveCSS('color', 'rgb(246, 166, 35)');
    await expect(whiteOnlyGroup.getByRole('button', { name: /White Group: Off/i })).toHaveCSS(
      'color',
      'rgb(246, 166, 35)'
    );

    // A group whose member lamp is blue must still use the standard amber.
    const colouredGroup = page.locator('[data-lights-tile="light.colour_group"]');
    await expect(
      colouredGroup.getByRole('button', { name: /Colour Group.*Open controls/i }).locator('svg')
    ).toHaveCSS('color', 'rgb(246, 166, 35)');
    await expect(
      colouredGroup.getByRole('button', { name: /Colour Group: Off/i })
    ).toHaveCSS('color', 'rgb(246, 166, 35)');

    await page.getByRole('button', { name: 'Compact view' }).click();
    await expect(
      colouredGroup.getByRole('button', { name: /Colour Group: Off/i })
    ).toHaveCSS('color', 'rgb(246, 166, 35)');
  });

  test('group lamps can be toggled like a single lamp', async ({ page }) => {
    const group = page.locator('[data-lights-tile="light.hall_group"]');
    await group.getByRole('button', { name: /Hall Group: Off/i }).click();
    await expect(group.getByRole('button', { name: /Hall Group: On/i })).toBeVisible();
  });

  test('switches between gallery and compact views', async ({ page }) => {
    await page.getByRole('button', { name: 'Compact view' }).click();
    await expect(page.locator('[data-lights-tile="light.bedroom"]')).toBeVisible();
    await page.getByRole('button', { name: 'Gallery view' }).click();
    await expect(page.locator('[data-lights-tile="light.bedroom"]')).toBeVisible();
  });

  test('favorites and multi-select modes', async ({ page }) => {
    await page.getByRole('button', { name: 'Favorite' }).first().click();
    await expect(page.getByText('Favorites', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('button', { name: 'Select', exact: true }).click();
    await page
      .locator('[data-lights-tile="light.bedroom"]')
      .click({ position: { x: 220, y: 80 } });
    await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('1 selected', { exact: true })).toHaveCount(0);
  });
  test('keeps a camera light off the lights page', async ({ page }) => {
    await expect(page.locator('[data-lights-tile="light.floodlight"]')).toHaveCount(0);
    await expect(page.locator('[data-lights-tile="light.bedroom"]')).toBeVisible();
  });

  test('opens on the configured start page', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('tunet_start_page', 'lights');
      localStorage.setItem('tunet_active_page', 'home');
    });
    await page.goto('/');
    await page.reload();
    await expect(page).toHaveURL(/#\/page\/lights/);
  });
});

