import { useEffect, useMemo } from 'react';
import { LayoutGrid } from '../icons';
import {
  isCardRemovable as _isCardRemovable,
  isCardHiddenByLogic as _isCardHiddenByLogic,
  isMediaPage as _isMediaPage,
  isSonosPage as _isSonosPage,
  isLightsPage as _isLightsPage,
  isAlarmPage as _isAlarmPage,
  isBatteryPage as _isBatteryPage,
  isAppliancesPage as _isAppliancesPage,
  isRoomExplorerPage as _isRoomExplorerPage,
  isHouse3DPage as _isHouse3DPage,
} from '../utils/cardUtils';
import { getCardSettingsKey as buildCardSettingsKey } from '../utils/cardSettingsKey';
import { readStartPage, resolveResetPage } from '../utils/startPage';

/** @param {any} deps */
export function useDashboardStateCoordinator(deps) {
  const {
    entities,
    pagesConfig,
    pageSettings,
    activePage,
    setActivePage,
    cardSettings,
    hasOpenModal,
    closeAllModals,
    editingPage,
    setEditingPage,
    editMode,
    setEditMode,
    setActiveVacuumId,
    setActiveMowerId,
    setEditCardSettingsKey,
    entityModalActions,
    mediaModalActions,
    managementModalActions,
    t,
  } = deps;

  const entityActions = entityModalActions || {
    setShowCalendarModal: deps.setShowCalendarModal,
    setShowTodoModal: deps.setShowTodoModal,
    setShowWeatherModal: deps.setShowWeatherModal,
    setShowLightModal: deps.setShowLightModal,
    setShowSensorInfoModal: deps.setShowSensorInfoModal,
    setActiveClimateEntityModal: deps.setActiveClimateEntityModal,
    setShowCostModal: deps.setShowCostModal,
    setShowVacuumModal: deps.setShowVacuumModal,
    setShowMowerModal: deps.setShowMowerModal,
    setShowFanModal: deps.setShowFanModal,
    setShowAndroidTVModal: deps.setShowAndroidTVModal,
    setShowAppleTVModal: deps.setShowAppleTVModal,
    setActiveCarModal: deps.setActiveCarModal,
    setShowNordpoolModal: deps.setShowNordpoolModal,
    setShowRoomModal: deps.setShowRoomModal,
    setShowCoverModal: deps.setShowCoverModal,
    setShowAlarmModal: deps.setShowAlarmModal,
    setShowCameraModal: deps.setShowCameraModal,
  };
  const mediaActions = mediaModalActions || {
    setActiveMediaModal: deps.setActiveMediaModal,
    setActiveMediaId: deps.setActiveMediaId,
    setActiveMediaGroupKey: deps.setActiveMediaGroupKey,
    setActiveMediaGroupIds: deps.setActiveMediaGroupIds,
    setActiveMediaSessionSensorIds: deps.setActiveMediaSessionSensorIds,
  };
  const settingsActions = managementModalActions || {
    setShowStatusPillsConfig: deps.setShowStatusPillsConfig,
  };

  const {
    setShowCalendarModal,
    setShowTodoModal,
    setShowWeatherModal,
    setShowLightModal,
    setShowSensorInfoModal,
    setActiveClimateEntityModal,
    setShowCostModal,
    setShowVacuumModal,
    setShowMowerModal,
    setShowFanModal,
    setShowAndroidTVModal,
    setShowAppleTVModal,
    setActiveCarModal,
    setShowNordpoolModal,
    setShowRoomModal,
    setShowCoverModal,
    setShowAlarmModal,
    setShowCameraModal,
  } = entityActions;

  const {
    setActiveMediaModal,
    setActiveMediaId,
    setActiveMediaGroupKey,
    setActiveMediaGroupIds,
    setActiveMediaSessionSensorIds,
  } = mediaActions;
  const { setShowStatusPillsConfig } = settingsActions;

  const popupModalActions = useMemo(
    () => ({
      closeAllModals,
      setShowLightModal,
      setShowSensorInfoModal,
      setActiveClimateEntityModal,
      setShowCostModal,
      setActiveVacuumId,
      setShowVacuumModal,
      setActiveMowerId,
      setShowMowerModal,
      setShowFanModal,
      setShowAndroidTVModal,
      setShowAppleTVModal,
      setActiveCarModal,
      setShowWeatherModal,
      setShowNordpoolModal,
      setShowCalendarModal,
      setShowTodoModal,
      setShowRoomModal,
      setShowCoverModal,
      setShowAlarmModal,
      setShowCameraModal,
      setActiveMediaModal,
      setActiveMediaId,
      setActiveMediaGroupKey,
      setActiveMediaGroupIds,
      setActiveMediaSessionSensorIds,
    }),
    [
      closeAllModals,
      setShowLightModal,
      setShowSensorInfoModal,
      setActiveClimateEntityModal,
      setShowCostModal,
      setActiveVacuumId,
      setShowVacuumModal,
      setActiveMowerId,
      setShowMowerModal,
      setShowFanModal,
      setShowAndroidTVModal,
      setShowAppleTVModal,
      setActiveCarModal,
      setShowWeatherModal,
      setShowNordpoolModal,
      setShowCalendarModal,
      setShowTodoModal,
      setShowRoomModal,
      setShowCoverModal,
      setShowAlarmModal,
      setShowCameraModal,
      setActiveMediaModal,
      setActiveMediaId,
      setActiveMediaGroupKey,
      setActiveMediaGroupIds,
      setActiveMediaSessionSensorIds,
    ]
  );

  const updateCount = Object.values(entities).filter(
    (e) => e.entity_id.startsWith('update.') && e.state === 'on' && !e.attributes.skipped_version
  ).length;

  const resetToHome = () => {
    const target = resolveResetPage({
      startPage: readStartPage(),
      pages: pagesConfig.pages || [],
    });
    const onTarget = activePage === target;
    const noModals = !hasOpenModal() && !editingPage && !editMode;

    if (!onTarget || !noModals) {
      setActivePage(target);
      closeAllModals();
      setActiveVacuumId(null);
      setActiveMowerId?.(null);
      setEditCardSettingsKey(null);
      setEditingPage(null);
      setEditMode(false);
      setShowStatusPillsConfig(false);
      setShowCalendarModal(false);
      setShowTodoModal(null);
      setShowWeatherModal(null);
    }
  };

  useEffect(() => {
    const pages = pagesConfig.pages || [];
    if (activePage !== 'home' && !pages.includes(activePage)) {
      setActivePage('home');
    }
  }, [pagesConfig.pages]); // eslint-disable-line react-hooks/exhaustive-deps

  const pageDefaults = {
    home: { label: t('page.home'), icon: LayoutGrid },
  };
  const pages = (pagesConfig.pages || []).map((id) => ({
    id,
    label: pageDefaults[id]?.label || id,
    icon: pageDefaults[id]?.icon || LayoutGrid,
  }));

  const getCardSettingsKey = (cardId, pageId = activePage) => buildCardSettingsKey(cardId, pageId);

  const cardUtilCtx = { getCardSettingsKey, cardSettings, entities, activePage };
  const isCardRemovable = (cardId, pageId = activePage) =>
    _isCardRemovable(cardId, pageId, cardUtilCtx);
  const isCardHiddenByLogic = (cardId) => _isCardHiddenByLogic(cardId, cardUtilCtx);
  const isMediaPage = (pageId) => _isMediaPage(pageId, pageSettings);
  const isSonosPage = (pageId) => _isSonosPage(pageId, pageSettings);
  const isLightsPage = (pageId) => _isLightsPage(pageId, pageSettings);
  const isAlarmPage = (pageId) => _isAlarmPage(pageId, pageSettings);
  const isBatteryPage = (pageId) => _isBatteryPage(pageId, pageSettings);
  const isAppliancesPage = (pageId) => _isAppliancesPage(pageId, pageSettings);
  const isRoomExplorerPage = (pageId) => _isRoomExplorerPage(pageId, pageSettings);
  const isHouse3DPage = (pageId) => _isHouse3DPage(pageId, pageSettings);
  const hasEnabledPopupTriggers = useMemo(
    () =>
      Object.values(cardSettings || {}).some(
        (settings) => settings?.popupTrigger?.enabled === true
      ),
    [cardSettings]
  );

  return {
    popupModalActions,
    updateCount,
    resetToHome,
    pageDefaults,
    pages,
    getCardSettingsKey,
    isCardRemovable,
    isCardHiddenByLogic,
    isMediaPage,
    isSonosPage,
    isLightsPage,
    isAlarmPage,
    isBatteryPage,
    isAppliancesPage,
    isRoomExplorerPage,
    isHouse3DPage,
    hasEnabledPopupTriggers,
  };
}
