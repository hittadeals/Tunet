# Larmsida, startsida per enhet och kameror bort från lampsidan

Datum: 2026-12-14
Status: reviderad efter byggargranskning – väntar på godkännande

## Bakgrund och varför

Larmet går idag att styra från tre ställen: `AlarmModal` (status, armering, PIN, custom
bypass), `AlarmCard` (quick actions via `runAction` i `alarmRenderer.jsx`) och
`AlarmActionPinModal`. Det finns däremot ingen samlad sida: man kan inte se vilka sensorer
som hör till larmet, vilka som är öppna, och kamerorna samtidigt.

Kamerorna dyker upp på lampsidan därför att `LightsPage` listar **alla** entiteter i
domänerna `light`, `switch`, `input_boolean` och `scene` (`LightsPage.jsx:1041-1049`) –
den har ingen områdesfiltrering idag. Kameror exponerar ofta en `light.*` (strålkastare,
statuslampa), och de hamnar därför bland lamporna. Användaren vill att kamerorna hör till
larmsidan i stället, och att lampor som hör till kameror eller till området "Kameror" kan
hållas borta från lampsidan.

Appen öppnar alltid på senast besökta sida (`tunet_active_page`). Användaren vill kunna
välja en fast startsida, per enhet.

## Mål

1. Sidtyp **Larm** med egen flik och route: status, armering, sensorlista och kameror.
2. Inställning **Startsida** per enhet.
3. Lampsidan kan undanta valda områden och enheter som hör till en kamera.

## Icke-mål

- Ingen redigering av Alarmos konfiguration (sensorer, fördröjningar, användare, områden).
- Ingen larmhistorik/loggbok. `last_triggered` visas, inget mer.
- Ingen ny videospelare: live går via befintlig `CameraModal`.
- Ingen ändring av områden i Home Assistant, och inga automatiska borttagningar i
  användarens sidkonfiguration.

## Antimål

- Att visa en påhittad sensorlista som om Alarmo hade konfigurerat den.
- Att PIN-koder hamnar i sidinställningar, localStorage eller URL:er.
- Att den nya sidtypen bryter routing, sidhanteraren eller befintliga tester.

## Begränsningar som styr designen

- Alarmo exponerar `arm_mode`, `next_state`, `changed_by`, `open_sensors` (dict),
  `bypassed_sensors` (lista), `delay`, `last_triggered` – men **ingen lista över
  konfigurerade sensorer**. Sensorlistan måste väljas av användaren.
- `entityRegistryMetadata` berikar med `area_id` (entitetens område, annars enhetens) men
  **inte** områdesnamn. Namn kräver `getAreas(conn)`, samma mönster som
  `LightsPage.jsx:936-970` och `BatteryPage.jsx:241-255`.
- `createTypedPage` sluggar den **översatta** etiketten (`usePageManagement.js:88-99`), så
  sid-id varierar med språk (`larm` på svenska, `alarm` på engelska). Identifiering får
  därför aldrig bygga på id:t, bara på `pageSettings[id].type === 'alarm'`.
- `getEntityImageUrl` tar en **rå URL** (typiskt `attributes.entity_picture`), inte en
  entitet (`useEntityHelpers.js:39-46`). Cache-bustning sker med
  `appendCameraCacheBust(url, ts)` som redan är exporterad från
  `components/camera/CameraFeed.jsx:5-9`.
- `CameraCard` är inte återanvändbar som den är: den kräver `cardId`, `settings.cameraId`,
  `controls` och `dragProps` (`cameraRenderer.jsx:41-61`).
- Sidinställningar sparas med `savePageSetting(pageId, key, value)`; enhetsinställningar
  (startsida) i localStorage.
- All text ska finnas i alla 8 i18n-filer; `i18n.test.js` kräver paritet.
- `npm run typecheck` kör `checkJs`, så `types/dashboard.js` måste uppdateras.

## Registreringspunkter för en ny sidtyp

