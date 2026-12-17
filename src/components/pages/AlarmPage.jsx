import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Activity,
  Check,
  DoorOpen,
  Droplets,
  Flame,
  Home,
  LogOut,
  Moon,
  Settings,
  Shield,
  ShieldAlert,
  Sun,
  Unlock,
  Wind,
  X,
} from '../../icons';
import { getAreas } from '../../services/haClient';
import { appendCameraCacheBust } from '../../components/camera/CameraFeed';
import CameraModal from '../../modals/CameraModal';
import {
  ALARM_ACTIONS,
  DISARM_ACTION,
  buildArmRequest,
  getSupportedActions,
  isAlarmoPanel,
  isUnsupportedCodeFormat,
  requiresCode,
} from '../../utils/alarmPanel';

const ACTION_ICONS = {
  arm_home: Home,
  arm_away: LogOut,
  arm_night: Moon,
  arm_vacation: Sun,
  arm_custom_bypass: Shield,
  disarm: Unlock,
};

const SENSOR_DEVICE_CLASSES = [
  'door',
  'window',
  'garage_door',
  'opening',
  'motion',
  'occupancy',
  'smoke',
  'moisture',
  'safety',
  'tamper',
];

const CONTACT_SENSOR_CLASSES = ['door', 'window', 'garage_door', 'opening'];

const SENSOR_ICONS = {
  door: DoorOpen,
  window: Wind,
  garage_door: DoorOpen,
  opening: DoorOpen,
  motion: Activity,
  occupancy: Activity,
  smoke: Flame,
  moisture: Droplets,
  safety: ShieldAlert,
  tamper: ShieldAlert,
};

const CAMERA_INTERVAL_DEFAULT = 10;

const STATE_KEYS = {
  disarmed: 'alarm.state.disarmed',
  armed_home: 'alarm.state.armed_home',
  armed_away: 'alarm.state.armed_away',
  armed_night: 'alarm.state.armed_night',
  armed_vacation: 'alarm.state.armed_vacation',
  armed_custom_bypass: 'alarm.state.armed_custom_bypass',
  arming: 'alarm.state.arming',
  pending: 'alarm.state.pending',
  triggered: 'alarm.state.triggered',
};

const formatTimestamp = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
};

/**
 * Alarm page: status, arming with optional PIN, then (later tasks) the sensors
 * that belong to the panel and the cameras.
 */
