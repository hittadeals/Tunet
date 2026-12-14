# Larmsida, startsida och kamerafilter – implementationsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ge dashboarden en egen larmsida (status, armering, sensorer, kameror), en startsida per enhet och filter som håller kamerornas enheter och valda områden borta från lampsidan.

**Architecture:** Tre oberoende leveranser i ordning: (1) startsida som ren util + routing, (2) ren filterfunktion som lampsidan använder, (3) ny sidtyp `alarm` med utbruten larmlogik i `utils/alarmPanel.js` som både `AlarmModal` och `AlarmPage` använder. All affärslogik ligger i testbara utiler; komponenterna är tunna och `memo`-ade.

**Tech Stack:** React 19, Vite, Tailwind (befintliga CSS-variabler), vitest + testing-library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-alarm-page-and-start-page-design.md`

## Global Constraints

- All UI-text ska finnas i alla 8 i18n-filer (`src/i18n/{en,sv,nb,nn,de,fr,es,zh}.json`); `i18n.test.js` kräver nyckelparitet med `en` som källa.
- Ny sida/komponent: `React.memo`, lazy-laddas som övriga sidor, inga ändringar i hook-ordning.
- Kontrollera `if (!conn)` innan HA-anrop och `if (!entity)` innan rendering.
- Sid-id:t för en ny sidtyp får aldrig användas för identifiering – använd `pageSettings[id].type`.
- Inga hårdkodade enhetsomvandlingar eller områdesnamn.
- Varje task avslutas med `npm run lint` och relevanta tester gröna, samt en commit.
- Docker finns inte i utvecklingsmiljön; containerbygget verifieras separat.

## Review Focus

Dessa fångas inte av någon enskild testsvit men måste ha ett test i den task som äger koden:

1. **Sensor som är `unavailable`/`unknown` får aldrig se stängd ut** – en död rörelsesensor som visas som "stängd" är en säkerhetsrisk. Testas i Task 7.
2. **Ingen larmenhet alls** (Alarmo avinstallerat) – sidan ska visa förklaring, inte krascha eller rendera tomma knappar. Testas i Task 6.
3. **Panelet är inte Alarmo** (vanlig `alarm_control_panel`) – force/skip_delay får inte erbjudas och standardtjänster ska användas. Testas i Task 4 och 6.
4. **Kamera utan `entity_picture` eller borttagen kamera** – platshållare i stället för trasig bild-loop, och raden försvinner när entiteten försvinner. Testas i Task 7.
5. **Startsida som pekar på en borttagen sida** – faller tillbaka på `home` utan redirect-loop. Testas i Task 1.

---

## Filstruktur

| Fil | Ansvar |
|---|---|
| `src/utils/startPage.js` (ny) | Läsa/skriva/validera startsida, prioritetsordning |
| `src/utils/lightExclusions.js` (ny) | Kamerornas `device_id`, områdesfilter, räknare |
| `src/utils/alarmPanel.js` (ny) | Larmlägen, `supported_features`, kodkrav, tjänsteval (inkl. Alarmo force) |
| `src/components/pages/AlarmPage.jsx` (ny) | Larmvyn: status, armering, PIN, sensorer, kameror, inställningsdrawer |
| `src/hooks/usePageRouting.js`, `src/App.jsx`, `src/hooks/useDashboardStateCoordinator.js` | Använda startsidan |
| `src/components/pages/PageNavigation.jsx` | Stjärnknapp per sida i sidhanteraren |
| `src/components/pages/LightsPage.jsx` | Använda `lightExclusions`, nya sidinställningar, diagnostikräknare |
| `src/utils/cardUtils.js`, `src/rendering/DashboardGrid.jsx`, `src/hooks/useAppViewModels.js`, `src/hooks/useDashboardStateCoordinator.js`, `src/hooks/usePageManagement.js`, `src/hooks/useAddCard.js`, `src/rendering/modalSlices/ModalManagementSlice.jsx`, `src/modals/AddPageModal.jsx`, `src/types/dashboard.js` | Registrering av sidtyp `alarm` |
| `e2e/fixtures.js`, `e2e/alarm-page.e2e.js` (ny) | Mockade larm-/kameraentiteter och E2E |

## Task 1: Startsida – util och routing

**Files:**
- Create: `src/utils/startPage.js`
- Create: `src/__tests__/startPage.test.js`
- Modify: `src/hooks/usePageRouting.js:13-20`
- Modify: `src/App.jsx:947-953`
- Modify: `src/hooks/usePageRouting.test.js`

**Interfaces:**
- Consumes: inget.
- Produces:
  - `START_PAGE_KEY = 'tunet_start_page'`
  - `readStartPage(storage = globalThis.localStorage): string` – tom sträng när inget är sparat
  - `writeStartPage(pageId: string, storage = globalThis.localStorage): void` – tom sträng rensar
  - `resolveStartPage({ routePage, startPage, lastPage, pages }): string`

- [ ] **Step 1: Write the failing test**

`src/__tests__/startPage.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { readStartPage, resolveStartPage, writeStartPage } from '../utils/startPage';