`utils/cardUtils.js` (`isAlarmPage`), `rendering/DashboardGrid.jsx` (gren +
`isAlarmPage = () => false` som default, annars kraschar `MobileGridControls.test.jsx` som
renderar grid med ofullständig `page`-prop), `hooks/useAppViewModels.js`,
`hooks/useDashboardStateCoordinator.js`, `hooks/usePageManagement.js`
(`createAlarmPage`), `hooks/useAddCard.js` (typ-inferens i `:87-105`),
`rendering/modalSlices/ModalManagementSlice.jsx` (`onCreateAlarm`),
`modals/AddPageModal.jsx` (egen `PageTypeButton` **och** eget innehållsblock i
`AddPageModal.jsx:128-135,265-280`, inte återbruk av `standard`), `types/dashboard.js`
(`isAlarmPage` i `UseAddCardDeps`, `createAlarmPage` i `UsePageManagementResult`),
**`App.jsx`** (skicka `isAlarmPage` till `useAddCard`, `useAppViewModels` och
`createAlarmPage` vidare från `usePageManagement`), samt i18n i 8 språk.

## Alternativ vi vägde

**A. Ny sidtyp `Larm` (vald).** Egen route och vy som Batterier/Förbrukning. Återanvänder
larmlogiken från `AlarmModal` (extraherad till `utils/alarmPanel.js`) och ritar egna
kamerarutor. Kostar registrering enligt listan ovan men ger en riktig sida.

**B. Bygg ut `AlarmModal` + larmkort.** Billigare, men ingen egen flik, ingen kameradel och
ingen plats för sensorlistan. Löser inte behovet.

**C. Generisk områdessida.** Flexibel men suddar ut larmlogiken och kräver ändå egen
status/armering. Väljs bort.

Startsida: per enhet valdes framför kontobrett eftersom telefon och väggplatta vill olika
och `tunet_active_page` redan är enhetslokal.

## Design

### 1. Startsida per enhet

- Ny localStorage-nyckel `tunet_start_page` (sid-id eller tom sträng).
- `utils/startPage.js`: `resolveStartPage({ routePage, startPage, lastPage, pages })` →
  route-paramet vinner; därefter startsidan **om den finns i `pages`**; därefter
  `tunet_active_page` om den finns i `pages`; annars `home`. Ett sid-id som pekar på en
  borttagen sida ignoreras alltså i stället för att redirecta till en död route.
- Används av `App.jsx` root-/fallback-route (`:947-953,999,1006`) och `usePageRouting`.
- `tunet_active_page` behålls som "senast besökta" och skrivs som idag.
- UI: stjärnknapp per rad i sidhanterarens popover (`PageNavigation.jsx:52-`, där rader
  redan har drag, dölj och redigera): "Öppna alltid på den här sidan". Aktiv startsida
  markeras; tryck igen rensar valet. Ingen navigering sker vid rensning.
- Dashboardens idle-reset (`resetToHome` i `useDashboardStateCoordinator.js:164-181`) går
  till startsidan när en sådan är satt, annars till `home`.
- Standard: ingen startsida = dagens beteende.

### 2. Sidtyp Larm

- Sidtyp `alarm`, etikett `addCard.type.alarm`, ikon `Shield`, skapas som övriga sidtyper
  med tomt innehåll. Vyn: `components/pages/AlarmPage.jsx`, `memo` + lazy som övriga sidor.
- Props från `DashboardGrid`: `entities`, `conn`, `callService`, `getEntityImageUrl`,
  `pageSettings`, `pageId`, `savePageSetting`, `t`. (Kameramodalen monteras lokalt, se
  nedan, så `dashboardGridMedia` behöver inte byggas ut.)
