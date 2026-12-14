import { test as baseTest, expect } from '@playwright/test';

/**
 * Fixture for mock authentication and Home Assistant setup
 * Provides utilities to:
 * - Set up OAuth tokens in localStorage
 * - Set up Home Assistant connection details
 * - Intercept WebSocket connections
 */
export const test = baseTest.extend({
  /**
   * Keep default browser context untouched; each test manages its own auth setup.
   */
  context: async ({ context }, use) => {
    await use(context);
  },

  /**
   * Intercept WebSocket connections and mock HA responses
   */
  mockHAConnection: async ({ page }, use) => {
    await page.addInitScript(() => {
      const testTimestamp = 1774816140;
      const emitMessage = (target, payload) => {
        target.dispatchEvent(
          new MessageEvent('message', {
            data: JSON.stringify(payload),
          })
        );
      };
      const entityUpdate = (state, attributes) => ({
        s: state,
        a: attributes,
        c: 'ctx-e2e',
        lc: testTimestamp,
        lu: testTimestamp,
      });

      class MockWebSocket extends EventTarget {
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSING = 2;
        static CLOSED = 3;

        constructor(url) {
          super();
          this.url = url;
          this.CONNECTING = MockWebSocket.CONNECTING;
          this.OPEN = MockWebSocket.OPEN;
          this.CLOSING = MockWebSocket.CLOSING;
          this.CLOSED = MockWebSocket.CLOSED;
          this.readyState = MockWebSocket.CONNECTING;

          setTimeout(() => {
            this.readyState = MockWebSocket.OPEN;
            this.dispatchEvent(new Event('open'));
            emitMessage(this, {
              type: 'auth_required',
              ha_version: '2026.3.0',
            });
          }, 25);
        }

        send(data) {
          try {
            const msg = JSON.parse(data);

            if (msg.type === 'auth') {
              setTimeout(() => {
                emitMessage(this, {
                  type: 'auth_ok',
                  ha_version: '2026.3.0',
                });
              }, 10);
              return;
            }

            if (msg.type === 'supported_features') {
              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                  result: null,
                });
              }, 10);
              return;
            }

            if (msg.type === 'recorder/statistic_during_period') {
              const dailyEnergy = {
                'sensor.dishwasher_energy_today': 1.42,
                'sensor.fridge_energy': 2.5,
              };
              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                  result: { change: dailyEnergy[msg.statistic_id] ?? 0 },
                });
              }, 10);
              return;
            }

            if (
              msg.type === 'call_service' &&
              msg.domain === 'calendar' &&
              msg.service === 'get_events'
            ) {
              const eventAt = (offsetMinutes) =>
                new Date(Date.now() + offsetMinutes * 60_000).toISOString();
              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                  result: {
                    service_response: {
                      calendar: {
                        'calendar.family': {
                          events: [
                            {
                              summary: 'Breakfast appointment',
                              start: eventAt(-120),
                              end: eventAt(-60),
                            },
                            {
                              summary: 'Dinner with family',
                              start: eventAt(60),
                              end: eventAt(120),
                              location: 'Home',
                            },
                          ],
                        },
                        'calendar.work': {
                          events: [
                            {
                              summary: 'Project review',
                              start: eventAt(180),
                              end: eventAt(240),
                            },
                          ],
                        },
                      },
                    },
                  },
                });
              }, 25);
              return;
            }

            // Record and acknowledge every other service call so interaction
            // tests can assert what a tap sent without waiting forever.
            if (msg.type === 'call_service') {
              window.__e2eServiceCalls = window.__e2eServiceCalls || [];
              window.__e2eServiceCalls.push({
                domain: msg.domain,
                service: msg.service,
                service_data: msg.service_data || {},
              });
              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                  result: {},
                });
              }, 10);
              return;
            }

            if (msg.type === 'media_player/browse_media') {
              const contentId = msg.media_content_id || '';
              const browseResults = {
                '': {
                  title: 'Media sources',
                  children: [
                    {
                      title: 'Music Assistant',
                      media_class: 'app',
                      media_content_type: 'app',
                      media_content_id: 'media-source://music-assistant',
                      can_play: false,
                      can_expand: true,
                    },
                  ],
                },
                'media-source://music-assistant': {
                  title: 'Music Assistant',
                  children: [
                    {
                      title: 'Favorittar',
                      media_class: 'directory',
                      media_content_type: 'music',
                      media_content_id: 'library://favorites',
                      can_play: false,
                      can_expand: true,
                    },
                    {
                      title: 'Spelelister',
                      media_class: 'directory',
                      media_content_type: 'playlist',
                      media_content_id: 'library://playlists',
                      can_play: false,
                      can_expand: true,
                    },
                    {
                      title: 'Bibliotek',
                      media_class: 'directory',
                      media_content_type: 'music',
                      media_content_id: 'library://albums',
                      can_play: false,
                      can_expand: true,
                    },
                  ],
                },
                'library://favorites': {
                  title: 'Favorittar',
                  children: [
                    {
                      title: 'Born to Be Alive',
                      media_content_type: 'music',
                      media_content_id: 'spotify://track/favorite-1',
                      can_play: true,
                      can_expand: false,
                    },
                  ],
                },
                'library://playlists': {
                  title: 'Spelelister',
                  children: [
                    {
                      title: '2023',
                      media_content_type: 'playlist',
                      media_content_id: 'library://playlist/2023',
                      can_play: true,
                      can_expand: false,
                    },
                  ],
                },
                'library://albums': {
                  title: 'Bibliotek',
                  children: [
                    {
                      title: '90-talet',
                      media_content_type: 'album',
                      media_content_id: 'library://album/90s',
                      can_play: true,
                      can_expand: false,
                    },
                  ],
                },
              };

              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                  result: browseResults[contentId] || { title: '', children: [] },
                });
              }, 140);
              return;
            }

            if (msg.type === 'auth/current_user') {
              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                  result: {
                    id: 'user-1',
                    name: 'E2E User',
                    is_admin: true,
                    is_owner: false,
                  },
                });
              }, 10);
              return;
            }

            if (msg.type === 'get_config') {
              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                  result: {
                    latitude: 0,
                    longitude: 0,
                    elevation: 0,
                    unit_system: {
                      temperature: 'C',
                      length: 'km',
                    },
                    location_name: 'Test Home',
                    time_zone: 'UTC',
                    currency: 'EUR',
                  },
                });
              }, 10);
              return;
            }

            // Registries drive area names and device metadata. Without them the
            // lights page can only fall back to "Other" for every entity.
            if (msg.type === 'config/area_registry/list') {
              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                  result: [
                    { area_id: 'living', name: 'Vardagsrum' },
                    { area_id: 'kitchen', name: 'Kök' },
                    { area_id: 'kameror', name: 'Kameror' },
                  ],
                });
              }, 10);
              return;
            }

            if (msg.type === 'config/device_registry/list') {
              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                  result: [
                    {
                      id: 'device-julgran',
                      name: 'Julgran',
                      area_id: 'living',
                      manufacturer: 'IKEA',
                      model: 'TRADFRI control outlet',
                    },
                  ],
                });
              }, 10);
              return;
            }

            if (msg.type === 'config/entity_registry/list') {
              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                  result: [
                    {
                      entity_id: 'switch.julgran_vardagsrum',
                      device_id: 'device-julgran',
                      area_id: null,
                      platform: 'mqtt',
                    },
                    {
                      entity_id: 'camera.entrance',
                      device_id: 'device-camera-1',
                      area_id: 'kameror',
                      platform: 'onvif',
                    },
                    {
                      entity_id: 'light.floodlight',
                      device_id: 'device-camera-1',
                      area_id: 'kameror',
                      platform: 'onvif',
                    },
                    {
                      entity_id: 'binary_sensor.front_door',
                      device_id: 'device-door-1',
                      area_id: 'living',
                      platform: 'mqtt',
                    },
                  ],
                });
              }, 10);
              return;
            }

            if (msg.type === 'subscribe_entities') {
              setTimeout(() => {
                emitMessage(this, {
                  id: msg.id,
                  type: 'result',
                  success: true,
                });

                setTimeout(() => {
                  emitMessage(this, {
                    id: msg.id,
                    type: 'event',
                    event: {
                      a: {
                        'light.bedroom': entityUpdate('on', {
                          friendly_name: 'Bedroom Light',
                          brightness: 200,
                          supported_features: 1,
                          entity_id: ['light.kitchen'],
                        }),
                        'light.kitchen': entityUpdate('off', {
                          friendly_name: 'Kitchen Light',
                          brightness: 0,
                          supported_features: 1,
                          hs_color: [205, 80],
                          supported_color_modes: ['hs'],
                        }),
                        'input_boolean.movie_mode': entityUpdate('on', {
                          friendly_name: 'Movie Mode',
                          icon: 'Clapperboard',
                        }),
                        'scene.movie_night': entityUpdate('unknown', {
                          friendly_name: 'Movie Night',
                          icon: 'Sparkles',
                        }),
                        // zigbee2mqtt exposes plugs and relays as regular MQTT
                        // switches, so the lights page must pick them up too.
                        'switch.julgran_vardagsrum': entityUpdate('off', {
                          friendly_name: 'Julgran Vardagsrum',
                        }),
                        'alarm_control_panel.alarmo': entityUpdate('disarmed', {
                          friendly_name: 'Alarmo',
                          supported_features: 3,
                          code_format: 'number',
                          code_disarm_required: true,
                          changed_by: 'Nisse',
                          last_triggered: '2026-12-01T20:33:00',
                          platform: 'alarmo',
                          open_sensors: { 'binary_sensor.front_door': 'on' },
                        }),
                        'binary_sensor.front_door': entityUpdate('off', {
                          friendly_name: 'Front Door',
                          device_class: 'door',
                        }),
                        'camera.entrance': entityUpdate('idle', {
                          friendly_name: 'Entrance',
                          entity_picture: '/api/camera_proxy/camera.entrance',
                        }),
                        // A camera that also exposes a light: the lights page must
                        // skip it, the alarm page shows the camera.
                        'light.floodlight': entityUpdate('on', {
                          friendly_name: 'Floodlight',
                          brightness: 200,
                        }),
                        'light.hallway': entityUpdate('on', {
                          friendly_name: 'Hallway Light',
                          brightness: 120,
                          supported_features: 1,
                        }),
                        'light.hall_group': entityUpdate('on', {
                          friendly_name: 'Hall Group',
                          brightness: 120,
                          supported_features: 1,
                          entity_id: ['light.hallway'],
                          rgb_color: [255, 255, 255],
                        }),
                        // Helper groups can lose their member list while still
                        // reporting plain white, which must not override amber.
                        'light.white_group': entityUpdate('on', {
                          friendly_name: 'White Group',
                          brightness: 120,
                          supported_features: 1,
                          rgb_color: [255, 255, 255],
                        }),
                        'light.blue_member': entityUpdate('on', {
                          friendly_name: 'Blue Member',
                          brightness: 120,
                          supported_features: 1,
                          hs_color: [205, 80],
                          supported_color_modes: ['hs'],
                        }),
                        'light.colour_group': entityUpdate('on', {
                          friendly_name: 'Colour Group',
                          brightness: 120,
                          supported_features: 1,
                          entity_id: ['light.blue_member'],
                        }),
                        'climate.living_room': entityUpdate('heat', {
                          friendly_name: 'Living Room Climate',
                          current_temperature: 20,
                          target_temperature: 22,
                          supported_features: 391,
                        }),
                        'sensor.front_door_battery': entityUpdate('25', {
                          friendly_name: 'Front Door Battery',
                          device_class: 'battery',
                          unit_of_measurement: '%',
                        }),
                        'sensor.dishwasher_power': entityUpdate('1800', {
                          friendly_name: 'Dishwasher power',
                          device_class: 'power',
                          unit_of_measurement: 'W',
                        }),
                        'sensor.dishwasher_energy_today': entityUpdate('1.42', {
                          friendly_name: 'Dishwasher energy',
                          device_class: 'energy',
                          unit_of_measurement: 'kWh',
                        }),
                        'sensor.fridge_power': entityUpdate('0', {
                          friendly_name: 'Fridge power',
                          device_class: 'power',
                          unit_of_measurement: 'W',
                        }),
                        'sensor.fridge_energy': entityUpdate('2.5', {
                          friendly_name: 'Fridge energy',
                          device_class: 'energy',
                          unit_of_measurement: 'kWh',
                        }),
                        'media_player.emby_tv': entityUpdate('playing', {
                          friendly_name: 'Gaute - Gaute TV Bibliotek Gaute TV',
                          media_title: 'Knutsen & Ludvigsen og den fæle Rasputin',
                          media_series_title: 'Emby',
                          media_duration: 4505,
                          media_position: 3558,
                          volume_level: 0.35,
                          is_volume_muted: false,
                          shuffle: false,
                          repeat: 'off',
                          supported_features: 152511,
                        }),
                        'calendar.family': entityUpdate('on', {
                          friendly_name: 'Family',
                        }),
                        'calendar.work': entityUpdate('off', {
                          friendly_name: 'Work',
                        }),
                      },
                    },
                  });
                }, 25);
              }, 25);
            }
          } catch {
            // ignore malformed test messages
          }
        }

        close() {
          this.readyState = MockWebSocket.CLOSED;
          this.dispatchEvent(new CloseEvent('close'));
        }
      }

      window.WebSocket = MockWebSocket;
    });

    await use();
  },

  /**
   * Skip onboarding by setting authentication flag
   */
  authenticatedPage: async ({ page, mockHAConnection }, use) => {
    await page.addInitScript(() => {
      localStorage.setItem('ha_url', 'http://localhost:8123');
      localStorage.setItem('ha_auth_method', 'token');
      localStorage.setItem('ha_token', 'test_token');
      localStorage.setItem(
        'tunet_auth_cache_v1',
        JSON.stringify({
          access_token: 'test_token',
          refresh_token: 'test_refresh_token',
          expires_in: 1800,
          token_type: 'Bearer',
        })
      );
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);

    await use(page);
  },
});

/**
 * Edit mode lives in the settings gear menu, so both helpers drive the same path
 * a user would.
 */
export const enterEditMode = async (page) => {
  await page.getByTestId('settings-dropdown-trigger').click();
  await page.getByTestId('settings-menu-edit').click();
  await expect(page.getByTestId('settings-menu-done')).toBeAttached();
};

export const exitEditMode = async (page) => {
  await page.getByTestId('settings-dropdown-trigger').click();
  await page.getByTestId('settings-menu-done').click();
  await expect(page.getByTestId('settings-menu-edit')).toBeAttached();
};

// Export expect from @playwright/test
export { expect };
