import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Check, Home, LogOut, Moon, Shield, ShieldAlert, Sun, Unlock } from '../../icons';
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
  callService,
  pageSettings,
  pageId,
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