- Innehåll:
  1. **Statuskort**: tillståndsetikett per HA-state, `arm_mode`, `changed_by`,
     `last_triggered`, nedräkning från `delay` i `arming`/`pending`, samt `next_state` som
     "går till …".
  2. **Armering**: en knapp per läge som `supported_features` tillåter (hemma, borta,
     natt, vila, custom bypass) plus avlarma. Standardtjänster
     `alarm_control_panel.alarm_arm_*`/`alarm_disarm`. När `attributes.platform === 'alarmo'`
     används `alarmo.arm` med `mode`, och då även `skip_delay`/`force`. **Force är bara
     tillgängligt för Alarmo**; för andra paneler visas bara vilka sensorer som blockerar.
     Misslyckad armering visas med `open_sensors` som lista.
  3. **PIN**: krävs kod enligt `code_format` ≠ `none` samt `code_arm_required`/
     `code_disarm_required` visas ett inline numeriskt fält vid knapparna. `requiresCode`
     flyttas från `AlarmModal.jsx` till `utils/alarmPanel.js` och används av båda. Endast
     `number`-format stöds, som idag.
  4. **Sensorer**: vald i sidinställningarna (`alarmSensors`). Standard är alla
     `binary_sensor` med `device_class` i {door, window, garage_door, opening, motion,
     occupancy, smoke, moisture, safety, tamper}. Varje rad visar namn, områdesnamn (via
     `getAreas`), state och `last_changed`. Öppna överst och markerade; sensorer i
     `open_sensors` märks "blockerar armering", de i `bypassed_sensors` "bypassad".
  5. **Kameror**: rutnät valt i sidinställningarna (`alarmCameras`). Egna rutor, **inte**
     `CameraCard`: `attributes.entity_picture` → `getEntityImageUrl` →
     `appendCameraCacheBust`, uppdateras enligt `alarmCameraInterval` (standard 10 s) och
     pausas när `document.visibilityState !== 'visible'`. Tryck öppnar `CameraModal`
     monterad **lokalt i `AlarmPage`** med `show`, `onClose`, `entityId`, `entity`, `conn`,
     `getEntityImageUrl`, `settings`, `t`. Inga ändringar i `ModalEntitySlice` eller
     `dashboardGridMedia` behövs.
- Lagringsformat för urval: `null`/odefinierad = standardurvalet (alla matchande), `[]` =
  inga valda. Samma konvention som `BatteryPage.jsx:233-236`. Nya sensorer/kameror dyker
  alltså upp automatiskt så länge användaren inte gjort ett eget urval.
- Om ingen `alarm_control_panel` finns: tomt läge med förklaring, ingen krasch.
- En "Anpassa"-knapp i sidhuvudet öppnar en drawer i lampsidans stil med: val av
  larmenhet (om flera), sensorer, kameror, kameraintervall.
- Ingen sortering eller namngivning som bygger på specifika områdesnamn.

### 3. Kamerorna bort från lampsidan

- Ny sidinställning `lightsExcludedAreas` (lista med `area_id`): filtrerar bort enheter vars
  berikade `area_id` ligger i listan. Berikningen faller tillbaka på enhetens område, så en
  kamera vars *enhet* står i "Kameror" filtreras även när ljusentiteten saknar eget område.
- Ny sidinställning `lightsHideCameraDevices` (boolean, standard på): bygger en mängd
  `device_id` från alla `camera.*`-entiteter i `entities` och filtrerar bort lampor och
  brytare med samma `device_id`.
- Båda styrs från "Anpassa enheter". Drawer-listan fortsätter visa **alla** enheter (det är
  där man konfigurerar), men diagnostikraden utökas med antalet som filtrerats av
  respektive regel, så det går att se att filtret gör något.
- Inget raderas automatiskt: kamerakort användaren lagt till själv ligger i hens
  sidkonfiguration och måste tas bort manuellt.

## Vad som lämnas till byggaren

- Ikoner/färger per larmläge, i linje med `AlarmModal`s befintliga mappning och
  `--domain-*`-variablerna.
- Statuskortets visuella upplägg inom befintligt designspråk (`page-title`, `popup-surface`,
  glas).
- Antal kolumner i kamerarutnätet per brytpunkt.
- Om `skip_delay` blir egen knapp eller del av force-flödet.

## Testplan

- Enhetstester: `startPage.test.js` (prioritetsordning, borttagen sida ignoreras),
  `alarmPanel.test.js` (states, lägen från `supported_features`, kodkrav, force-endpoint
  per plattform), `LightsPage.test.jsx` (undantagna områden, kamerornas `device_id`),
  `AlarmPage.test.jsx` (status, armering, sensorernas markeringar, kamerarutor och att
  `CameraModal` öppnas lokalt).
- E2E: fixtures måste först utökas med `alarm_control_panel.*` (med `supported_features`,
  `code_format: 'number'`, `open_sensors`), `camera.*` och `binary_sensor.*` samt
  registerposter så att en kamera och en lampa delar `device_id` – annars blir både
  larmtestet och kamerafiltret innehållslöst. Scenarier: skapa larmsidan och se status,
  armera med PIN, stjärnmärka en startsida och därefter `goto('/')`/reload för att se att
  root landar där (`initialPage` läses en gång i `App.jsx:947-953`), samt att lampsidan
  döljer kamerans lampa.
- `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`. Containerbygget
  verifieras där Docker finns.