describe('resolveStartPage', () => {
  const pages = ['home', 'lights', 'alarm'];

  it('prefers the route page', () => {
    expect(resolveStartPage({ routePage: 'lights', startPage: 'alarm', lastPage: 'home', pages })).toBe('lights');
  });

  it('uses the stored start page', () => {
    expect(resolveStartPage({ startPage: 'alarm', lastPage: 'lights', pages })).toBe('alarm');
  });

  it('falls back to the last page', () => {
    expect(resolveStartPage({ startPage: '', lastPage: 'lights', pages })).toBe('lights');
  });

  it('ignores a start page that no longer exists', () => {
    expect(resolveStartPage({ startPage: 'deleted', lastPage: 'lights', pages })).toBe('lights');
  });

  it('falls back to home when nothing is known', () => {
    expect(resolveStartPage({ pages })).toBe('home');
  });
});

describe('start page storage', () => {
  const makeStorage = () => {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    };
  };

  it('round-trips a page id', () => {
    const storage = makeStorage();
    writeStartPage('alarm', storage);
    expect(readStartPage(storage)).toBe('alarm');
  });

  it('clears the setting for an empty value', () => {
    const storage = makeStorage();
    writeStartPage('alarm', storage);
    writeStartPage('', storage);
    expect(readStartPage(storage)).toBe('');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/startPage.test.js`
Expected: FAIL – `Failed to resolve import "../utils/startPage"`.

- [ ] **Step 3: Implement `src/utils/startPage.js`**

`readStartPage`/`writeStartPage` sväljer storage-fel (private mode) precis som `usePageRouting` gör idag. `resolveStartPage` validerar varje kandidat mot `pages` och returnerar `home` sist.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/startPage.test.js`
Expected: PASS (7 tester).

- [ ] **Step 5: Wire the resolver into the initial page**

I `src/App.jsx:947-953` och `src/hooks/usePageRouting.js:13-20`, byt `localStorage.getItem('tunet_active_page') || 'home'` mot `resolveStartPage({ startPage: readStartPage(), lastPage: <lagrat värde>, pages: pagesConfig.pages })`. Där `pagesConfig` inte finns i scope används tom array och då gäller startsidevalet bara om det är satt (dokumentera med kommentar).

- [ ] **Step 6: Update the routing tests**

Lägg till i `src/__tests__/usePageRouting.test.js`:

```js
it('honours a stored start page on first load', () => {
  localStorage.setItem('tunet_start_page', 'alarm');
  localStorage.setItem('tunet_active_page', 'lights');
  // render hook, expect activePage === 'alarm'
});
```

- [ ] **Step 7: Run the tests and lint**

Run: `npx vitest run src/__tests__/startPage.test.js src/__tests__/usePageRouting.test.js && npm run lint`
Expected: PASS, ingen lint-varning.

- [ ] **Step 8: Commit**

```bash
git add src/utils/startPage.js src/__tests__/startPage.test.js src/hooks/usePageRouting.js src/hooks/usePageRouting.test.js src/App.jsx
git commit -m "feat(nav): open the dashboard on a chosen start page"
```

## Task 2: Startsida – stjärnknapp i sidhanteraren

**Files:**
- Modify: `src/components/pages/PageNavigation.jsx:8-20,128-172`
- Modify: `src/hooks/useDashboardStateCoordinator.js:164-181`
- Modify: `src/i18n/*.json` (8 filer)
- Test: `src/__tests__/PageNavigation.test.jsx`

**Interfaces:**
- Consumes: `readStartPage`, `writeStartPage` från Task 1.
- Produces: sidhanteraren skriver `tunet_start_page`; `resetToHome` navigerar till startsidan när den är satt.

- [ ] **Step 1: Write the failing test**

I `src/__tests__/PageNavigation.test.jsx`, nytt test som öppnar `page-manager-trigger`, klickar på stjärnknappen för sidan `lights` (`aria-label` = `nav.startPage`) och förväntar `localStorage.getItem('tunet_start_page') === 'lights'`; ett andra klick förväntar tom sträng.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/PageNavigation.test.jsx`
Expected: FAIL – knappen `nav.startPage` finns inte.

- [ ] **Step 3: Add the star button**

I `PageManagerPopover`s åtgärdsrad (`:128-172`), före redigeringsknappen: en knapp med `aria-pressed` och `aria-label={t('nav.startPage')}`, ikon `Star` (importeras från `../../icons`), `aria-pressed` när `readStartPage() === page.id`. Klick anropar `writeStartPage(readStartPage() === page.id ? '' : page.id)` och uppdaterar lokal state så markeringen slår igenom direkt. Ingen navigering.

- [ ] **Step 4: Honor the start page on idle reset**

I `resetToHome` (`useDashboardStateCoordinator.js:164-181`): beräkna `target = readStartPage() || 'home'`, jämför med `activePage` och använd `target` i stället för `'home'`. Byt namn på funktionen till `resetToStartPage` endast om alla anrop uppdateras; annars behåll namnet och uppdatera kommentaren.

- [ ] **Step 5: Add i18n keys**

Lägg i alla 8 filer: `nav.startPage` ("Öppna alltid på den här sidan" / "Always open on this page") och `nav.startPageActive` ("Startsida" / "Start page").

- [ ] **Step 6: Run tests and lint**

Run: `npx vitest run src/__tests__/PageNavigation.test.jsx src/__tests__/i18n.test.js src/__tests__/DashboardLayout.cardsOnly.test.jsx && npm run lint`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/components/pages/PageNavigation.jsx src/hooks/useDashboardStateCoordinator.js src/i18n src/__tests__/PageNavigation.test.jsx
git commit -m "feat(nav): pick a start page from the page manager"
```

## Task 3: Lampsidans filter för kameror och områden

**Files:**
- Create: `src/utils/lightExclusions.js`
- Create: `src/__tests__/lightExclusions.test.js`
- Modify: `src/components/pages/LightsPage.jsx:1040-1075,1770-1800` (allDevices, diagnostikrad, drawer)
- Modify: `src/i18n/*.json`
- Test: `src/__tests__/LightsPage.test.jsx`

**Interfaces:**
- Consumes: entiteter berikade med `device_id`/`area_id` (`entityRegistryMetadata`).
- Produces:
  - `getCameraDeviceIds(entities): Set<string>`
  - `applyLightExclusions(devices, { excludedAreas = [], cameraDeviceIds = new Set(), hideCameraDevices = true }): { devices, excludedByArea: number, excludedByCamera: number }`

- [ ] **Step 1: Write the failing test**

`src/__tests__/lightExclusions.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { applyLightExclusions, getCameraDeviceIds } from '../utils/lightExclusions';

const ent = (id, attrs = {}) => ({ entity_id: id, state: 'on', attributes: attrs });

it('collects device ids of camera entities', () => {
  const ids = getCameraDeviceIds({
    'camera.entrance': ent('camera.entrance', { device_id: 'cam-1' }),
    'light.hall': ent('light.hall', { device_id: 'lamp-1' }),
  });
  expect([...ids]).toEqual(['cam-1']);
});

it('drops lights that belong to a camera device', () => {
  const lights = [ent('light.floodlight', { device_id: 'cam-1' }), ent('light.hall', { device_id: 'lamp-1' })];
  const result = applyLightExclusions(lights, { cameraDeviceIds: new Set(['cam-1']), hideCameraDevices: true });
  expect(result.devices.map((e) => e.entity_id)).toEqual(['light.hall']);
  expect(result.excludedByCamera).toBe(1);
});

it('keeps camera lights when the toggle is off', () => {
  const lights = [ent('light.floodlight', { device_id: 'cam-1' })];
  expect(applyLightExclusions(lights, { cameraDeviceIds: new Set(['cam-1']), hideCameraDevices: false }).devices).toHaveLength(1);
});

it('drops devices in excluded areas and counts them', () => {
  const lights = [ent('light.hall', { area_id: 'kameror' }), ent('light.kitchen', { area_id: 'kok' })];
  const result = applyLightExclusions(lights, { excludedAreas: ['kameror'] });
  expect(result.devices.map((e) => e.entity_id)).toEqual(['light.kitchen']);
  expect(result.excludedByArea).toBe(1);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/lightExclusions.test.js`
Expected: FAIL – modulen finns inte.

- [ ] **Step 3: Implement `src/utils/lightExclusions.js`**

`getCameraDeviceIds` tar `Object.values(entities)` där `String(entity_id).startsWith('camera.')` och `attributes.device_id` finns. `applyLightExclusions` filtrerar i två steg (område först, sedan kamerans `device_id`) och räknar varje bortfall i respektive räknare. Standard `hideCameraDevices` är `true` när argumentet utelämnas.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/lightExclusions.test.js`
Expected: PASS (4 tester).

- [ ] **Step 5: Use it in `LightsPage`**

Efter `allDevices` (`:1040-1048`): läs `pageSettings?.[pageId]?.lightsExcludedAreas` och `lightsHideCameraDevices !== false`, kör `applyLightExclusions`, och låt `availableLights` bygga på resultatet. Lägg räknarna i diagnostikraden som två nya fält (`lights.diagExcludedAreas`, `lights.diagExcludedCameras`).

- [ ] **Step 6: Add the drawer controls**

I "Anpassa enheter": en kryssruta "Dölj kamerornas enheter" (`lights.hideCameraDevices`) som sparar med `savePageSetting(pageId, 'lightsHideCameraDevices', next)`, samt en lista över områden från `areas` med kryssruta per område som sparar `lightsExcludedAreas` (area_id-array). Listan visar alla områden, även de utan lampor.

- [ ] **Step 7: Extend the page test**

I `src/__tests__/LightsPage.test.jsx`: ett test där `entities` innehåller `camera.entrance` med `device_id: 'cam-1'` och `light.floodlight` med samma `device_id`, och som förväntar att `Floodlight` inte renderas men `Taklampa` gör det; ett andra test med `pageSettings.lights.lightsExcludedAreas = ['living']` som förväntar att rummets lampa försvinner.

- [ ] **Step 8: Add i18n keys, run tests and lint**

Nya nycklar: `lights.hideCameraDevices`, `lights.excludedAreas`, `lights.diagExcludedAreas`, `lights.diagExcludedCameras`.

Run: `npx vitest run src/__tests__/lightExclusions.test.js src/__tests__/LightsPage.test.jsx src/__tests__/i18n.test.js && npm run lint`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/utils/lightExclusions.js src/__tests__/lightExclusions.test.js src/components/pages/LightsPage.jsx src/i18n src/__tests__/LightsPage.test.jsx
git commit -m "feat(lights): keep camera devices and chosen areas off the lights page"
```

## Task 4: Larmlogik i `utils/alarmPanel.js`

**Files:**
- Create: `src/utils/alarmPanel.js`
- Create: `src/__tests__/alarmPanel.test.js`
- Modify: `src/modals/AlarmModal.jsx:19-97,212-260` (använd utilen, ta bort dubbletterna)

**Interfaces:**
- Consumes: inget.
- Produces:
  - `ALARM_ACTIONS: Array<{ key: 'arm_home'|'arm_away'|'arm_night'|'arm_vacation'|'arm_custom_bypass', feature: number, labelKey: string }>`
  - `DISARM_ACTION: { key: 'disarm', labelKey: string }`
  - `getSupportedActions(entity): string[]` – alltid `'disarm'` sist
  - `requiresCode(actionKey: string, entity): boolean`
  - `isUnsupportedCodeFormat(entity): boolean`
  - `isAlarmoPanel(entity): boolean` – `String(entity?.attributes?.platform || '').toLowerCase() === 'alarmo'`
  - `buildArmRequest({ actionKey, entity, code, skipDelay = false, force = false }): { domain: string, service: string, data: Record<string, unknown> }`

- [ ] **Step 1: Write the failing test**

`src/__tests__/alarmPanel.test.js` med dessa fall:
- `getSupportedActions` ger `['arm_home','arm_away','disarm']` för `supported_features: 3`.
- `getSupportedActions` ger `[]`+`'disarm'` när `supported_features` saknas.
- `requiresCode('disarm', { attributes: { code_format: 'number' } })` är `true`; med `code_disarm_required: false` är den `false`.
- `isAlarmoPanel` sant för `platform: 'alarmo'`, falskt för `platform: 'manual'`.
- `buildArmRequest({ actionKey: 'arm_away', entity: { attributes: { platform: 'alarmo' } }, force: true })` ger `domain: 'alarmo'`, `service: 'arm'`, `data.mode === 'away'` och `data.force === true`.
- `buildArmRequest({ actionKey: 'arm_away', entity: { attributes: {} } })` ger `domain: 'alarm_control_panel'`, `service: 'alarm_arm_away'` och inget `force`-fält.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/alarmPanel.test.js`
Expected: FAIL – modulen finns inte.

- [ ] **Step 3: Implement `src/utils/alarmPanel.js`**

Flytta konstanterna och `requiresCode`/`isUnsupportedCodeFormat` från `AlarmModal.jsx` oförändrade i beteende. `buildArmRequest` mappar `arm_home→home`, `arm_away→away`, `arm_night→night`, `arm_vacation→vacation`, `arm_custom_bypass→custom`; för Alarmo läggs `skip_delay`/`force` bara med när de är `true`, och `code` läggs med när den finns.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/alarmPanel.test.js`
Expected: PASS.

- [ ] **Step 5: Refactor `AlarmModal` to use the util**

Byt ut de lokala konstanterna och hjälpfunktionerna mot importer. `callAlarmService` (`:212+`) använder `buildArmRequest` så att Alarmo-paneler får force-möjlighet även i modalen. Ingen beteendeändring för icke-Alarmo-paneler.

- [ ] **Step 6: Run the alarm tests and lint**

Run: `npx vitest run src/__tests__/alarmPanel.test.js src/__tests__/LightModal.test.jsx && npm run lint`
Expected: PASS (befintliga modal-tester oförändrade).

- [ ] **Step 7: Commit**

```bash
git add src/utils/alarmPanel.js src/__tests__/alarmPanel.test.js src/modals/AlarmModal.jsx
git commit -m "refactor(alarm): extract panel logic into alarmPanel utils"
```

## Task 5: Registrera sidtypen `alarm`

**Files:**
- Modify: `src/utils/cardUtils.js:171-197`
- Modify: `src/rendering/DashboardGrid.jsx:16,122-140`
- Modify: `src/hooks/useAppViewModels.js:8-20,190-215`
- Modify: `src/hooks/useDashboardStateCoordinator.js:8-12,203-235`
- Modify: `src/hooks/usePageManagement.js:133-160`
- Modify: `src/hooks/useAddCard.js:20,87-105`
- Modify: `src/rendering/modalSlices/ModalManagementSlice.jsx:55-65,220-230`
- Modify: `src/modals/AddPageModal.jsx:19-35,128-135,250-280`
- Modify: `src/types/dashboard.js:290-330`
- Modify: `src/App.jsx:315-330,505-530,615-640`
- Create: `src/components/pages/AlarmPage.jsx` (minimal: tomt läge)
- Test: `src/__tests__/cardUtils.test.js` eller motsvarande, `src/__tests__/AddPageModal.test.jsx` om sådan finns

**Interfaces:**
- Consumes: inget.
- Produces: `isAlarmPage(pageId, pageSettings): boolean`, `createAlarmPage(): void`, `onCreateAlarm` i `AddPageModal`, sidtyp `alarm`, ikon `Shield`.

- [ ] **Step 1: Write the failing test**

Test som `isAlarmPage('x', { x: { type: 'alarm' } }) === true` och `isAlarmPage('x', { x: { type: 'lights' } }) === false`. Lägg den i den befintliga testfilen för `cardUtils` (skapa `src/__tests__/cardUtils.test.js` om den saknas).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/cardUtils.test.js`
Expected: FAIL – `isAlarmPage` exporteras inte.

- [ ] **Step 3: Add the predicate and the page creator**

`isAlarmPage` följer `isBatteryPage` exakt, men returnerar bara på `settings?.type === 'alarm'` (inget id-prefix). `createAlarmPage` följer `createLightsPage` med `labelKey: 'addCard.type.alarm'`, `defaultIcon: 'Shield'`, `defaultType: 'alarm'`, `defaultSlug: 'alarm'`.

- [ ] **Step 4: Register the page everywhere**

Lägg `isAlarmPage` i `useAppViewModels` (båda objekt-literals), `useDashboardStateCoordinator` (både import-alias och returvärde), `useAddCard` (typ-inferens + deps), `ModalManagementSlice` (`onCreateAlarm`) och `AddPageModal` (knapp **och** eget innehållsblock med beskrivning + skapa-knapp). I `DashboardGrid`: `isAlarmPage = () => false` i destructuring (default, annars kraschar `MobileGridControls.test.jsx`). I `App.jsx`: plocka ut `createAlarmPage` och skicka in `isAlarmPage` i `useAddCard` och `useAppViewModels`. I `types/dashboard.js`: `isAlarmPage` i `UseAddCardDeps` och `createAlarmPage` i `UsePageManagementResult`.

- [ ] **Step 5: Add the minimal page component**

`src/components/pages/AlarmPage.jsx`: `memo`-ad komponent som tar `entities`, `conn`, `callService`, `getEntityImageUrl`, `pageSettings`, `pageId`, `savePageSetting`, `t`. Renderar `page-title` (`t('alarm.pageTitle')`) och, när ingen `alarm_control_panel` finns, förklarande text (`t('alarm.noPanel')`). Lazy-importera i `DashboardGrid` som övriga sidor och rendera i en gren före standardgriden.

- [ ] **Step 6: Add i18n keys**

`addCard.type.alarm`, `alarm.pageTitle`, `alarm.noPanel`, `alarm.createDescription` i alla 8 filer.

- [ ] **Step 7: Run the full unit suite, typecheck and lint**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS. `MobileGridControls.test.jsx` och `appContent.orchestration.test.jsx` kräver att `isAlarmPage`/`createAlarmPage` läggs till i deras prop-mockar – uppdatera dem.

- [ ] **Step 8: Commit**

```bash
git add -A src
git commit -m "feat(alarm): register an alarm page type"
```

## Task 6: Larmsidan – status, armering och PIN

**Files:**
- Modify: `src/components/pages/AlarmPage.jsx`
- Create: `src/__tests__/AlarmPage.test.jsx`
- Modify: `src/i18n/*.json`

**Interfaces:**
- Consumes: `ALARM_ACTIONS`, `getSupportedActions`, `requiresCode`, `isUnsupportedCodeFormat`, `isAlarmoPanel`, `buildArmRequest` från Task 4.
- Produces: `AlarmPage` renderar statuskort och armeringsknappar; skickar tjänster via `callService(domain, service, data)`.

- [ ] **Step 1: Write the failing tests**

`src/__tests__/AlarmPage.test.jsx`:
- med `alarm_control_panel.alarmo` i `state: 'disarmed'`, `supported_features: 3`: knapparna "Hemma", "Borta" och "Avlarma" finns, "Natt" finns inte.
- statuskortet visar `changed_by` och `last_triggered` när de finns.
- `code_format: 'number'` + `code_disarm_required: true`: klick på "Avlarma" visar ett numeriskt fält och skickar inget förrän en kod skrivits; därefter anropas `callService('alarm_control_panel', 'alarm_disarm', { entity_id, code })`.
- Alarmo-panel: klick på "Borta" anropar `callService('alarmo', 'arm', { entity_id, mode: 'away' })`.
- **Review Focus 2:** utan någon `alarm_control_panel` visas `alarm.noPanel` och inga armeringsknappar.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/__tests__/AlarmPage.test.jsx`
Expected: FAIL – knapparna finns inte.

- [ ] **Step 3: Implement the status card**

Välj larmenhet: `pageSettings[pageId].alarmEntity` om satt, annars första `alarm_control_panel.*` i `entities`. Rendera `t('alarm.state.<state>')` med fallback till state-strängen, `arm_mode`, `changed_by`, `last_triggered` (formaterat med befintlig datumhjälp i `utils`), och när `state` är `arming`/`pending` en nedräkning från `attributes.delay` som tickar varje sekund med `setInterval` rensad i cleanup.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/__tests__/AlarmPage.test.jsx`
Expected: PASS för statuskorten (armeringstesterna fortsätter falla).

- [ ] **Step 5: Implement arming and PIN**

Rendera en knapp per `getSupportedActions(entity)` (label från `t(action.labelKey)`, ikon enligt `AlarmModal`s mappning). Vid klick: om `requiresCode` är sant, öppna inline-fältet (`inputMode="numeric"`, `aria-label={t('alarm.code')}`) och skicka först vid bekräftelse; annars skicka direkt. Använd `buildArmRequest`. Vid fel: visa `t('alarm.actionFailed')` och, om `open_sensors` finns, listan med sensorernas `entity_id` under `t('alarm.blockedBy')`. För Alarmo-paneler visas en "Tvinga"-knapp (`alarm.force`) som skickar `force: true`; för andra paneler renderas den inte (**Review Focus 3**).

- [ ] **Step 6: Add i18n keys and run tests**

Nya: `alarm.code`, `alarm.actionFailed`, `alarm.blockedBy`, `alarm.force`, `alarm.state.disarmed|armed_home|armed_away|armed_night|armed_vacation|armed_custom_bypass|arming|pending|triggered`, `alarm.action.armHome|armAway|armNight|armVacation|armCustomBypass|disarm` (återanvänd `AlarmModal`s befintliga nycklar där de finns – kontrollera `en.json` först och döp inte om befintliga).

Run: `npx vitest run src/__tests__/AlarmPage.test.jsx src/__tests__/i18n.test.js && npm run lint`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/components/pages/AlarmPage.jsx src/__tests__/AlarmPage.test.jsx src/i18n
git commit -m "feat(alarm): show alarm status, arm modes and PIN entry"
```

## Task 7: Larmsidan – sensorer och kameror

**Files:**
- Modify: `src/components/pages/AlarmPage.jsx`
- Modify: `src/__tests__/AlarmPage.test.jsx`
- Modify: `src/i18n/*.json`

**Interfaces:**
- Consumes: `getAreas` från `services/haClient`; `appendCameraCacheBust` från `components/camera/CameraFeed`; `CameraModal` från `modals/CameraModal`.
- Produces: `AlarmPage` renderar sensorlista och kamerarutnät; sidinställningar `alarmSensors`, `alarmCameras`, `alarmCameraInterval`, `alarmEntity`.

- [ ] **Step 1: Write the failing tests**

I `src/__tests__/AlarmPage.test.jsx`:
- sensorer: `binary_sensor.front_door` (`device_class: 'door'`, `state: 'on'`) och `binary_sensor.hall_motion` (`device_class: 'motion'`, `state: 'off'`) visas; en `sensor.temperature` visas inte.
- **Review Focus 1:** `binary_sensor.hall_motion` med `state: 'unavailable'` visas som `alarm.sensorUnavailable`, aldrig som stängd.
- `open_sensors: { 'binary_sensor.front_door': 'on' }` ger raden märkningen `alarm.sensorBlocking`.
- kameror: `camera.entrance` med `entity_picture: '/api/camera_proxy/camera.entrance'` renderar en ruta med `img` vars `src` innehåller `/api/camera_proxy/camera.entrance`; klick öppnar `CameraModal` (`role="dialog"`).
- **Review Focus 4:** `camera.garage` utan `entity_picture` visar platshållare (`alarm.cameraNoImage`) och renderar ingen trasig `img`.
- `pageSettings.alarm.alarmSensors = []` ger inga sensorrader; `alarmCameras = []` ger inga kamerarutor.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/__tests__/AlarmPage.test.jsx`
Expected: FAIL – sensor- och kamerasektionerna saknas.

- [ ] **Step 3: Implement the sensor list**

Hämta områdesnamn med `getAreas(conn)` i en `useEffect` (samma mönster som `LightsPage.jsx:936-970`, inkl. `visibilitychange`-refresh). Standardurval: alla `binary_sensor` med `device_class` i {door, window, garage_door, opening, motion, occupancy, smoke, moisture, safety, tamper}; `null`/odefinierad = standardurval, `[]` = inga. Sortera öppna först, sedan `unavailable`, sedan namn. Markera `open_sensors` och `bypassed_sensors`.

- [ ] **Step 4: Implement the camera grid and local modal**

Standardurval: alla `camera.*`. Ruta: `img` med `src={appendCameraCacheBust(getEntityImageUrl(entity.attributes.entity_picture), ts)}`, `alt` = kamerans namn, `onError` som sätter platshållarläge. `ts` uppdateras var `alarmCameraInterval` sekund (standard 10) med `setInterval` som pausas när `document.visibilityState !== 'visible'` och rensas i cleanup. Klick sätter `openCameraId`, och `CameraModal` monteras i `AlarmPage` med `show`, `onClose`, `entityId`, `entity`, `conn`, `getEntityImageUrl`, `settings={{}}`, `t`.

- [ ] **Step 5: Implement the settings drawer**

En "Anpassa"-knapp i sidhuvudet öppnar en drawer i lampsidans stil (samma `dvh`-höjd och safe-area-padding som `LightsPage` nu använder) med: val av larmenhet, krysslista för sensorer, krysslista för kameror, intervallfält. Varje ändring sparas direkt med `savePageSetting(pageId, key, next)`.

- [ ] **Step 6: Add i18n keys and run tests**

Nya: `alarm.sensors`, `alarm.cameras`, `alarm.sensorUnavailable`, `alarm.sensorBlocking`, `alarm.sensorBypassed`, `alarm.cameraNoImage`, `alarm.customize`, `alarm.cameraInterval`, `alarm.noSensors`, `alarm.noCameras`.

Run: `npx vitest run src/__tests__/AlarmPage.test.jsx src/__tests__/i18n.test.js && npm run lint`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/components/pages/AlarmPage.jsx src/__tests__/AlarmPage.test.jsx src/i18n
git commit -m "feat(alarm): list sensors and cameras on the alarm page"
```

## Task 8: E2E-täckning

**Files:**
- Modify: `e2e/fixtures.js:307-430` (subscribe_entities) och `:344-380` (registry-svar)
- Create: `e2e/alarm-page.e2e.js`
- Modify: `e2e/lights-page.e2e.js`

**Interfaces:**
- Consumes: sidtyp `alarm` och `tunet_start_page` från tidigare tasks.
- Produces: mockade `alarm_control_panel.alarmo`, `camera.entrance`, `binary_sensor.front_door`, samt registerpost så att `camera.entrance` och `light.floodlight` delar `device_id: 'device-camera-1'`.

- [ ] **Step 1: Extend the fixtures**

Lägg i `subscribe_entities`: `alarm_control_panel.alarmo` (`state: 'disarmed'`, `supported_features: 3`, `code_format: 'number'`, `code_disarm_required: true`, `changed_by: 'Nisse'`), `camera.entrance` (`entity_picture: '/api/camera_proxy/camera.entrance'`, `device_id` via registret), `binary_sensor.front_door` (`device_class: 'door'`, `state: 'off'`) och `light.floodlight` (area `kameror`). Utöka `config/entity_registry/list` med `area_id`/`device_id` för dessa.

- [ ] **Step 2: Write the failing E2E test**

`e2e/alarm-page.e2e.js` med seedad `tunet_pages_config` som innehåller en sida `alarm` med `type: 'alarm'`: besök `/#/page/alarm`, förvänta larmstatus ("Avlarmat" eller motsvarande), att `Front Door` finns i sensorlistan och att `[data-testid="alarm-camera-camera.entrance"]` syns. Klick på "Avlarma" visar kodfältet.

- [ ] **Step 3: Run it to verify it fails**

Run: `npx playwright test e2e/alarm-page.e2e.js --project=chromium`
Expected: FAIL – selektorerna finns inte.

- [ ] **Step 4: Add `data-testid` hooks**

`data-testid="alarm-camera-<entity_id>"` på kamerarutan och `data-testid="alarm-sensor-<entity_id>"` på sensorraden i `AlarmPage`.

- [ ] **Step 5: Run it to verify it passes**

Run: `npx playwright test e2e/alarm-page.e2e.js --project=chromium`
Expected: PASS.

- [ ] **Step 6: Extend the lights E2E**

I `e2e/lights-page.e2e.js`: ett test som förväntar att `light.floodlight` **inte** syns på lampsidan (kamerans `device_id`) och ett som sätter `tunet_start_page` till `lights`, öppnar `/` och förväntar att URL:en blir `#/page/lights` efter `page.reload()`.

- [ ] **Step 7: Run the E2E suites, unit suite, lint and build**

Run: `npx playwright test e2e/lights-page.e2e.js e2e/alarm-page.e2e.js --project=chromium && npm test && npm run lint && npm run build`
Expected: alla gröna.

- [ ] **Step 8: Commit**

```bash
git add e2e
git commit -m "test(e2e): cover the alarm page, camera filter and start page"
```

---

## Självgranskning (utförd)

- **Spec-täckning:** startsida (Task 1–2), sidtyp och registrering (Task 5), status/armering/PIN (Task 6), sensorer/kameror/drawer (Task 7), lampsidans filter (Task 3), testfixtures (Task 8). Designens "inga ändringar i `ModalEntitySlice`" följs: kameramodalen monteras lokalt.
- **Review Focus:** alla fem har ett namngivet test i den task som äger koden.
- **Typkonsistens:** `resolveStartPage`, `applyLightExclusions`, `getCameraDeviceIds`, `buildArmRequest` och `getSupportedActions` används med samma signatur i alla tasks som refererar dem.
- **Proportion:** planen beskriver gränssnitt och tester, inte implementationskroppar.
