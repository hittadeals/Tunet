import { createLazyCard } from '../lazyCard';
const GenericNordpoolCard = createLazyCard(() => import('../../components/cards/GenericNordpoolCard'));
import { getSettings, renderMissingEntityWhenReady } from '../helpers';

export function renderNordpoolCard(cardId, dragProps, getControls, cardStyle, settingsKey, ctx) {
  const {
    entities,
    editMode,
    cardSettings,
    customNames,
    customIcons,
    customArt,
    isMobile,
    saveCardSetting,
    setShowNordpoolModal,
    t,
  } = ctx;
  const settings = getSettings(cardSettings, settingsKey, cardId);
  const entity = entities[settings.nordpoolId];
  if (!entity) {
    return renderMissingEntityWhenReady(ctx, {
      cardId,
      dragProps,
      controls: getControls(cardId),
      cardStyle,
      missingEntityId: settings.nordpoolId || cardId,
      t,
    });
  }

  return (
    <GenericNordpoolCard
      cardId={cardId}
      dragProps={dragProps}
      controls={getControls(cardId)}
      cardStyle={cardStyle}
      editMode={editMode}
      entity={entity}
      customNames={customNames}
      customIcons={customIcons}
      customArt={customArt}
      onOpen={() => setShowNordpoolModal(cardId)}
      isMobile={isMobile}
      settings={settings}
      saveCardSetting={saveCardSetting}
      t={t}
    />
  );
}
