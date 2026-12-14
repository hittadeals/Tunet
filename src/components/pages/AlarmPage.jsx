import { memo } from 'react';
import { ShieldAlert } from '../../icons';

/**
 * Alarm page: status, arming, sensors and cameras for an alarm panel.
 * The sections arrive in later tasks; this renders the shell and the empty state.
 */
function AlarmPage({ entities = {}, t = (key) => key }) {
  const hasPanel = Object.values(entities).some(
    (entity) => entity && String(entity.entity_id || '').startsWith('alarm_control_panel.')
  );

  return (
    <div className="animate-in fade-in zoom-in px-4 pb-8 duration-500">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <h2 className="page-title truncate">{t('alarm.pageTitle') || 'Alarm'}</h2>
      </div>

      {hasPanel ? null : (
        <div className="popup-surface flex items-start gap-3 rounded-2xl p-4 text-sm text-[var(--text-secondary)]">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--domain-alarm,#f97316)]" />
          <p>{t('alarm.noPanel') || 'No alarm panel found in Home Assistant.'}</p>
        </div>
      )}
    </div>
  );
}

export default memo(AlarmPage);
