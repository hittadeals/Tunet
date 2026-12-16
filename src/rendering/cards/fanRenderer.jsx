import { createLazyCard } from '../lazyCard';
const FanCard = createLazyCard(() => import('../../components/cards/FanCard'));
import { getSettings } from '../helpers';

export function renderFanCard(fanId, dragProps, getControls, cardStyle, settingsKey, ctx) {
  const {
    entities,
    editMode,
    cardSettings,
    customNames,
    customIcons,
    customArt,
    getA,
    callService,
    setShowFanModal,
    isMobile,
    t,
  } = ctx;
  const settings = getSettings(cardSettings, settingsKey, fanId);
  const entityId = settings.entityId || fanId;
  return (
    <FanCard
      key={fanId}
      fanId={fanId}
      entityId={entityId}
      dragProps={dragProps}
      controls={getControls(fanId)}
      cardStyle={cardStyle}
      entities={entities}
      editMode={editMode}
      cardSettings={cardSettings}
      settingsKey={settingsKey}
      customNames={customNames}
      customIcons={customIcons}
      customArt={customArt}
      getA={getA}
      callService={callService}
      onOpen={() => {
        if (!editMode) setShowFanModal(fanId);
      }}
      isMobile={isMobile}
      t={t}
    />
  );
}