function AlarmPage({
  entities = {},
  conn,
  callService,
  getEntityImageUrl,
  pageSettings,
  pageId,
  savePageSetting,
  t = (key) => key,
}) {
  const panelIds = useMemo(
    () => Object.keys(entities || {}).filter((id) => id.startsWith('alarm_control_panel.')),
    [entities]
  );
  const configuredId = pageSettings?.[pageId]?.alarmEntity;
  const entityId = panelIds.includes(configuredId) ? configuredId : panelIds[0];
  const entity = entityId ? entities[entityId] : null;

  const [pendingAction, setPendingAction] = useState(null);
  const [code, setCode] = useState('');
  const [busyAction, setBusyAction] = useState(null);
  const [failedAction, setFailedAction] = useState(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const delayStartRef = useRef(0);
  const [areas, setAreas] = useState([]);
  const [openCameraId, setOpenCameraId] = useState(null);
  const [imageTick, setImageTick] = useState(() => Date.now());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [brokenCameras, setBrokenCameras] = useState(() => new Set());

  const state = entity?.state || '';
  const attributes = entity?.attributes || {};
  const delay = Number(attributes.delay) || 0;
  const isCounting = state === 'arming' || state === 'pending';

  useEffect(() => {
    if (!isCounting) return undefined;
    delayStartRef.current = Date.now();
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isCounting, state]);

  const remainingDelay =
    isCounting && delay > 0
      ? Math.max(0, delay - Math.floor((now - delayStartRef.current) / 1000))
      : 0;

  const actions = useMemo(() => (entity ? getSupportedActions(entity) : []), [entity]);

  useEffect(() => {
    if (!conn) return undefined;
    let cancelled = false;
    getAreas(conn)
      .then((result) => {
        if (!cancelled) setAreas(Array.isArray(result) ? result : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [conn]);

  const areaNames = useMemo(() => {
    const map = new Map();
    areas.forEach((area) => map.set(area.area_id, area.name || area.area_id));
    return map;
  }, [areas]);

  const sensorSelection = pageSettings?.[pageId]?.alarmSensors;
  const cameraSelection = pageSettings?.[pageId]?.alarmCameras;
  const cameraInterval =
    Number(pageSettings?.[pageId]?.alarmCameraInterval) || CAMERA_INTERVAL_DEFAULT;

  const allSensors = useMemo(
    () =>
      Object.values(entities || {})
        .filter((item) => String(item?.entity_id || '').startsWith('binary_sensor.'))
        .filter((item) =>
          SENSOR_DEVICE_CLASSES.includes(String(item?.attributes?.device_class || ''))
        ),
    [entities]
  );

  const sensors = useMemo(() => {
    const selected = Array.isArray(sensorSelection) ? new Set(sensorSelection) : null;
    const list = selected ? allSensors.filter((item) => selected.has(item.entity_id)) : allSensors;
    const rank = (item) => {
      const state = String(item.state || '');
      if (state === 'on') return 0;
      if (state === 'unavailable' || state === 'unknown') return 1;
      return 2;
    };
    return [...list].sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      const aName = a.attributes?.friendly_name || a.entity_id;
      const bName = b.attributes?.friendly_name || b.entity_id;
      return aName.localeCompare(bName);
    });
  }, [allSensors, sensorSelection]);

  const allCameras = useMemo(
    () =>
      Object.values(entities || {})
        .filter((item) => String(item?.entity_id || '').startsWith('camera.'))
        .sort((a, b) =>
          String(a.attributes?.friendly_name || a.entity_id).localeCompare(
            String(b.attributes?.friendly_name || b.entity_id)
          )
        ),
    [entities]
  );

  const cameras = useMemo(() => {
    const selected = Array.isArray(cameraSelection) ? new Set(cameraSelection) : null;
    return selected ? allCameras.filter((item) => selected.has(item.entity_id)) : allCameras;
  }, [allCameras, cameraSelection]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (globalThis.document?.visibilityState === 'hidden') return;
      setImageTick(Date.now());
    }, Math.max(3, cameraInterval) * 1000);
    return () => clearInterval(timer);
  }, [cameraInterval]);

  const openSensors = attributes.open_sensors || {};
  const bypassedSensors = attributes.bypassed_sensors || [];

  const sensorCounts = useMemo(() => {
    let open = 0;
    let closed = 0;
    let unavailable = 0;
    sensors.forEach((item) => {
      const value = String(item.state || '');
      if (value === 'on') open += 1;
      else if (value === 'off') closed += 1;
      else if (value === 'unavailable' || value === 'unknown') unavailable += 1;
    });
    return { open, closed, unavailable };
  }, [sensors]);

  const toggleSelection = (key, entityId) => {
    const current = pageSettings?.[pageId]?.[key];
    const base = Array.isArray(current)
      ? current
      : (key === 'alarmSensors' ? allSensors : allCameras).map((item) => item.entity_id);
    const next = base.includes(entityId)
      ? base.filter((id) => id !== entityId)
      : [...base, entityId];
    savePageSetting?.(pageId, key, next);
  };

  const runAction = useCallback(
    async (actionKey, codeValue, force = false) => {
      if (!entity || busyAction) return;

      const needsCode = requiresCode(actionKey, entity);
      if (needsCode && !codeValue) {
        setPendingAction(actionKey);
        return;
      }
      if (needsCode && isUnsupportedCodeFormat(entity)) {
        setError(t('alarm.code.numberOnlyHint') || 'Only numeric codes are supported');
        return;
      }

      const request = buildArmRequest({
        actionKey,
        entity,
        code: codeValue || undefined,
        force,
      });

      setBusyAction(actionKey);
      setError('');
      try {
        await callService?.(request.domain, request.service, request.data);
        setCode('');
        setPendingAction(null);
        setFailedAction(null);
      } catch {
        setError(t('alarm.actionFailed') || 'The alarm did not accept the command');
        setFailedAction({ actionKey, code: codeValue || undefined });
      } finally {
        setBusyAction(null);
      }
    },
    [entity, busyAction, callService, t]
  );

  const confirmCode = () => {
    if (!pendingAction) return;
    runAction(pendingAction, code.trim());
  };

  const nextStateLabel = attributes.next_state
    ? t(STATE_KEYS[attributes.next_state] || attributes.next_state) || attributes.next_state
    : '';

  return (
    <div className="animate-in fade-in zoom-in px-4 pb-8 duration-500">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <h2 className="page-title truncate">{t('alarm.pageTitle') || 'Alarm'}</h2>
        {entity && (
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={t('alarm.customize') || 'Customize'}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3 text-[11px] font-bold tracking-widest text-[var(--text-secondary)] uppercase"
          >
            <Settings className="h-3.5 w-3.5" />
            {t('alarm.customize') || 'Customize'}
          </button>
        )}
      </div>

      {!entity ? (
        <div className="popup-surface flex items-start gap-3 rounded-2xl p-4 text-sm text-[var(--text-secondary)]">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--domain-alarm,#f97316)]" />
          <p>{t('alarm.noPanel') || 'No alarm panel found in Home Assistant.'}</p>
        </div>
      ) : (
        <div className="space-y-4">
          <section
            data-testid="alarm-status"
            className="glass-texture rounded-3xl border border-[var(--glass-border)] bg-[var(--card-bg)] p-4"
          >
            <p className="text-[10px] font-bold tracking-[0.2em] text-[var(--text-muted)] uppercase">
              {attributes.friendly_name || entityId}
            </p>
            <p className="mt-1 text-2xl font-semibold text-[var(--text-primary)]">
              {t(STATE_KEYS[state] || state) || state}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
              {attributes.changed_by && (
                <span>{t('alarm.changedBy') || 'Changed by'}: {attributes.changed_by}</span>
              )}
              {attributes.last_triggered && (
                <span>
                  {t('alarm.lastTriggered') || 'Last triggered'}: {formatTimestamp(attributes.last_triggered)}
                </span>
              )}
              {isCounting && delay > 0 && (
                <span>
                  {t('alarm.delay') || 'Delay'}: {remainingDelay}s
                </span>
              )}
              {nextStateLabel && (
                <span>{t('alarm.nextState') || 'Goes to'}: {nextStateLabel}</span>
              )}
            </div>
          </section>

          <section className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {actions.map((actionKey) => {
              const meta =
                actionKey === DISARM_ACTION.key
                  ? DISARM_ACTION
                  : ALARM_ACTIONS.find((action) => action.key === actionKey);
              const Icon = ACTION_ICONS[actionKey] || Shield;
              return (
                <button
                  key={actionKey}
                  type="button"
                  disabled={busyAction === actionKey}
                  onClick={() => runAction(actionKey)}
                  aria-label={t(meta?.labelKey || actionKey) || actionKey}
                  className="flex min-h-16 items-center justify-center gap-2 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3 text-[11px] font-bold tracking-widest text-[var(--text-secondary)] uppercase transition-colors hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  <Icon className="h-4 w-4" />
                  {t(meta?.labelKey || actionKey)}
                </button>
              );
            })}
          </section>

          {pendingAction && (
            <div className="popup-surface rounded-2xl p-3">
              <label
                htmlFor="alarm-code"
                className="mb-1 block text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase"
              >
                {t('alarm.code') || 'Code'}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="alarm-code"
                  aria-label={t('alarm.code') || 'Code'}
                  inputMode="numeric"
                  autoComplete="off"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none"
                />
                <button
                  type="button"
                  onClick={confirmCode}
                  aria-label={t('alarm.confirm') || 'Confirm'}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-color)]"
                >
                  <Check className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs text-[var(--status-error-fg)]">
              {error}
            </p>
          )}

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[10px] font-bold tracking-[0.2em] text-[var(--text-muted)] uppercase">
                {t('alarm.sensors') || 'Sensors'}
              </h3>
              {sensors.length > 0 && (
                <div
                  data-testid="alarm-sensor-summary"
                  className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold tracking-wider uppercase"
                >
                  {sensorCounts.open > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-2.5 py-1 text-[var(--status-error-fg)]">
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                      {sensorCounts.open} {t('alarm.sensorOpen') || 'Open'}
                    </span>
                  )}
                  {sensorCounts.closed > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2.5 py-1 text-[var(--status-success-fg)]">
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                      {sensorCounts.closed} {t('alarm.sensorClosed') || 'Closed'}
                    </span>
                  )}
                  {sensorCounts.unavailable > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1 text-[var(--status-warning-fg)]">
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                      {sensorCounts.unavailable} {t('alarm.sensorUnavailable') || 'Unavailable'}
                    </span>
                  )}
                </div>
              )}
            </div>
            {sensors.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">{t('alarm.noSensors') || 'No sensors selected'}</p>
            ) : (
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {sensors.map((item) => {
                  const sensorState = String(item.state || '');
                  const unavailable = sensorState === 'unavailable' || sensorState === 'unknown';
                  const isOpen = sensorState === 'on';
                  const deviceClass = String(item.attributes?.device_class || '');
                  const isContact = CONTACT_SENSOR_CLASSES.includes(deviceClass);
                  const SensorIcon = SENSOR_ICONS[deviceClass] || Shield;
                  const areaName = areaNames.get(item.attributes?.area_id);
                  const stateLabel = unavailable
                    ? t('alarm.sensorUnavailable') || 'Unavailable'
                    : isContact
                      ? isOpen
                        ? t('alarm.sensorOpen') || 'Open'
                        : t('alarm.sensorClosed') || 'Closed'
                      : isOpen
                        ? t('alarm.sensorDetected') || 'Detected'
                        : t('alarm.sensorClear') || 'Clear';
                  const tone = unavailable
                    ? {
                        card: 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]',
                        icon: 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
                        pill: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
                      }
                    : isOpen
                      ? {
                          card: 'border-[var(--status-error-border)] bg-[var(--status-error-bg)]',
                          icon: 'border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-fg)]',
                          pill: 'bg-[var(--status-error-bg)] text-[var(--status-error-fg)]',
                        }
                      : {
                          card: 'border-[var(--glass-border)] bg-[var(--glass-bg)]',
                          icon: 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
                          pill: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
                        };
                  return (
                    <li
                      key={item.entity_id}
                      data-testid={`alarm-sensor-${item.entity_id}`}
                      data-state={unavailable ? 'unavailable' : isOpen ? 'open' : 'closed'}
                      className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 transition-colors ${tone.card}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${tone.icon}`}
                      >
                        <SensorIcon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                          {item.attributes?.friendly_name || item.entity_id}
                        </span>
                        {areaName && (
                          <span className="mt-0.5 block truncate text-[10px] text-[var(--text-muted)]">
                            {areaName}
                          </span>
                        )}
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[9px] font-bold tracking-widest uppercase ${tone.pill}`}
                        >
                          {stateLabel}
                        </span>
                        {openSensors[item.entity_id] && (
                          <span className="rounded-full bg-[var(--status-error-bg)] px-2 py-0.5 text-[9px] font-bold tracking-widest text-[var(--status-error-fg)] uppercase">
                            {t('alarm.sensorBlocking') || 'Blocking'}
                          </span>
                        )}
                        {bypassedSensors.includes(item.entity_id) && (
                          <span className="rounded-full bg-[var(--glass-bg)] px-2 py-0.5 text-[9px] font-bold tracking-widest text-[var(--text-muted)] uppercase">
                            {t('alarm.sensorBypassed') || 'Bypassed'}
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-[10px] font-bold tracking-[0.2em] text-[var(--text-muted)] uppercase">
              {t('alarm.cameras') || 'Cameras'}
            </h3>
            {cameras.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">{t('alarm.noCameras') || 'No cameras selected'}</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {cameras.map((camera) => {
                  const picture = camera.attributes?.entity_picture;
                  const broken = brokenCameras.has(camera.entity_id);
                  const name = camera.attributes?.friendly_name || camera.entity_id;
                  return (
                    <button
                      key={camera.entity_id}
                      type="button"
                      data-testid={`alarm-camera-${camera.entity_id}`}
                      onClick={() => setOpenCameraId(camera.entity_id)}
                      className="relative flex aspect-video items-center justify-center overflow-hidden rounded-2xl border border-[var(--glass-border)] bg-[var(--card-bg)]"
                    >
                      {picture && !broken ? (
                        <img
                          src={appendCameraCacheBust(getEntityImageUrl?.(picture) || picture, imageTick)}
                          alt={name}
                          className="h-full w-full object-cover"
                          onError={() =>
                            setBrokenCameras((prev) => new Set(prev).add(camera.entity_id))
                          }
                        />
                      ) : (
                        <span className="px-3 text-center text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase">
                          {t('alarm.cameraNoImage') || 'No image'}
                        </span>
                      )}
                      <span className="absolute bottom-0 left-0 right-0 truncate bg-black/45 px-2 py-1 text-left text-[10px] font-semibold text-white">
                        {name}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {failedAction && (
            <div className="popup-surface space-y-2 rounded-2xl p-3 text-xs text-[var(--text-secondary)]">
              <p className="font-semibold">{t('alarm.blockedBy') || 'Blocked by'}</p>
              <ul className="space-y-0.5">
                {Object.keys(attributes.open_sensors || {}).map((id) => (
                  <li key={id} className="truncate">
                    {id}
                  </li>
                ))}
              </ul>
              {isAlarmoPanel(entity) && (
                <button
                  type="button"
                  onClick={() => runAction(failedAction.actionKey, failedAction.code, true)}
                  aria-label={t('alarm.force') || 'Force'}
                  className="rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-1.5 text-[10px] font-bold tracking-widest text-[var(--status-warning-fg)] uppercase"
                >
                  {t('alarm.force') || 'Force'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <CameraModal
        show={Boolean(openCameraId)}
        onClose={() => setOpenCameraId(null)}
        entityId={openCameraId || ''}
        entity={openCameraId ? entities[openCameraId] : null}
        conn={conn}
        getEntityImageUrl={getEntityImageUrl}
        settings={{}}
        t={t}
      />

      {settingsOpen && (
        <div className="fixed inset-x-0 top-0 z-[90] flex h-[100dvh] max-h-[100dvh] justify-end">
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={() => setSettingsOpen(false)}
            aria-hidden="true"
          />
          <div
            className="popup-anim custom-scrollbar relative z-10 h-full w-full max-w-md overflow-y-auto overscroll-contain border-l border-[var(--glass-border)] bg-[var(--modal-bg)] px-4 pt-4 shadow-2xl"
            style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }}
            role="dialog"
            aria-modal="true"
            aria-label={t('alarm.customize') || 'Customize'}
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="card-eyebrow">{t('alarm.customize') || 'Customize'}</p>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label={t('common.close') || 'Close'}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--glass-bg)] text-[var(--text-secondary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {panelIds.length > 1 && (
              <div className="mb-4">
                <p className="mb-1 text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase">
                  {t('alarm.panel') || 'Alarm panel'}
                </p>
                <select
                  aria-label={t('alarm.panel') || 'Alarm panel'}
                  value={entityId || ''}
                  onChange={(event) => savePageSetting?.(pageId, 'alarmEntity', event.target.value)}
                  className="w-full rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  {panelIds.map((id) => (
                    <option key={id} value={id}>
                      {entities[id]?.attributes?.friendly_name || id}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="mb-4">
              <p className="mb-1 text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase">
                {t('alarm.cameraInterval') || 'Snapshot interval (s)'}
              </p>
              <input
                type="number"
                min="3"
                aria-label={t('alarm.cameraInterval') || 'Snapshot interval'}
                value={cameraInterval}
                onChange={(event) =>
                  savePageSetting?.(pageId, 'alarmCameraInterval', Number(event.target.value) || 10)
                }
                className="w-full rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3 py-2 text-sm text-[var(--text-primary)]"
              />
            </div>

            <p className="mb-1 text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase">
              {t('alarm.sensors') || 'Sensors'}
            </p>
            <div className="mb-4 space-y-1">
              {allSensors.map((item) => {
                const checked = !Array.isArray(sensorSelection) || sensorSelection.includes(item.entity_id);
                return (
                  <label key={item.entity_id} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelection('alarmSensors', item.entity_id)}
                    />
                    {item.attributes?.friendly_name || item.entity_id}
                  </label>
                );
              })}
            </div>

            <p className="mb-1 text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase">
              {t('alarm.cameras') || 'Cameras'}
            </p>
            <div className="space-y-1">
              {allCameras.map((item) => {
                const checked = !Array.isArray(cameraSelection) || cameraSelection.includes(item.entity_id);
                return (
                  <label key={item.entity_id} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelection('alarmCameras', item.entity_id)}
                    />
                    {item.attributes?.friendly_name || item.entity_id}
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

AlarmPage.propTypes = {
  entities: PropTypes.object,
  conn: PropTypes.object,
  callService: PropTypes.func,
  getEntityImageUrl: PropTypes.func,
  pageSettings: PropTypes.object,
  pageId: PropTypes.string,
  savePageSetting: PropTypes.func,
  t: PropTypes.func,
};

export default memo(AlarmPage);
