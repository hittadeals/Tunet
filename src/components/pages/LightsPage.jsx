import { memo, useState, useCallback, useRef, useMemo, useEffect } from 'react';
import {
  Lightbulb,
  Power,
  Play,
  Search,
  Sparkles,
  ToggleRight,
  ArrowUpDown,
  X,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Check,
  GripVertical,
  LayoutGrid,
  ListChecks,
  Star,
  Undo2,
  Edit2,
  Settings,
  Sofa,
  MoreHorizontal,
} from '../../icons';
import { getIconComponent } from '../../icons';
import M3Slider from '../ui/M3Slider';
import DeviceArtImage from '../ui/DeviceArtImage';
import DeviceArtPicker from '../ui/DeviceArtPicker';
import IconPicker from '../ui/IconPicker';
import { getAreas } from '../../services/haClient';
import { collapseLightsByDevice } from '../../utils/lightDevices';
import { applyLightExclusions, getCameraDeviceIds } from '../../utils/lightExclusions';
import { resolveEntityArtKey } from '../../config/deviceArt';
import { getLoadedBundleHash } from '../../utils/buildInfo';

const SLIDER_DEBOUNCE_MS = 200;

const SORT_OPTIONS = ['status', 'name-az', 'name-za', 'brightness', 'area', 'manual', 'unavailable'];

// Quick picks for the lamp icon. The values are icon names from `src/icons`.
const LAMP_ICON_PRESETS = [
  { icon: 'LampCeiling', key: 'ceiling' },
  { icon: 'LampFloor', key: 'floor' },
  { icon: 'LampDesk', key: 'table' },
  { icon: 'LampWallUp', key: 'wall' },
  { icon: 'Lightbulb', key: 'bulb' },
  { icon: 'Sparkles', key: 'strip' },
  { icon: 'Sun', key: 'outdoor' },
  { icon: 'Moon', key: 'night' },
];

const isUnavailableState = (state) => state === 'unavailable' || state === 'unknown';

/** Service domain for a tile: lights, switches, virtual switches and scenes. */
const CONTROL_DOMAINS = new Set(['light', 'switch', 'input_boolean', 'scene']);

const getControlDomain = (entityId) => {
  const domain = String(entityId || '').split('.')[0];
  return CONTROL_DOMAINS.has(domain) ? domain : 'light';
};

/**
 * Colour a single entity reports. Groups are handled by `getLightColor`, which
 * intentionally ignores their own (often white) colour.
 */
function getOwnLightColor(entity) {
  const attributes = entity?.attributes || {};
  const hs = attributes.hs_color;
  if (Array.isArray(hs) && hs.length >= 2 && hs[1] > 8) {
    return `hsl(${Math.round(hs[0])}, ${Math.round(Math.max(45, hs[1]))}%, 60%)`;
  }

  const rgb = attributes.rgb_color;
  if (
    Array.isArray(rgb) &&
    rgb.length >= 3 &&
    // Plain white is the default colour Home Assistant reports for lamps that
    // do not expose a real colour (and for many groups). Treat it as "unknown"
    // so the tile uses the same amber accent as the other lamps.
    !(rgb[0] >= 245 && rgb[1] >= 245 && rgb[2] >= 245)
  ) {
    return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
  }

  const kelvin =
    attributes.color_temp_kelvin ||
    (attributes.color_temp ? Math.round(1000000 / attributes.color_temp) : null);
  if (kelvin) {
    if (kelvin < 2700) return '#ff9a3c';
    if (kelvin < 3300) return '#ffb65c';
    if (kelvin < 4500) return '#ffe0b0';
    if (kelvin < 5600) return '#fff3e2';
    return '#dbeafe';
  }

  return null;
}

/** Member entity ids for a light group (`attributes.entity_id`). */
function getMemberEntityIds(entity) {
  const raw = entity?.attributes?.entity_id;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
  }
  return [];
}

/** Light entities that belong to a light group (attributes.entity_id). */
function getMemberLights(entity, entities) {
  return getMemberEntityIds(entity)
    .map((id) => entities?.[id])
    .filter(Boolean);
}

/**
 * Approximate the colour the lamp is currently emitting. For groups, use the
 * first active member so a group tile looks like one of its lamps instead of
 * falling back to plain amber.
 */
function getLightColor(entity) {
  // Groups always use the same fixed amber accent as single lamps. Deriving
  // the accent from members made group buttons look white or blue, while every
  // other lamp stayed orange.
  if (getMemberEntityIds(entity).length > 0) return 'var(--domain-light)';

  return getOwnLightColor(entity) || 'var(--domain-light)';
}

/** Average brightness of a light group when the group entity has none. */
function getLightBrightness(entity, entities) {
  const own = entity?.attributes?.brightness;
  if (Number.isFinite(own)) return own;
  const members = getMemberLights(entity, entities).filter(
    (member) => member.state === 'on' && Number.isFinite(member.attributes?.brightness)
  );
  if (members.length === 0) return 0;
  return Math.round(
    members.reduce((sum, member) => sum + member.attributes.brightness, 0) / members.length
  );
}

const COLOR_MODES = ['hs', 'rgb', 'xy', 'color_temp'];

function supportsColorEntity(entity, entities) {
  const ownModes = entity?.attributes?.supported_color_modes;
  if (ownModes?.some((mode) => COLOR_MODES.includes(mode))) return true;
  return getMemberLights(entity, entities).some((member) =>
    member.attributes?.supported_color_modes?.some((mode) => COLOR_MODES.includes(mode))
  );
}

function isDimmableEntity(entity, entities) {
  const domain = String(entity?.entity_id || '').split('.')[0];
  if (domain !== 'light') return false;
  const ownModes = entity?.attributes?.supported_color_modes;
  if (ownModes) return !ownModes.includes('onoff') || ownModes.length > 1;
  if ((entity?.attributes?.supported_features & 1) === 1) return true;
  return getMemberLights(entity, entities).some((member) => {
    const modes = member.attributes?.supported_color_modes;
    return modes ? !modes.includes('onoff') || modes.length > 1 : (member.attributes?.supported_features & 1) === 1;
  });
}

// ── Individual Light Tile ─────────────────────────────────────────────────────

const LightTile = memo(
  /** @param {{ entity: any, areaName?: string, onToggle: (entityId: string) => void, onBrightness: (entityId: string, value: number) => void, onOpen: (entityId: string) => void, optimisticBrightness?: number, t: (key: string) => string }} props */
  function LightTile({
    entity,
    entities,
    areaName,
    onToggle,
    onBrightness,
    onOpen,
    optimisticBrightness,
    isFavorite,
    onToggleFavorite,
    artKey,
    iconName,
    t,
    index = 0,
    selectMode = false,
    selected = false,
    onSelect,
    manualMode = false,
    dragging = false,
    onDragStart,
    onDragOver,
    onDrop,
  }) {
    const { entity_id, state, attributes } = entity;
    const domain = entity_id.split('.')[0];
    const isLight = domain === 'light';
    const isSwitch = domain === 'input_boolean' || domain === 'switch';
    const isScene = domain === 'scene';
    const isOn = state === 'on' || (isScene && state === 'scening');
    const isUnavailable = state === 'unavailable' || (state === 'unknown' && !isScene);
    const [optimisticOn, setOptimisticOn] = useState(null);
    const [scenePulse, setScenePulse] = useState(false);
    useEffect(() => {
      setOptimisticOn(null);
    }, [state]);
    useEffect(() => {
      if (!scenePulse) return undefined;
      const timer = setTimeout(() => setScenePulse(false), 1200);
      return () => clearTimeout(timer);
    }, [scenePulse]);
    const visualIsOn = isScene ? scenePulse || isOn : (optimisticOn ?? isOn);
    const name = attributes?.friendly_name || entity_id.split('.')[1];
    const brightness = getLightBrightness(entity, entities);
    const brightnessPercent = Math.round(((optimisticBrightness ?? brightness) / 255) * 100);
    const isDimmable = isDimmableEntity(entity, entities);

    const DefaultIcon = isScene ? Sparkles : isSwitch ? ToggleRight : Lightbulb;
    const Icon = iconName ? getIconComponent(iconName) || DefaultIcon : DefaultIcon;

    const subEntities = attributes?.entity_id;
    const isGroup = isLight && Array.isArray(subEntities) && subEntities.length > 0;

    const glow = visualIsOn ? getLightColor(entity, entities) : 'var(--domain-light)';
    const supportsColor = isLight && supportsColorEntity(entity, entities);

    const accent = isScene ? 'var(--domain-scene)' : isSwitch ? 'var(--domain-switch)' : glow;
    const isAccentActive = visualIsOn || isScene;
    const ringPercent = isScene
      ? 100
      : isUnavailable
        ? 0
        : visualIsOn
          ? isDimmable
            ? Math.max(6, brightnessPercent)
            : 100
          : 0;

    const primaryStatus = isScene
      ? t('lights.scene') || 'Scene'
      : isUnavailable
        ? t('status.unavailable') || 'Unavailable'
        : visualIsOn
          ? isDimmable
            ? `${brightnessPercent}%`
            : t('common.on') || 'On'
          : t('common.off') || 'Off';

    const handleToggle = (event) => {
      event?.stopPropagation();
      if (isUnavailable) return;
      if (isScene) {
        setScenePulse(true);
        onToggle(entity_id);
        return;
      }
      setOptimisticOn(!visualIsOn);
      Promise.resolve()
        .then(() => onToggle(entity_id))
        .catch(() => setOptimisticOn(null));
    };

    const handleActivate = (event) => {
      event?.stopPropagation();
      if (selectMode) {
        onSelect?.(entity_id);
        return;
      }
      if (isLight) {
        onOpen(entity_id);
        return;
      }
      handleToggle(event);
    };

    return (
      <div
        onClick={(event) => {
          if (event.target.closest('button, input, [role="button"]')) return;
          handleActivate(event);
        }}
        data-lights-tile={entity_id}
        data-selected={selected ? 'true' : undefined}
        draggable={manualMode && !isUnavailable}
        onDragStart={() => onDragStart?.(entity_id)}
        onDragOver={onDragOver}
        onDrop={(event) => {
          event.preventDefault();
          onDrop?.(entity_id);
        }}
        onDragEnd={() => onDragStart?.(null)}
        className={`glass-texture group relative flex h-full cursor-pointer flex-col overflow-hidden rounded-[1.75rem] border p-3 font-sans transition-all duration-300 hover:-translate-y-0.5 motion-reduce:animate-none motion-reduce:transform-none motion-reduce:transition-none animate-in fade-in sm:p-4 ${
          isUnavailable ? 'opacity-50' : ''
        } ${dragging ? 'opacity-40' : ''} ${
          selected ? 'ring-2 ring-[var(--accent-color)] ring-offset-2 ring-offset-[var(--bg-primary)]' : ''
        } ${manualMode ? 'cursor-grab active:cursor-grabbing' : ''}`}
        style={{
          animationDelay: `${Math.min(index, 20) * 25}ms`,
          background: isAccentActive
            ? `radial-gradient(110% 80% at 0% 0%, color-mix(in srgb, ${accent} 15%, transparent), transparent 62%), color-mix(in srgb, ${accent} 5%, var(--card-bg))`
            : 'linear-gradient(155deg, var(--card-bg), var(--glass-bg))',
          borderColor: isAccentActive
            ? `color-mix(in srgb, ${accent} 34%, var(--surface-border))`
            : 'var(--glass-border)',
          boxShadow: isAccentActive
            ? `0 18px 38px -28px color-mix(in srgb, ${accent} 75%, transparent)`
            : 'none',
        }}
      >
        {manualMode && (
          <span
            className="absolute top-2 left-2 z-20 flex h-5 w-5 items-center justify-center rounded-md bg-[var(--glass-bg)] text-[var(--text-muted)]"
            title={t('lights.dragHandle') || 'Drag to reorder'}
          >
            <GripVertical className="h-3 w-3" />
          </span>
        )}

        <div className="flex items-start gap-2.5">
          <button
            type="button"
            onClick={handleActivate}
            disabled={isUnavailable}
            aria-label={
              isLight
                ? `${name} — ${t('lights.openControls') || 'Open controls'}`
                : `${name} — ${
                    isScene
                      ? t('lights.activate') || 'Activate'
                      : visualIsOn
                        ? t('common.off') || 'Off'
                        : t('common.on') || 'On'
                  }`
            }
            className="flex min-w-0 flex-1 flex-col items-start gap-2.5 rounded-2xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)] disabled:cursor-default sm:flex-row sm:items-center sm:gap-3"
          >
            <span
              aria-hidden="true"
              className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full p-[3px] transition-all duration-300 sm:h-14 sm:w-14"
              style={{
                background:
                  ringPercent > 0
                    ? `conic-gradient(${accent} ${ringPercent}%, color-mix(in srgb, ${accent} 14%, transparent) 0)`
                    : 'color-mix(in srgb, var(--text-primary) 8%, transparent)',
                boxShadow: isAccentActive
                  ? `0 0 24px -8px color-mix(in srgb, ${accent} 70%, transparent)`
                  : undefined,
              }}
            >
              <span
                className="flex h-full w-full items-center justify-center rounded-full border"
                style={{
                  backgroundColor: isAccentActive
                    ? `color-mix(in srgb, ${accent} 12%, var(--card-bg))`
                    : 'var(--glass-bg)',
                  borderColor: isAccentActive
                    ? `color-mix(in srgb, ${accent} 30%, transparent)`
                    : 'var(--glass-border)',
                }}
              >
                {artKey ? (
                  <DeviceArtImage
                    artKey={artKey}
                    active={isAccentActive}
                    className={`light-visual ${isAccentActive ? 'light-visual--on' : 'light-visual--off'} h-9 w-9 object-contain sm:h-10 sm:w-10`}
                    style={{ '--light-glow': accent }}
                  />
                ) : (
                  <Icon
                    className={`light-visual ${isAccentActive ? 'light-visual--on' : 'light-visual--off'} h-5 w-5 sm:h-6 sm:w-6`}
                    style={{
                      color: isAccentActive ? accent : 'var(--text-muted)',
                      '--light-glow': accent,
                    }}
                  />
                )}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] leading-tight font-semibold text-[var(--text-primary)]">
                {name}
              </span>
              {areaName && (
                <span className="mt-1 block truncate text-[11px] leading-tight font-medium text-[var(--text-muted)]">
                  {areaName}
                </span>
              )}
              <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] leading-tight font-bold tracking-wider uppercase"
                  style={
                    visualIsOn
                      ? {
                          backgroundColor: `color-mix(in srgb, ${accent} 18%, transparent)`,
                          color: accent,
                        }
                      : {
                          backgroundColor: 'var(--glass-bg-hover)',
                          color: 'var(--text-muted)',
                        }
                  }
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: visualIsOn ? accent : 'currentColor' }}
                  />
                  {primaryStatus}
                </span>
                {isDimmable && !visualIsOn && !isScene && !isUnavailable && (
                  <span className="text-[10px] font-semibold tabular-nums text-[var(--text-muted)] opacity-75">
                    {brightnessPercent}%
                  </span>
                )}
                {isGroup && subEntities.length > 1 && (
                  <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                    · {subEntities.length} {t('lights.groups')}
                  </span>
                )}
                {visualIsOn && supportsColor && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full ring-2 ring-white/10"
                    style={{ backgroundColor: glow }}
                  />
                )}
              </span>
            </span>
          </button>

          {selectMode ? (
            <span
              aria-hidden="true"
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border-2 transition-colors ${
                selected
                  ? 'border-[var(--accent-color)] bg-[var(--accent-color)] text-[var(--bg-primary)]'
                  : 'border-[var(--surface-border)] bg-[var(--glass-bg)] text-transparent'
              }`}
            >
              <Check className="h-4 w-4" />
            </span>
          ) : (
            <button
              type="button"
              onClick={handleToggle}
              disabled={isUnavailable}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)] sm:h-10 sm:w-10 ${
                visualIsOn
                  ? 'hover:opacity-85'
                  : 'border-[var(--glass-border)] bg-[var(--glass-bg)] text-[var(--text-muted)] hover:bg-[var(--glass-bg-hover)]'
              } ${optimisticOn !== null ? 'opacity-80' : ''}`}
              style={
                visualIsOn
                  ? {
                      backgroundColor: `color-mix(in srgb, ${accent} 22%, transparent)`,
                      borderColor: `color-mix(in srgb, ${accent} 36%, transparent)`,
                      color: accent,
                      boxShadow: `0 0 18px -8px color-mix(in srgb, ${accent} 65%, transparent)`,
                    }
                  : undefined
              }
              aria-label={
                isScene
                  ? `${name}: ${t('lights.activate') || 'Activate'}`
                  : `${name}: ${visualIsOn ? t('common.off') || 'Off' : t('common.on') || 'On'}`
              }
            >
              {isScene ? <Play className="h-4 w-4" /> : <Power className="h-4 w-4" />}
            </button>
          )}
        </div>

        <div className="mt-auto flex items-center gap-2 pt-3">
          {isDimmable ? (
            <div
              className={`min-w-0 flex-1 transition-opacity duration-300 ${visualIsOn ? '' : 'opacity-55'}`}
            >
              <M3Slider
                variant="level"
                min={0}
                max={255}
                step={1}
                value={optimisticBrightness ?? brightness}
                disabled={isUnavailable}
                onChange={(e) => onBrightness(entity_id, parseInt(e.target.value))}
                colorClass="bg-[var(--domain-light)]"
                ariaLabel={t('light.brightness') || 'Brightness'}
              />
            </div>
          ) : (
            <span className="min-w-0 flex-1" />
          )}
          {!selectMode && (
            <button
              type="button"
              onClick={() => onToggleFavorite(entity_id)}
              aria-pressed={isFavorite}
              aria-label={t('light.favorite') || 'Favorite'}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl opacity-75 transition-all duration-200 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)] ${
                isFavorite
                  ? 'bg-[var(--accent-bg)] text-[var(--domain-light)] opacity-100'
                  : 'text-[var(--text-muted)] hover:bg-[var(--glass-bg)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Star className="h-4 w-4" fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
          )}
        </div>
      </div>
    );
  }
);

// ── Compact list tile ─────────────────────────────────────────────────────────

const CompactLightTile = memo(function CompactLightTile({
  entity,
  entities,
  areaName,
  onToggle,
  onBrightness,
  onOpen,
  optimisticBrightness,
  isFavorite,
  onToggleFavorite,
  artKey,
  iconName,
  t,
  selectMode = false,
  selected = false,
  onSelect,
  manualMode = false,
  dragging = false,
  onDragStart,
  onDragOver,
  onDrop,
}) {
  const { entity_id, state, attributes } = entity;
  const domain = entity_id.split('.')[0];
  const isLight = domain === 'light';
  const isSwitch = domain === 'input_boolean' || domain === 'switch';
  const isScene = domain === 'scene';
  const isOn = state === 'on' || (isScene && state === 'scening');
  const isUnavailable = state === 'unavailable' || (state === 'unknown' && !isScene);
  const [optimisticOn, setOptimisticOn] = useState(null);
  const [scenePulse, setScenePulse] = useState(false);
  useEffect(() => {
    setOptimisticOn(null);
  }, [state]);
  useEffect(() => {
    if (!scenePulse) return undefined;
    const timer = setTimeout(() => setScenePulse(false), 1200);
    return () => clearTimeout(timer);
  }, [scenePulse]);
  const visualIsOn = isScene ? scenePulse || isOn : (optimisticOn ?? isOn);
  const name = attributes?.friendly_name || entity_id.split('.')[1];
  const brightness = getLightBrightness(entity, entities);
  const brightnessPercent = Math.round(((optimisticBrightness ?? brightness) / 255) * 100);
  const isDimmable = isDimmableEntity(entity, entities);
  const DefaultIcon = isScene ? Sparkles : isSwitch ? ToggleRight : Lightbulb;
  const Icon = iconName ? getIconComponent(iconName) || DefaultIcon : DefaultIcon;
  const glow = visualIsOn ? getLightColor(entity, entities) : 'var(--domain-light)';
  const accent = isScene ? 'var(--domain-scene)' : isSwitch ? 'var(--domain-switch)' : glow;
  const isAccentActive = visualIsOn || isScene;
  const ringPercent = isScene
    ? 100
    : isUnavailable
      ? 0
      : visualIsOn
        ? isDimmable
          ? Math.max(6, brightnessPercent)
          : 100
        : 0;
  const primaryStatus = isScene
    ? t('lights.scene') || 'Scene'
    : isUnavailable
      ? t('status.unavailable') || 'Unavailable'
      : visualIsOn
        ? isDimmable
          ? `${brightnessPercent}%`
          : t('common.on') || 'On'
        : t('common.off') || 'Off';

  const handleToggle = (event) => {
    event?.stopPropagation();
    if (isUnavailable) return;
    if (isScene) {
      setScenePulse(true);
      onToggle(entity_id);
      return;
    }
    setOptimisticOn(!visualIsOn);
    Promise.resolve()
      .then(() => onToggle(entity_id))
      .catch(() => setOptimisticOn(null));
  };

  const handleActivate = (event) => {
    event?.stopPropagation();
    if (selectMode) {
      onSelect?.(entity_id);
      return;
    }
    if (isLight) {
      onOpen(entity_id);
      return;
    }
    handleToggle(event);
  };

  return (
    <div
      data-lights-tile={entity_id}
      data-selected={selected ? 'true' : undefined}
      draggable={manualMode && !isUnavailable}
      onDragStart={() => onDragStart?.(entity_id)}
      onDragOver={onDragOver}
      onDrop={(event) => {
        event.preventDefault();
        onDrop?.(entity_id);
      }}
      onDragEnd={() => onDragStart?.(null)}
      onClick={(event) => {
        if (event.target.closest('button, input, [role="button"]')) return;
        handleActivate(event);
      }}
      className={`glass-texture group relative cursor-pointer rounded-[1.75rem] border p-3 transition-all duration-300 hover:-translate-y-0.5 motion-reduce:transform-none motion-reduce:transition-none sm:p-4 ${
        isUnavailable ? 'opacity-50' : ''
      } ${dragging ? 'opacity-40' : ''} ${
        selected ? 'ring-2 ring-[var(--accent-color)] ring-offset-2 ring-offset-[var(--bg-primary)]' : ''
      } ${manualMode ? 'cursor-grab active:cursor-grabbing' : ''}`}
      style={{
        borderColor: isAccentActive
          ? `color-mix(in srgb, ${accent} 34%, var(--surface-border))`
          : 'var(--glass-border)',
        background: isAccentActive
          ? `radial-gradient(100% 120% at 0% 0%, color-mix(in srgb, ${accent} 14%, transparent), transparent 60%), color-mix(in srgb, ${accent} 5%, var(--card-bg))`
          : 'linear-gradient(155deg, var(--card-bg), var(--glass-bg))',
        boxShadow: isAccentActive
          ? `0 18px 38px -28px color-mix(in srgb, ${accent} 75%, transparent)`
          : undefined,
      }}
    >
      <div className="flex items-center gap-3">
        {manualMode && (
          <span className="text-[var(--text-muted)]" title={t('lights.dragHandle') || 'Drag to reorder'}>
            <GripVertical className="h-4 w-4" />
          </span>
        )}
        <button
          type="button"
          onClick={handleActivate}
          disabled={isUnavailable}
          aria-label={
            isLight
              ? `${name} — ${t('lights.openControls') || 'Open controls'}`
              : `${name} — ${
                  isScene
                    ? t('lights.activate') || 'Activate'
                    : visualIsOn
                      ? t('common.off') || 'Off'
                      : t('common.on') || 'On'
                }`
          }
          className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)] disabled:cursor-default"
        >
          <span
            aria-hidden="true"
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full p-[3px] transition-all duration-300"
            style={{
              background:
                ringPercent > 0
                  ? `conic-gradient(${accent} ${ringPercent}%, color-mix(in srgb, ${accent} 14%, transparent) 0)`
                  : 'color-mix(in srgb, var(--text-primary) 8%, transparent)',
              boxShadow: isAccentActive
                ? `0 0 20px -8px color-mix(in srgb, ${accent} 70%, transparent)`
                : undefined,
            }}
          >
            <span
              className="flex h-full w-full items-center justify-center rounded-full border"
              style={{
                backgroundColor: isAccentActive
                  ? `color-mix(in srgb, ${accent} 12%, var(--card-bg))`
                  : 'var(--glass-bg)',
                borderColor: isAccentActive
                  ? `color-mix(in srgb, ${accent} 30%, transparent)`
                  : 'var(--glass-border)',
              }}
            >
              {artKey ? (
                <DeviceArtImage
                  artKey={artKey}
                  active={isAccentActive}
                  className={`light-visual ${isAccentActive ? 'light-visual--on' : 'light-visual--off'} h-8 w-8 object-contain`}
                  style={{ '--light-glow': accent }}
                />
              ) : (
                <Icon
                  className={`light-visual ${isAccentActive ? 'light-visual--on' : 'light-visual--off'} h-5 w-5`}
                  style={{
                    color: isAccentActive ? accent : 'var(--text-muted)',
                    '--light-glow': accent,
                  }}
                />
              )}
            </span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] leading-tight font-semibold text-[var(--text-primary)]">
              {name}
            </span>
            <span className="mt-1 flex min-w-0 items-center gap-1.5 truncate text-[11px] font-medium text-[var(--text-muted)]">
              {areaName && <span className="truncate">{areaName}</span>}
              {areaName && <span aria-hidden="true">·</span>}
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold tracking-wider uppercase"
                style={
                  visualIsOn
                    ? {
                        backgroundColor: `color-mix(in srgb, ${accent} 18%, transparent)`,
                        color: accent,
                      }
                    : {
                        backgroundColor: 'var(--glass-bg-hover)',
                        color: 'var(--text-muted)',
                      }
                }
              >
                {primaryStatus}
              </span>
              {isDimmable && !visualIsOn && !isScene && !isUnavailable && (
                <span className="shrink-0 text-[10px] tabular-nums opacity-70">
                  {brightnessPercent}%
                </span>
              )}
            </span>
          </span>
        </button>
        {selectMode ? (
          <span
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border-2 ${
              selected
                ? 'border-[var(--accent-color)] bg-[var(--accent-color)] text-[var(--bg-primary)]'
                : 'border-[var(--surface-border)] text-transparent'
            }`}
          >
            <Check className="h-4 w-4" />
          </span>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onToggleFavorite(entity_id)}
              aria-pressed={isFavorite}
              aria-label={t('light.favorite') || 'Favorite'}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl opacity-75 transition-all duration-200 hover:opacity-100 ${
                isFavorite
                  ? 'bg-[var(--accent-bg)] text-[var(--domain-light)] opacity-100'
                  : 'text-[var(--text-muted)] hover:bg-[var(--glass-bg)]'
              }`}
            >
              <Star className="h-4 w-4" fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={handleToggle}
              disabled={isUnavailable}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border transition-all duration-300 ${
                visualIsOn
                  ? 'hover:opacity-85'
                  : 'border-[var(--glass-border)] bg-[var(--glass-bg)] text-[var(--text-muted)]'
              }`}
              style={
                visualIsOn
                  ? {
                      backgroundColor: `color-mix(in srgb, ${accent} 22%, transparent)`,
                      borderColor: `color-mix(in srgb, ${accent} 36%, transparent)`,
                      color: accent,
                      boxShadow: `0 0 18px -8px color-mix(in srgb, ${accent} 65%, transparent)`,
                    }
                  : undefined
              }
              aria-label={
                isScene
                  ? `${name}: ${t('lights.activate') || 'Activate'}`
                  : `${name}: ${visualIsOn ? t('common.off') || 'Off' : t('common.on') || 'On'}`
              }
            >
              {isScene ? <Play className="h-4 w-4" /> : <Power className="h-4 w-4" />}
            </button>
          </>
        )}
      </div>
      {isDimmable && (
        <div
          className={`mt-3 transition-opacity duration-300 ${visualIsOn ? '' : 'opacity-55'}`}
        >
          <M3Slider
            variant="level"
            min={0}
            max={255}
            step={1}
            value={optimisticBrightness ?? brightness}
            disabled={isUnavailable}
            onChange={(e) => onBrightness(entity_id, parseInt(e.target.value))}
            colorClass="bg-[var(--domain-light)]"
            ariaLabel={t('light.brightness') || 'Brightness'}
          />
        </div>
      )}
    </div>
  );
});

// ── Sort Dropdown ────────────────────────────────────────────────────────────

const SortDropdown = memo(
  /** @param {{ sortMode: string, onSortChange: (mode: string) => void, t: (key: string) => string }} props */
  function SortDropdown({ sortMode, onSortChange, t }) {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);

    useEffect(() => {
      if (!open) return;
      const handleClick = (e) => {
        if (ref.current && !ref.current.contains(e.target)) setOpen(false);
      };
      document.addEventListener('mousedown', handleClick);
      return () => document.removeEventListener('mousedown', handleClick);
    }, [open]);

    return (
      <div className="relative" ref={ref}>
        <button
          onClick={() => setOpen((o) => !o)}
          className="group popup-surface popup-surface-hover flex items-center gap-2 rounded-2xl px-4 py-2.5 transition-all active:scale-95"
        >
          <ArrowUpDown className="h-3.5 w-3.5 text-[var(--text-muted)] transition-colors group-hover:text-[var(--accent-color)]" />
          <span className="text-xs font-bold tracking-widest text-[var(--text-secondary)] uppercase italic">
            {t(`lights.sort.${sortMode}`) || sortMode}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-500 ${open ? 'rotate-180' : ''}`}
          />
        </button>

        {open && (
          <div
            className="absolute right-0 z-50 mt-2 min-w-[10rem] overflow-hidden rounded-2xl border shadow-2xl"
            style={{ backgroundColor: 'var(--modal-bg)', borderColor: 'var(--glass-border)' }}
          >
            {SORT_OPTIONS.map((key) => {
              const active = key === sortMode;
              return (
                <button
                  key={key}
                  onClick={() => {
                    onSortChange(key);
                    setOpen(false);
                  }}
                  className={`w-full px-5 py-3 text-left text-xs font-bold tracking-widest uppercase transition-all ${
                    active
                      ? 'text-[var(--accent-color)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                  style={{ backgroundColor: active ? 'var(--accent-bg)' : 'transparent' }}
                >
                  {t(`lights.sort.${key}`) || key}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);

// ── Main Lights Page ──────────────────────────────────────────────────────────

function LightsPage({
  entities,
  callService,
  conn,
  pageSettings,
  pageId,
  savePageSetting,
  customArt = {},
  customIcons = {},
  saveCustomArt,
  saveCustomIcon,
  setShowLightModal,
  t,
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortMode, setSortMode] = useState(
    () => pageSettings?.[pageId]?.lightsSort || 'area'
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsQuery, setSettingsQuery] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [menuConfirm, setMenuConfirm] = useState(null);
  const [viewMode, setViewMode] = useState(
    () => pageSettings?.[pageId]?.lightsView || 'areas'
  );
  const [showSegments, setShowSegments] = useState(
    () => pageSettings?.[pageId]?.lightsShowSegments === true
  );
  const [activeArea, setActiveArea] = useState(null);
  const [selectMode, setSelectMode] = useState(false);
  const [multiSelected, setMultiSelected] = useState(() => new Set());
  const [collapsedAreas, setCollapsedAreas] = useState(() => new Set());
  const [manualOrder, setManualOrder] = useState(
    () => pageSettings?.[pageId]?.lightsOrder || []
  );
  const [draggingId, setDraggingId] = useState(null);
  // Hidden devices are stored as an exclusion list so lamps added later are
  // visible automatically. `null` means nothing has been hidden yet.
  const [hiddenIds, setHiddenIds] = useState(() => {
    const saved = pageSettings?.[pageId]?.lightsHidden;
    return Array.isArray(saved) ? saved : null;
  });
  const [favorites, setFavorites] = useState(
    () => pageSettings?.[pageId]?.lightsFavorites || []
  );
  const [areas, setAreas] = useState([]);
  const [optimistic, setOptimistic] = useState({});
  const [undoAllOff, setUndoAllOff] = useState(null);
  const debounceRefs = useRef({});
  const undoTimerRef = useRef(null);
  const searchInputRef = useRef(null);
  const actionsMenuRef = useRef(null);

  useEffect(() => {
    const handleSearchShortcut = (event) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.matches('input, textarea, select') || target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', handleSearchShortcut);
    return () => window.removeEventListener('keydown', handleSearchShortcut);
  }, []);

  useEffect(() => () => clearTimeout(undoTimerRef.current), []);

  useEffect(() => {
    if (!settingsOpen && !selectMode) return undefined;
    const handleKey = (event) => {
      if (event.key !== 'Escape') return;
      setSettingsOpen(false);
      setSelectMode(false);
      setMultiSelected(new Set());
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [settingsOpen, selectMode]);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!actionsMenuOpen) return undefined;
    const handleClick = (event) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(event.target)) {
        setActionsMenuOpen(false);
        setMenuConfirm(null);
      }
    };
    const handleKey = (event) => {
      if (event.key === 'Escape') {
        setActionsMenuOpen(false);
        setMenuConfirm(null);
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [actionsMenuOpen]);

  // Fetch areas for grouping, and keep the list fresh when rooms are added or
  // renamed in Home Assistant. Area changes are not part of subscribeEntities.
  useEffect(() => {
    if (!conn) return undefined;
    let cancelled = false;
    let debounceTimer = null;

    const loadAreas = () => {
      getAreas(conn)
        .then((result) => {
          if (!cancelled) setAreas(result);
        })
        .catch(() => {});
    };

    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(loadAreas, 500);
    };

    const handleVisibilityChange = () => {
      if (globalThis.document?.visibilityState === 'visible') scheduleRefresh();
    };

    loadAreas();
    globalThis.window?.addEventListener('focus', scheduleRefresh);
    globalThis.document?.addEventListener('visibilitychange', handleVisibilityChange);
    const intervalId = setInterval(loadAreas, 5 * 60_000);

    return () => {
      cancelled = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(intervalId);
      globalThis.window?.removeEventListener('focus', scheduleRefresh);
      globalThis.document?.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [conn]);

  // Build area lookup from enriched entity attributes
  const areaMap = useMemo(() => {
    const map = new Map();
    areas.forEach((a) => map.set(a.area_id, a.name || a.area_id));
    return map;
  }, [areas]);

  const handleSortChange = useCallback(
    (mode) => {
      setSortMode(mode);
      if (savePageSetting && pageId) savePageSetting(pageId, 'lightsSort', mode);
    },
    [savePageSetting, pageId]
  );

  const handleViewChange = useCallback(
    (mode) => {
      setViewMode(mode);
      if (mode !== 'areas') setActiveArea(null);
      if (savePageSetting && pageId) savePageSetting(pageId, 'lightsView', mode);
    },
    [savePageSetting, pageId]
  );

  const handleToggleSegments = useCallback(() => {
    setShowSegments((current) => {
      const next = !current;
      if (savePageSetting && pageId) savePageSetting(pageId, 'lightsShowSegments', next);
      return next;
    });
  }, [savePageSetting, pageId]);

  const handleToggleSelectMode = useCallback(() => {
    setSelectMode((value) => {
      if (value) setMultiSelected(new Set());
      return !value;
    });
  }, []);

  const handleTileSelect = useCallback((entityId) => {
    setMultiSelected((prev) => {
      const next = new Set(prev);
      if (next.has(entityId)) next.delete(entityId);
      else next.add(entityId);
      return next;
    });
  }, []);

  const handleCollapseArea = useCallback((areaName) => {
    setCollapsedAreas((prev) => {
      const next = new Set(prev);
      if (next.has(areaName)) next.delete(areaName);
      else next.add(areaName);
      return next;
    });
  }, []);

  // Get area name for a light entity using enriched attributes
  const getAreaName = useCallback(
    (entity) => {
      const a = entity.attributes || {};
      if (a.area_id && areaMap.has(a.area_id)) return areaMap.get(a.area_id);
      if (a.area_name) return a.area_name;
      return null;
    },
    [areaMap]
  );

  // Lamps, virtual switches and scenes can all live on this page.
  const allDevices = useMemo(
    () =>
      Object.values(entities).filter((e) => {
        if (e.state === undefined) return false;
        const domain = e.entity_id.split('.')[0];
        return domain === 'light' || domain === 'switch' || domain === 'input_boolean' || domain === 'scene';
      }),
    [entities]
  );
  const hiddenSet = useMemo(() => new Set(hiddenIds ?? []), [hiddenIds]);
  const excludedAreas = pageSettings?.[pageId]?.lightsExcludedAreas;
  const hideCameraDevices = pageSettings?.[pageId]?.lightsHideCameraDevices !== false;
  const cameraDeviceIds = useMemo(() => getCameraDeviceIds(entities), [entities]);
  const exclusions = useMemo(
    () =>
      applyLightExclusions(allDevices, {
        excludedAreas: Array.isArray(excludedAreas) ? excludedAreas : [],
        cameraDeviceIds,
        hideCameraDevices,
      }),
    [allDevices, excludedAreas, cameraDeviceIds, hideCameraDevices]
  );
  const availableLights = useMemo(
    () => exclusions.devices.filter((entity) => !hiddenSet.has(entity.entity_id)),
    [exclusions, hiddenSet]
  );
  // One tile per physical device by default; segments are opt-in.
  const visibleLights = useMemo(
    () => collapseLightsByDevice(availableLights, { showSegments }),
    [availableLights, showSegments]
  );

  const domainCounts = useMemo(() => {
    const counts = { light: 0, switch: 0, input_boolean: 0, scene: 0 };
    allDevices.forEach((entity) => {
      const domain = entity.entity_id.split('.')[0];
      if (domain in counts) counts[domain] += 1;
    });
    return counts;
  }, [allDevices]);
  const entityCount = useMemo(() => Object.keys(entities || {}).length, [entities]);
  const collapsedCount = availableLights.length - visibleLights.length;
  const loadedBundleHash = useMemo(() => getLoadedBundleHash(), []);

  // One-time migration of the old inclusion list (`lightsSelection`) into the
  // exclusion list. Devices the user had not selected stay hidden; anything
  // added from now on is not in the list and therefore visible.
  const legacySelection = pageSettings?.[pageId]?.lightsSelection;
  useEffect(() => {
    if (hiddenIds !== null || !Array.isArray(legacySelection) || allDevices.length === 0) {
      return;
    }
    const selected = new Set(legacySelection);
    const migrated = allDevices
      .map((entity) => entity.entity_id)
      .filter((entityId) => !selected.has(entityId));
    setHiddenIds(migrated);
    if (savePageSetting && pageId) savePageSetting(pageId, 'lightsHidden', migrated);
  }, [hiddenIds, legacySelection, allDevices, savePageSetting, pageId]);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  // Filter by search only; the status/favorites filters were removed to keep
  // the page calm. Favorites are still pinned to the top via the sorter.
  const filteredLights = useMemo(() => {
    const base = visibleLights;
    if (!searchTerm.trim()) return base;
    const term = searchTerm.toLowerCase();
    return base.filter((e) => {
      const name = (e.attributes?.friendly_name || e.entity_id).toLowerCase();
      const area = (getAreaName(e) || '').toLowerCase();
      return name.includes(term) || area.includes(term) || e.entity_id.toLowerCase().includes(term);
    });
  }, [visibleLights, searchTerm, getAreaName]);

  // Sort lights
  const sortedLights = useMemo(() => {
    const list = [...filteredLights];
    const sorters = {
      status: (a, b) => {
        const aOn = a.state === 'on' ? 0 : 1;
        const bOn = b.state === 'on' ? 0 : 1;
        if (aOn !== bOn) return aOn - bOn;
        const aBr = a.attributes?.brightness || 0;
        const bBr = b.attributes?.brightness || 0;
        if (aBr !== bBr) return bBr - aBr;
        const aName = a.attributes?.friendly_name || a.entity_id;
        const bName = b.attributes?.friendly_name || b.entity_id;
        return aName.localeCompare(bName);
      },
      'name-az': (a, b) => {
        const aName = a.attributes?.friendly_name || a.entity_id;
        const bName = b.attributes?.friendly_name || b.entity_id;
        return aName.localeCompare(bName);
      },
      'name-za': (a, b) => {
        const aName = a.attributes?.friendly_name || a.entity_id;
        const bName = b.attributes?.friendly_name || b.entity_id;
        return bName.localeCompare(aName);
      },
      brightness: (a, b) => {
        const aBr = a.state === 'on' ? a.attributes?.brightness || 0 : -1;
        const bBr = b.state === 'on' ? b.attributes?.brightness || 0 : -1;
        if (aBr !== bBr) return bBr - aBr;
        const aName = a.attributes?.friendly_name || a.entity_id;
        const bName = b.attributes?.friendly_name || b.entity_id;
        return aName.localeCompare(bName);
      },
      area: (a, b) => {
        const aArea = getAreaName(a) || '\uffff';
        const bArea = getAreaName(b) || '\uffff';
        if (aArea !== bArea) return aArea.localeCompare(bArea);
        const aOn = a.state === 'on' ? 0 : 1;
        const bOn = b.state === 'on' ? 0 : 1;
        if (aOn !== bOn) return aOn - bOn;
        const aName = a.attributes?.friendly_name || a.entity_id;
        const bName = b.attributes?.friendly_name || b.entity_id;
        return aName.localeCompare(bName);
      },
      unavailable: (a, b) => {
        const aUn = isUnavailableState(a.state) ? 0 : 1;
        const bUn = isUnavailableState(b.state) ? 0 : 1;
        if (aUn !== bUn) return aUn - bUn;
        const aName = a.attributes?.friendly_name || a.entity_id;
        const bName = b.attributes?.friendly_name || b.entity_id;
        return aName.localeCompare(bName);
      },
      manual: (a, b) => {
        const aIndex = manualOrder.indexOf(a.entity_id);
        const bIndex = manualOrder.indexOf(b.entity_id);
        if (aIndex === -1 && bIndex === -1) {
          const aName = a.attributes?.friendly_name || a.entity_id;
          const bName = b.attributes?.friendly_name || b.entity_id;
          return aName.localeCompare(bName);
        }
        if (aIndex === -1) return 1;
        if (bIndex === -1) return -1;
        return aIndex - bIndex;
      },
    };
    list.sort(sorters[sortMode] || sorters.status);
    if (sortMode !== 'manual') {
      list.sort(
        (a, b) => Number(favoriteSet.has(b.entity_id)) - Number(favoriteSet.has(a.entity_id))
      );
    }
    return list;
  }, [filteredLights, sortMode, getAreaName, favoriteSet, manualOrder]);

  const favoriteLights = useMemo(
    () => sortedLights.filter((e) => favoriteSet.has(e.entity_id)),
    [sortedLights, favoriteSet]
  );
  const remainingLights = useMemo(
    () => sortedLights.filter((e) => !favoriteSet.has(e.entity_id)),
    [sortedLights, favoriteSet]
  );
  const showFavoritesSection = favoriteLights.length > 0 && sortMode !== 'manual';

  // Group by area (favorites have their own section above)
  const areaGroups = useMemo(() => {
    if (sortMode !== 'area') return null;
    const result = new Map();
    remainingLights.forEach((e) => {
      const area = getAreaName(e) || t('lights.noArea') || 'Other';
      if (!result.has(area)) result.set(area, []);
      result.get(area).push(e);
    });
    return result;
  }, [sortMode, remainingLights, getAreaName, t]);

  // Rooms view: areas in registry order, lights without an area last.
  const areaSections = useMemo(() => {
    const groups = new Map();
    sortedLights.forEach((entity) => {
      const name = getAreaName(entity) || t('lights.noArea') || 'Other';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(entity);
    });
    const order = new Map(areas.map((area, index) => [area.name || area.area_id, index]));
    return [...groups.entries()].sort(([aName], [bName]) => {
      const aIndex = order.has(aName) ? order.get(aName) : Number.MAX_SAFE_INTEGER;
      const bIndex = order.has(bName) ? order.get(bName) : Number.MAX_SAFE_INTEGER;
      if (aIndex !== bIndex) return aIndex - bIndex;
      return aName.localeCompare(bName);
    });
  }, [sortedLights, areas, getAreaName, t]);

  const activeAreaSection = useMemo(
    () =>
      viewMode === 'areas' && activeArea
        ? areaSections.find(([name]) => name === activeArea) || null
        : null,
    [viewMode, activeArea, areaSections]
  );

  const sceneQuickActions = useMemo(
    () => availableLights.filter((e) => e.entity_id.startsWith('scene.')).slice(0, 10),
    [availableLights]
  );

  const ambientColors = useMemo(() => {
    const colors = [];
    for (const entity of sortedLights) {
      if (entity.state !== 'on') continue;
      colors.push(
        entity.entity_id.startsWith('scene.') ? 'var(--domain-scene)' : getLightColor(entity, entities)
      );
      if (colors.length >= 3) break;
    }
    return colors;
  }, [sortedLights, entities]);

  const onCount = filteredLights.filter((e) => e.state === 'on').length;
  const totalCount = filteredLights.length;

  const handleToggle = useCallback(
    (entityId) => {
      const domain = getControlDomain(entityId);
      return callService(domain, domain === 'scene' ? 'turn_on' : 'toggle', {
        entity_id: entityId,
      });
    },
    [callService]
  );

  const handleOpen = useCallback(
    (entityId) => {
      if (getControlDomain(entityId) !== 'light') return;
      if (setShowLightModal) setShowLightModal(entityId);
    },
    [setShowLightModal]
  );

  const handleToggleFavorite = useCallback(
    (entityId) => {
      setFavorites((prev) => {
        const next = prev.includes(entityId)
          ? prev.filter((id) => id !== entityId)
          : [...prev, entityId];
        if (savePageSetting && pageId) savePageSetting(pageId, 'lightsFavorites', next);
        return next;
      });
    },
    [savePageSetting, pageId]
  );

  const handleBrightness = useCallback(
    (entityId, val) => {
      setOptimistic((prev) => ({ ...prev, [entityId]: val }));
      clearTimeout(debounceRefs.current[entityId]);
      debounceRefs.current[entityId] = setTimeout(() => {
        callService('light', 'turn_on', { entity_id: entityId, brightness: val });
      }, SLIDER_DEBOUNCE_MS);
    },
    [callService]
  );

  const handleAllOff = useCallback(() => {
    const targets = filteredLights.filter(
      (e) => e.state === 'on' && !e.entity_id.startsWith('scene.')
    );
    if (targets.length === 0) return;
    setUndoAllOff({
      lights: targets.map((e) => ({
        entity_id: e.entity_id,
        domain: getControlDomain(e.entity_id),
        brightness: e.attributes?.brightness,
      })),
    });
    clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => setUndoAllOff(null), 6000);
    targets.forEach((e) =>
      callService(getControlDomain(e.entity_id), 'turn_off', { entity_id: e.entity_id })
    );
  }, [filteredLights, callService]);

  const handleUndoAllOff = useCallback(() => {
    if (!undoAllOff) return;
    undoAllOff.lights.forEach(({ entity_id, domain, brightness }) => {
      callService(domain || 'light', 'turn_on', {
        entity_id,
        ...(domain === 'light' && Number.isFinite(brightness) ? { brightness } : {}),
      });
    });
    setUndoAllOff(null);
    clearTimeout(undoTimerRef.current);
  }, [undoAllOff, callService]);

  const handleAllOn = useCallback(() => {
    filteredLights
      .filter(
        (e) =>
          e.state !== 'on' &&
          !isUnavailableState(e.state) &&
          !e.entity_id.startsWith('scene.')
      )
      .forEach((e) =>
        callService(getControlDomain(e.entity_id), 'turn_on', { entity_id: e.entity_id })
      );
  }, [filteredLights, callService]);

  const handleAreaOff = useCallback(
    (lights) => {
      lights
        .filter((e) => e.state === 'on' && !e.entity_id.startsWith('scene.'))
        .forEach((e) =>
          callService(getControlDomain(e.entity_id), 'turn_off', { entity_id: e.entity_id })
        );
    },
    [callService]
  );

  const handleAreaPower = useCallback(
    (lights) => {
      const hasOn = lights.some((e) => e.state === 'on' && !e.entity_id.startsWith('scene.'));
      if (hasOn) {
        handleAreaOff(lights);
        return;
      }
      lights
        .filter(
          (e) =>
            e.state !== 'on' &&
            !isUnavailableState(e.state) &&
            !e.entity_id.startsWith('scene.')
        )
        .forEach((e) =>
          callService(getControlDomain(e.entity_id), 'turn_on', { entity_id: e.entity_id })
        );
    },
    [callService, handleAreaOff]
  );

  const handleMultiOn = useCallback(() => {
    availableLights
      .filter(
        (e) =>
          multiSelected.has(e.entity_id) &&
          !e.entity_id.startsWith('scene.') &&
          e.state !== 'on' &&
          !isUnavailableState(e.state)
      )
      .forEach((e) =>
        callService(getControlDomain(e.entity_id), 'turn_on', { entity_id: e.entity_id })
      );
  }, [availableLights, multiSelected, callService]);

  const handleMultiOff = useCallback(() => {
    availableLights
      .filter(
        (e) => multiSelected.has(e.entity_id) && !e.entity_id.startsWith('scene.') && e.state === 'on'
      )
      .forEach((e) =>
        callService(getControlDomain(e.entity_id), 'turn_off', { entity_id: e.entity_id })
      );
  }, [availableLights, multiSelected, callService]);

  const handleDragStart = useCallback((entityId) => {
    setDraggingId(entityId);
  }, []);

  const handleDragOver = useCallback((event) => {
    event.preventDefault();
  }, []);

  const handleDrop = useCallback(
    (targetId) => {
      const sourceId = draggingId;
      setDraggingId(null);
      if (!sourceId || sourceId === targetId) return;
      const ids = sortedLights.map((e) => e.entity_id);
      const from = ids.indexOf(sourceId);
      const to = ids.indexOf(targetId);
      if (from === -1 || to === -1) return;
      ids.splice(from, 1);
      ids.splice(to, 0, sourceId);
      setManualOrder(ids);
      setSortMode('manual');
      if (savePageSetting && pageId) {
        savePageSetting(pageId, 'lightsOrder', ids);
        savePageSetting(pageId, 'lightsSort', 'manual');
      }
    },
    [draggingId, sortedLights, savePageSetting, pageId]
  );

  useEffect(() => {
    if (sortMode !== 'manual' || manualOrder.length > 0) return;
    const ids = sortedLights.map((e) => e.entity_id);
    setManualOrder(ids);
    if (savePageSetting && pageId) savePageSetting(pageId, 'lightsOrder', ids);
  }, [sortMode, manualOrder.length, sortedLights, savePageSetting, pageId]);

  const saveHidden = (next) => {
    setHiddenIds(next);
    if (savePageSetting && pageId) savePageSetting(pageId, 'lightsHidden', next);
  };

  const toggleDevice = (entityId) => {
    const next = new Set(hiddenIds ?? []);
    if (next.has(entityId)) next.delete(entityId);
    else next.add(entityId);
    saveHidden(allDevices.map((entity) => entity.entity_id).filter((id) => next.has(id)));
  };

  const selectAllDevices = () => saveHidden([]);

  const getArtKey = (entity) => resolveEntityArtKey(entity.entity_id, entity, customArt);

  const getIconName = (entity) =>
    customIcons?.[entity.entity_id] || entity.attributes?.icon || null;

  const updateIcon = (entityId, iconName) => {
    saveCustomIcon?.(entityId, iconName || '');
  };

  const updateArt = (entityId, artKey) => {
    saveCustomArt?.(entityId, artKey);
  };

  const settingsLights = useMemo(() => {
    const query = settingsQuery.trim().toLowerCase();
    if (!query) return allDevices;
    return allDevices.filter((entity) => {
      const name = (entity.attributes?.friendly_name || entity.entity_id).toLowerCase();
      const area = (getAreaName(entity) || '').toLowerCase();
      return name.includes(query) || area.includes(query);
    });
  }, [allDevices, settingsQuery, getAreaName]);

  const renderTile = (entity, index) => (
    <LightTile
      key={entity.entity_id}
      entity={entity}
      entities={entities}
      areaName={getAreaName(entity)}
      onToggle={handleToggle}
      onBrightness={handleBrightness}
      onOpen={handleOpen}
      optimisticBrightness={optimistic[entity.entity_id]}
      isFavorite={favorites.includes(entity.entity_id)}
      onToggleFavorite={handleToggleFavorite}
      artKey={getArtKey(entity)}
      iconName={getIconName(entity)}
      t={t}
      index={index}
      selectMode={selectMode}
      selected={multiSelected.has(entity.entity_id)}
      onSelect={handleTileSelect}
      manualMode={sortMode === 'manual' && !selectMode}
      dragging={draggingId === entity.entity_id}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    />
  );

  const renderCompactRow = (entity, index) => (
    <CompactLightTile
      key={entity.entity_id}
      entity={entity}
      entities={entities}
      areaName={getAreaName(entity)}
      onToggle={handleToggle}
      onBrightness={handleBrightness}
      onOpen={handleOpen}
      optimisticBrightness={optimistic[entity.entity_id]}
      isFavorite={favorites.includes(entity.entity_id)}
      onToggleFavorite={handleToggleFavorite}
      artKey={getArtKey(entity)}
      iconName={getIconName(entity)}
      t={t}
      index={index}
      selectMode={selectMode}
      selected={multiSelected.has(entity.entity_id)}
      onSelect={handleTileSelect}
      manualMode={sortMode === 'manual' && !selectMode}
      dragging={draggingId === entity.entity_id}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    />
  );

  const renderGrid = (lights) =>
    viewMode === 'compact' ? (
      <div className="space-y-2">
        {lights.map((entity, index) => renderCompactRow(entity, index))}
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {lights.map((entity, index) => renderTile(entity, index))}
      </div>
    );

  const renderAreaOverview = () => (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
      {areaSections.map(([areaName, lights]) => {
        const onInArea = lights.filter((e) => e.state === 'on').length;
        const isActive = onInArea > 0;
        const litLamp =
          lights.find((e) => e.state === 'on' && e.entity_id.startsWith('light.')) ||
          lights.find((e) => e.state === 'on');
        const roomAccent = litLamp
          ? litLamp.entity_id.startsWith('scene.')
            ? 'var(--domain-scene)'
            : getLightColor(litLamp, entities)
          : 'var(--domain-light)';
        const controllable = lights.filter((e) => !e.entity_id.startsWith('scene.'));
        const hasControllable = controllable.some((e) => !isUnavailableState(e.state));
        const previewLights = lights.slice(0, 4);
        const previewCellClass =
          previewLights.length === 1
            ? 'h-10 w-10'
            : previewLights.length === 2
              ? 'h-6 w-6'
              : 'h-[22px] w-[22px]';
        const roomPowerLabel = `${isActive ? t('lights.allOff') || 'All off' : t('lights.allOn') || 'All on'}: ${areaName}`;
        return (
          <div
            key={areaName}
            className="glass-texture group relative overflow-hidden rounded-[2rem] border transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transform-none motion-reduce:transition-none"
            style={{
              borderColor: isActive
                ? `color-mix(in srgb, ${roomAccent} 38%, var(--glass-border))`
                : 'var(--glass-border)',
              background: isActive
                ? `radial-gradient(120% 100% at 0% 0%, color-mix(in srgb, ${roomAccent} 16%, transparent), transparent 62%), color-mix(in srgb, ${roomAccent} 5%, var(--card-bg))`
                : 'linear-gradient(155deg, var(--card-bg), var(--glass-bg))',
              boxShadow: isActive
                ? `0 20px 42px -30px color-mix(in srgb, ${roomAccent} 75%, transparent)`
                : undefined,
            }}
          >
            {isActive && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -top-12 -right-12 h-32 w-32 rounded-full opacity-30 blur-3xl"
                style={{ backgroundColor: roomAccent }}
              />
            )}
            <button
              type="button"
              onClick={() => setActiveArea(areaName)}
              aria-label={`${areaName}: ${onInArea} ${t('common.on') || 'on'} / ${lights.length}`}
              className="relative flex w-full flex-col p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)] sm:pr-28"
            >
              <span
                aria-hidden="true"
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border p-2 transition-colors duration-300"
                style={{
                  backgroundColor: isActive
                    ? `color-mix(in srgb, ${roomAccent} 12%, var(--glass-bg))`
                    : 'var(--glass-bg)',
                  borderColor: isActive
                    ? `color-mix(in srgb, ${roomAccent} 32%, var(--glass-border))`
                    : 'var(--glass-border)',
                }}
              >
                <span
                  className={`grid gap-1 ${previewLights.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}
                >
                  {previewLights.map((entity) => {
                    const entityOn = entity.state === 'on';
                    const isScene = entity.entity_id.startsWith('scene.');
                    const isSwitch =
                      entity.entity_id.startsWith('switch.') ||
                      entity.entity_id.startsWith('input_boolean.');
                    const color = entityOn
                      ? isScene
                        ? 'var(--domain-scene)'
                        : getLightColor(entity, entities)
                      : 'var(--text-muted)';
                    const artKey = getArtKey(entity);
                    const customIcon = getIconName(entity);
                    const DefaultIcon = isScene ? Sparkles : isSwitch ? ToggleRight : Lightbulb;
                    const PreviewIcon = customIcon
                      ? getIconComponent(customIcon) || DefaultIcon
                      : DefaultIcon;
                    return (
                      <span
                        key={entity.entity_id}
                        className={`${previewCellClass} flex items-center justify-center rounded-lg ${
                          entityOn ? '' : 'opacity-60'
                        }`}
                        style={
                          entityOn
                            ? { backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)` }
                            : undefined
                        }
                      >
                        {artKey ? (
                          <DeviceArtImage
                            artKey={artKey}
                            active={entityOn}
                            className={`light-visual ${entityOn ? 'light-visual--on' : 'light-visual--off'} h-full w-full object-contain`}
                            style={{ '--light-glow': color }}
                          />
                        ) : (
                          <PreviewIcon
                            className={`light-visual ${entityOn ? 'light-visual--on' : 'light-visual--off'} h-[70%] w-[70%]`}
                            style={{
                              color: entityOn ? color : 'var(--text-muted)',
                              '--light-glow': color,
                            }}
                          />
                        )}
                      </span>
                    );
                  })}
                </span>
              </span>
              <p className="relative mt-3.5 truncate text-base leading-tight font-semibold text-[var(--text-primary)]">
                {areaName}
              </p>
              <div className="relative mt-2.5 flex items-center gap-2">
                <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--glass-bg-hover)]">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${lights.length ? (onInArea / lights.length) * 100 : 0}%`,
                      backgroundColor: roomAccent,
                      opacity: isActive ? 1 : 0.35,
                    }}
                  />
                </div>
                <span className="shrink-0 text-[11px] font-bold tabular-nums text-[var(--text-secondary)]">
                  {onInArea}/{lights.length}
                </span>
              </div>
            </button>
            {hasControllable && (
              <button
                type="button"
                onClick={() => handleAreaPower(lights)}
                aria-label={roomPowerLabel}
                title={roomPowerLabel}
                className={`absolute top-3.5 right-3.5 z-10 inline-flex h-9 items-center justify-center gap-1.5 rounded-full border px-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)] sm:px-3 ${
                  isActive
                    ? 'text-[var(--accent-color)]'
                    : 'border-[var(--glass-border)] bg-[var(--glass-bg)] text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]'
                }`}
                style={
                  isActive
                    ? {
                        borderColor: `color-mix(in srgb, ${roomAccent} 35%, var(--glass-border))`,
                        backgroundColor: `color-mix(in srgb, ${roomAccent} 16%, transparent)`,
                      }
                    : undefined
                }
              >
                <Power className="h-4 w-4 shrink-0" />
                <span className="hidden text-[10px] font-bold tracking-wider uppercase sm:inline">
                  {isActive ? t('lights.allOff') || 'All off' : t('lights.allOn') || 'All on'}
                </span>
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderAreaDetail = ([areaName, lights]) => {
    const onInArea = lights.filter((e) => e.state === 'on').length;
    const litLamp =
      lights.find((e) => e.state === 'on' && e.entity_id.startsWith('light.')) ||
      lights.find((e) => e.state === 'on');
    const roomAccent = litLamp
      ? litLamp.entity_id.startsWith('scene.')
        ? 'var(--domain-scene)'
        : getLightColor(litLamp, entities)
      : 'var(--domain-light)';
    return (
      <div className="animate-in fade-in duration-300">
        <div
          className="relative mb-4 overflow-hidden rounded-[1.75rem] border border-[var(--glass-border)] bg-[var(--card-bg)] p-4"
          style={{
            background:
              onInArea > 0
                ? `radial-gradient(90% 140% at 0% 0%, color-mix(in srgb, ${roomAccent} 14%, transparent), transparent 60%), var(--card-bg)`
                : undefined,
          }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveArea(null)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)] sm:w-auto sm:gap-1.5 sm:px-3"
              aria-label={t('lights.allAreas') || 'All rooms'}
              title={t('lights.allAreas') || 'All rooms'}
            >
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden text-[11px] font-bold tracking-widest uppercase sm:inline">
                {t('lights.allAreas') || 'All rooms'}
              </span>
            </button>
            <div className="min-w-0 flex-1">
              <p className="card-eyebrow">{t('lights.pageTitle') || 'Lights'}</p>
              <h3 className="truncate text-2xl leading-tight font-light tracking-tight text-[var(--text-primary)]">
                {areaName}
              </h3>
              <p className="mt-0.5 text-xs font-medium text-[var(--text-secondary)]">
                {onInArea} {(t('common.on') || 'On').toLowerCase()} · {lights.length}{' '}
                {t('lights.total') || 'total'}
              </p>
            </div>
            {onInArea > 0 && (
              <button
                type="button"
                onClick={() => handleAreaOff(lights)}
                aria-label={`${areaName}: ${t('lights.allOff') || 'All off'}`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-2xl border px-3 text-[11px] font-bold tracking-widest uppercase transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)]"
                style={{
                  borderColor: `color-mix(in srgb, ${roomAccent} 35%, var(--glass-border))`,
                  backgroundColor: `color-mix(in srgb, ${roomAccent} 14%, transparent)`,
                  color: roomAccent,
                }}
              >
                <Power className="h-3.5 w-3.5" />
                {t('lights.allOff') || 'All off'}
              </button>
            )}
          </div>
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-[var(--glass-bg-hover)]">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${lights.length ? (onInArea / lights.length) * 100 : 0}%`,
                backgroundColor: roomAccent,
              }}
            />
          </div>
        </div>
        {renderGrid(lights)}
      </div>
    );
  };

  const hasActiveFilter = Boolean(searchTerm.trim());

  return (
    <div className="animate-in fade-in zoom-in px-4 pb-8 duration-500">
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="relative mb-5 overflow-hidden rounded-[2rem] border border-[var(--glass-border)] bg-[var(--card-bg)] p-4 shadow-[0_28px_60px_-46px_rgba(0,0,0,0.7)] sm:p-6">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {ambientColors.length > 0 ? (
            ambientColors.map((color, index) => (
              <span
                key={`${color}-${index}`}
                className="absolute -top-20 h-56 w-56 rounded-full opacity-25 blur-3xl"
                style={{
                  backgroundColor: color,
                  right: `${index * 16 - 6}%`,
                }}
              />
            ))
          ) : (
            <span className="absolute -top-24 right-0 h-64 w-64 rounded-full bg-[var(--accent-color)] opacity-10 blur-3xl" />
          )}
          <span className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[var(--glass-border)] to-transparent" />
        </div>
        <div className="relative">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="card-eyebrow mb-1.5 flex items-center gap-1.5">
                <span className="inline-flex h-1.5 w-1.5 rounded-full bg-[var(--domain-light)] shadow-[0_0_10px_var(--domain-light)]" />
                {t('lights.pageTitle') || 'Lights'}
              </p>
              <h2 className="truncate text-[2rem] leading-[1.05] font-light tracking-tight text-[var(--text-primary)] sm:text-[2.5rem]">
                {t('lights.pageTitle') || t('addCard.type.light') || 'Lights'}
              </h2>
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[var(--text-secondary)]">
                <span>
                  {onCount} {(t('common.on') || 'On').toLowerCase()}
                </span>
                <span className="text-[var(--text-muted)]">/</span>
                <span>
                  {totalCount} {t('lights.total') || 'total'}
                </span>
                {favorites.length > 0 && (
                  <>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="opacity-80">
                      {favorites.length}{' '}
                      {(t('lights.filter.favorites') || 'favorites').toLowerCase()}
                    </span>
                  </>
                )}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-1 backdrop-blur">
                {[
                  { mode: 'areas', label: t('lights.viewAreas') || 'Room view', Icon: Sofa },
                  { mode: 'gallery', label: t('lights.viewGallery') || 'Gallery view', Icon: LayoutGrid },
                  { mode: 'compact', label: t('lights.viewCompact') || 'Compact view', Icon: ListChecks },
                ].map(({ mode, label, Icon }) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleViewChange(mode)}
                    aria-pressed={viewMode === mode}
                    aria-label={label}
                    title={label}
                    className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[11px] font-bold tracking-wider uppercase transition-colors ${
                      viewMode === mode
                        ? 'bg-[var(--accent-bg)] text-[var(--accent-color)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="hidden xl:inline">{label}</span>
                  </button>
                ))}
              </div>
              <div className="relative" ref={actionsMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    setActionsMenuOpen((open) => !open);
                    setMenuConfirm(null);
                  }}
                  aria-haspopup="true"
                  aria-expanded={actionsMenuOpen}
                  aria-label={t('lights.actions') || 'Actions'}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-2xl border px-3 text-[11px] font-bold tracking-widest uppercase transition-colors ${
                    actionsMenuOpen
                      ? 'border-[var(--accent-color)] bg-[var(--accent-bg)] text-[var(--accent-color)]'
                      : 'border-[var(--glass-border)] bg-[var(--glass-bg)] text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <MoreHorizontal className="h-4 w-4" />
                  <span className="hidden sm:inline">{t('lights.actions') || 'Actions'}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-200 ${actionsMenuOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {actionsMenuOpen && (
                  <div
                    className="absolute top-full right-0 z-50 mt-2 w-60 overflow-hidden rounded-2xl border shadow-2xl"
                    style={{ backgroundColor: 'var(--modal-bg)', borderColor: 'var(--glass-border)' }}
                  >
                    {menuConfirm ? (
                      <div className="p-3">
                        <p className="mb-3 text-xs font-medium text-[var(--text-secondary)]">
                          {menuConfirm === 'allOff'
                            ? t('lights.confirmAllOff') || 'Turn off all lights?'
                            : t('lights.confirmAllOn') || 'Turn on all lights?'}
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setMenuConfirm(null)}
                            className="flex-1 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3 py-2 text-[11px] font-bold tracking-wider text-[var(--text-secondary)] uppercase transition-all hover:bg-[var(--glass-bg-hover)] active:scale-95"
                          >
                            {t('common.cancel') || 'Cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const action = menuConfirm;
                              setActionsMenuOpen(false);
                              setMenuConfirm(null);
                              if (action === 'allOff') handleAllOff();
                              else handleAllOn();
                            }}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-color)] px-3 py-2 text-[11px] font-bold tracking-wider text-white uppercase transition-all hover:opacity-90 active:scale-95"
                          >
                            <Check className="h-3.5 w-3.5" />
                            {t('common.confirm') || 'Confirm'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => {
                            handleToggleSelectMode();
                            setActionsMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Check className="h-4 w-4" />
                          {t('lights.selectMode') || 'Select'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsOpen(true);
                            setActionsMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Settings className="h-4 w-4" />
                          {t('lights.customize') || 'Customize devices'}
                        </button>
                        {totalCount > 0 && (
                          <>
                            <div className="my-1 h-px bg-[var(--glass-border)]" />
                            <button
                              type="button"
                              onClick={() => setMenuConfirm('allOn')}
                              className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]"
                            >
                              <Power className="h-4 w-4" />
                              {t('lights.allOn') || 'All on'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setMenuConfirm('allOff')}
                              className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]"
                            >
                              <Power className="h-4 w-4 text-[var(--status-error-fg)]" />
                              {t('lights.allOff') || 'All off'}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {availableLights.length > 0 && (
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={t('lights.search') || 'Search lights...'}
                  className="w-full rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] py-2.5 pr-9 pl-10 text-sm text-[var(--text-primary)] outline-none backdrop-blur transition-colors placeholder:text-[var(--text-muted)] focus:border-[var(--accent-color)]"
                />
                {searchTerm && (
                  <button
                    onClick={() => setSearchTerm('')}
                    className="absolute top-1/2 right-3 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--glass-bg)] text-[var(--text-muted)] transition-colors hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]"
                    aria-label={t('common.close') || 'Clear'}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <SortDropdown sortMode={sortMode} onSortChange={handleSortChange} t={t} />
            </div>
          )}
        </div>
      </div>

      {/* ── Customize drawer: visibility + icon + illustration ────────────── */}
      {settingsOpen && (
        <div
          className="fixed inset-x-0 top-0 z-[90] flex h-[100dvh] max-h-[100dvh] justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={t('lights.customize') || 'Customize devices'}
        >
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={() => setSettingsOpen(false)}
            aria-hidden="true"
          />
          {/* Height is the visible viewport (dvh), not the layout viewport: with
              `inset-0` the panel's bottom sat under the mobile browser toolbar
              and the last devices in the list could not be reached. */}
          <div
            className="popup-anim custom-scrollbar relative z-10 h-full w-full max-w-md overflow-y-auto overscroll-contain border-l border-[var(--glass-border)] bg-[var(--modal-bg)] px-4 pt-4 shadow-2xl"
            style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }}
          >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="card-eyebrow">{t('lights.customize') || 'Customize lamps'}</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={showSegments}
                onClick={handleToggleSegments}
                title={t('lights.showSegments')}
                className={`rounded-full border px-3 py-1.5 text-[10px] font-bold tracking-widest uppercase transition-colors ${
                  showSegments
                    ? 'border-[var(--accent-color)] bg-[var(--accent-bg)] text-[var(--accent-color)]'
                    : 'border-[var(--glass-border)] bg-[var(--glass-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('lights.showSegments')}
              </button>
              <button
                type="button"
                onClick={selectAllDevices}
                className="rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3 py-1.5 text-[10px] font-bold tracking-widest text-[var(--text-secondary)] uppercase transition-colors hover:text-[var(--text-primary)]"
              >
                {t('appliances.showAll')}
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label={t('common.close') || 'Close'}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--glass-bg)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-bg-hover)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Diagnostics: what this page actually received from Home Assistant.
              The bundle hash tells a stale PWA apart from a data problem. */}
          <p
            data-testid="lights-diagnostics"
            className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase"
          >
            <span className="rounded bg-[var(--glass-bg)] px-1.5 py-0.5 font-mono">
              {loadedBundleHash || 'dev'}
            </span>
            <span>
              {t('lights.diagEntities') || 'entities'} {entityCount}
            </span>
            <span>
              {t('addCard.type.light') || 'lights'} {domainCounts.light}
            </span>
            <span>
              {t('lights.diagSwitches') || 'switches'}{' '}
              {domainCounts.switch + domainCounts.input_boolean}
            </span>
            <span>
              {t('lights.diagScenes') || 'scenes'} {domainCounts.scene}
            </span>
            <span>
              {t('lights.diagHidden') || 'hidden'} {hiddenSet.size}
            </span>
            <span>
              {t('lights.diagCollapsed') || 'collapsed'} {collapsedCount}
            </span>
            <span>
              {t('lights.diagExcludedAreas') || 'excluded areas'} {exclusions.excludedByArea}
            </span>
            <span>
              {t('lights.diagExcludedCameras') || 'excluded cameras'} {exclusions.excludedByCamera}
            </span>
          </p>

          <div className="mb-3 space-y-2">
            <label className="flex min-h-10 items-center gap-2 rounded-xl bg-[var(--glass-bg)] px-3 text-[11px] font-semibold text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={hideCameraDevices}
                onChange={(event) =>
                  savePageSetting?.(pageId, 'lightsHideCameraDevices', event.target.checked)
                }
              />
              {t('lights.hideCameraDevices') || 'Hide camera devices'}
            </label>

            {areas.length > 0 && (
              <div className="rounded-xl bg-[var(--glass-bg)] p-2">
                <p className="mb-1.5 px-1 text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase">
                  {t('lights.excludedAreas') || 'Excluded areas'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {areas.map((area) => {
                    const excluded =
                      Array.isArray(excludedAreas) && excludedAreas.includes(area.area_id);
                    return (
                      <button
                        key={area.area_id}
                        type="button"
                        aria-pressed={excluded}
                        onClick={() => {
                          const current = Array.isArray(excludedAreas) ? excludedAreas : [];
                          const next = excluded
                            ? current.filter((id) => id !== area.area_id)
                            : [...current, area.area_id];
                          savePageSetting?.(pageId, 'lightsExcludedAreas', next);
                        }}
                        className={`rounded-full border px-3 py-1.5 text-[10px] font-bold tracking-widest uppercase transition-colors ${
                          excluded
                            ? 'border-[var(--accent-color)] bg-[var(--accent-bg)] text-[var(--accent-color)]'
                            : 'border-[var(--glass-border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {area.name || area.area_id}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={settingsQuery}
              onChange={(e) => setSettingsQuery(e.target.value)}
              placeholder={t('lights.search') || 'Search lights...'}
              className="popup-surface w-full rounded-2xl py-2.5 pr-9 pl-10 text-sm text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-muted)]"
            />
            {settingsQuery && (
              <button
                type="button"
                onClick={() => setSettingsQuery('')}
                aria-label={t('common.close') || 'Clear'}
                className="absolute top-1/2 right-3 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--glass-bg)] text-[var(--text-muted)] transition-colors hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="grid gap-2">
            {settingsLights.map((entity) => {
              const checked = !hiddenSet.has(entity.entity_id);
              const expanded = expandedId === entity.entity_id;
              const iconName = getIconName(entity);
              const Icon = iconName ? getIconComponent(iconName) || Lightbulb : Lightbulb;
              const artKey = getArtKey(entity);
              return (
                <div
                  key={entity.entity_id}
                  className={`rounded-2xl border p-2 transition-colors ${
                    checked
                      ? 'border-[var(--surface-border)] bg-[var(--glass-bg)]'
                      : 'border-[var(--surface-border)] bg-transparent opacity-70'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      onClick={() => toggleDevice(entity.entity_id)}
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl px-1 text-left"
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          checked
                            ? 'border-[var(--accent-color)] bg-[var(--accent-color)] text-[var(--bg-primary)]'
                            : 'border-[var(--surface-border)]'
                        }`}
                      >
                        {checked ? <Check className="h-3 w-3" /> : null}
                      </span>
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--glass-bg)] text-[var(--text-secondary)]">
                        {artKey ? (
                          <DeviceArtImage
                            artKey={artKey}
                            active={entity.state === 'on'}
                            className="h-10 w-10 object-contain"
                          />
                        ) : (
                          <Icon className="h-5 w-5" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                          {entity.attributes?.friendly_name || entity.entity_id}
                        </span>
                        {getAreaName(entity) && (
                          <span className="block truncate text-[10px] text-[var(--text-muted)]">
                            {getAreaName(entity)}
                          </span>
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : entity.entity_id)}
                      aria-expanded={expanded}
                      aria-label={t('lights.appearance') || 'Appearance'}
                      title={t('lights.appearance') || 'Appearance'}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                        expanded
                          ? 'bg-[var(--accent-bg)] text-[var(--accent-color)]'
                          : 'bg-[var(--glass-bg)] text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {expanded && (
                    <div className="mt-3 space-y-3 border-t border-[var(--surface-border)] pt-3">
                      <div>
                        <p className="card-eyebrow mb-2">{t('lights.icon') || 'Icon'}</p>
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {LAMP_ICON_PRESETS.map(({ icon, key }) => {
                            const PresetIcon = getIconComponent(icon);
                            const active = iconName === icon;
                            return (
                              <button
                                key={icon}
                                type="button"
                                onClick={() => updateIcon(entity.entity_id, active ? '' : icon)}
                                aria-pressed={active}
                                title={t(`lights.preset.${key}`) || key}
                                className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                                  active
                                    ? 'border-[var(--accent-color)] bg-[var(--accent-bg)] text-[var(--accent-color)]'
                                    : 'border-[var(--surface-border)] bg-[var(--glass-bg)] text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                {PresetIcon ? (
                                  <PresetIcon className="h-4 w-4" />
                                ) : (
                                  <Lightbulb className="h-4 w-4" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                        <IconPicker
                          value={iconName || ''}
                          onSelect={(name) => updateIcon(entity.entity_id, name)}
                          onClear={() => updateIcon(entity.entity_id, '')}
                          t={t}
                          maxHeightClass="max-h-56"
                        />
                      </div>
                      <div>
                        <p className="card-eyebrow mb-2">{t('lights.image') || 'Illustration'}</p>
                        <DeviceArtPicker
                          entityId={entity.entity_id}
                          entity={entity}
                          value={customArt?.[entity.entity_id]}
                          onChange={(key) => updateArt(entity.entity_id, key)}
                          t={t}
                          maxHeightClass="max-h-48"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        </div>
      )}

      {/* ── Scenes quick actions ──────────────────────────────────────────── */}
      {sceneQuickActions.length > 0 && !selectMode && (
        <div className="mb-5">
          <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold tracking-[0.2em] text-[var(--text-muted)] uppercase">
            <Sparkles className="h-3 w-3 text-[var(--domain-scene)]" />
            {t('lights.scenes') || 'Scenes'}
          </div>
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {sceneQuickActions.map((scene) => {
              const sceneName = scene.attributes?.friendly_name || scene.entity_id.split('.')[1];
              const sceneIconName = getIconName(scene);
              const SceneIcon = sceneIconName ? getIconComponent(sceneIconName) || Sparkles : Sparkles;
              const sceneArt = getArtKey(scene);
              return (
                <button
                  key={scene.entity_id}
                  type="button"
                  onClick={() => handleToggle(scene.entity_id)}
                  className="flex shrink-0 items-center gap-2 rounded-2xl border border-[var(--glass-border)] bg-[var(--card-bg)] px-2.5 py-1.5 text-[var(--text-primary)] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[var(--glass-bg-hover)] active:scale-95 motion-reduce:transform-none motion-reduce:transition-none"
                  style={{
                    borderColor:
                      'color-mix(in srgb, var(--domain-scene) 26%, var(--glass-border))',
                  }}
                >
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--domain-scene) 16%, transparent)',
                      color: 'var(--domain-scene)',
                    }}
                  >
                    {sceneArt ? (
                      <DeviceArtImage artKey={sceneArt} className="h-6 w-6 object-contain" />
                    ) : (
                      <SceneIcon className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="max-w-[10rem] truncate text-xs font-semibold text-[var(--text-primary)]">
                    {sceneName}
                  </span>
                  <Play className="h-3 w-3 text-[var(--domain-scene)]" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Content ───────────────────────────────────────────────────────── */}
      {totalCount > 0 ? (
        <>
          {showFavoritesSection && viewMode !== 'areas' && (
            <div className="mb-6">
              <div className="mb-3 flex items-center gap-2">
                <Star className="h-3.5 w-3.5 text-[var(--domain-light)]" fill="currentColor" />
                <span className="text-xs font-bold tracking-widest text-[var(--text-muted)] uppercase">
                  {t('lights.filter.favorites') || 'Favorites'}
                </span>
                <div className="h-px flex-1 bg-[var(--glass-border)]" />
                <span className="text-[11px] text-[var(--text-muted)]">
                  {favoriteLights.filter((e) => e.state === 'on').length}/{favoriteLights.length}
                </span>
              </div>
              {renderGrid(favoriteLights)}
            </div>
          )}
          {viewMode === 'areas' ? (
            activeAreaSection ? (
              renderAreaDetail(activeAreaSection)
            ) : (
              renderAreaOverview()
            )
          ) : areaGroups ? (
            <div className="space-y-6">
              {[...areaGroups.entries()].map(([areaName, lights]) => {
                const collapsed = collapsedAreas.has(areaName);
                const onInArea = lights.filter((e) => e.state === 'on').length;
                return (
                  <div key={areaName}>
                    <div className="sticky top-0 z-20 -mx-2 mb-3 flex items-center gap-2 rounded-2xl border border-[var(--glass-border)] bg-[var(--bg-primary)]/90 px-3 py-2 backdrop-blur">

                      <button
                        type="button"
                        onClick={() => handleCollapseArea(areaName)}
                        aria-expanded={!collapsed}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-1 py-0.5 text-left"
                      >
                        <ChevronRight
                          className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${collapsed ? '' : 'rotate-90'}`}
                        />
                        <h3 className="shrink-0 text-xs font-bold tracking-widest text-[var(--text-muted)] uppercase">
                          {areaName}
                        </h3>
                        <div className="flex min-w-0 items-center gap-1">
                          {lights.slice(0, 10).map((e) => (
                            <span
                              key={e.entity_id}
                              aria-hidden="true"
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor:
                                  e.state === 'on'
                                    ? e.entity_id.startsWith('scene.')
                                      ? 'var(--domain-scene)'
                                      : getLightColor(e, entities)
                                    : 'var(--text-muted)',
                                opacity: e.state === 'on' ? 1 : 0.35,
                              }}
                            />
                          ))}
                        </div>
                        <div className="h-px flex-1 bg-[var(--glass-border)]" />
                        <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                          {onInArea}/{lights.length}
                        </span>
                      </button>
                      {onInArea > 0 && (
                        <button
                          type="button"
                          onClick={() => handleAreaOff(lights)}
                          aria-label={`${areaName}: ${t('lights.allOff') || 'All off'}`}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--glass-bg)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Power className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {!collapsed && <div className="animate-in fade-in duration-300">{renderGrid(lights)}</div>}
                  </div>
                );
              })}
            </div>
          ) : (
            renderGrid(showFavoritesSection ? remainingLights : sortedLights)
          )}
        </>
      ) : availableLights.length === 0 && allDevices.length > 0 ? (
        <div className="mx-auto flex max-w-md flex-col items-center justify-center rounded-3xl border border-[var(--glass-border)] bg-[var(--card-bg)] px-6 py-10 text-center">
          <div className="relative mb-6">
            <div className="absolute inset-0 rounded-full bg-[var(--accent-color)] opacity-15 blur-2xl" />
            <div className="relative rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6">
              <Lightbulb className="h-12 w-12 text-[var(--text-primary)] opacity-60" />
            </div>
          </div>
          <p className="text-lg text-[var(--text-secondary)]">
            {t('appliances.noSelection')}
          </p>
          <p className="mt-1 max-w-sm text-sm text-[var(--text-muted)]">
            {t('lights.noResultsHint') || 'Choose the devices you want to see on this page.'}
          </p>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-2xl border border-[var(--accent-color)] bg-[var(--accent-bg)] px-4 text-[11px] font-bold tracking-widest text-[var(--accent-color)] uppercase"
          >
            {t('lights.customize') || 'Customize devices'}
          </button>
        </div>
      ) : hasActiveFilter ? (
        <div className="mx-auto flex max-w-md flex-col items-center justify-center rounded-3xl border border-[var(--glass-border)] bg-[var(--card-bg)] px-6 py-10 text-center">
          <Search className="mb-4 h-10 w-10 text-[var(--text-muted)] opacity-40" />
          <p className="text-lg text-[var(--text-secondary)]">
            {t('lights.noResults') || 'No lights match your search'}
          </p>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t('lights.noResultsHint') || 'Try a different search.'}
          </p>
          <button
            type="button"
            onClick={() => setSearchTerm('')}
            className="mt-4 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-4 py-2 text-[11px] font-bold tracking-widest text-[var(--text-secondary)] uppercase"
          >
            {t('common.close') || 'Clear'}
          </button>
        </div>
      ) : (
        <div className="mx-auto flex max-w-md flex-col items-center justify-center rounded-3xl border border-[var(--glass-border)] bg-[var(--card-bg)] px-6 py-10 text-center">
          <div className="relative mb-6">
            <div className="absolute inset-0 rounded-full bg-[var(--accent-color)] opacity-10 blur-2xl" />
            <div className="relative rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6">
              <Lightbulb className="h-12 w-12 text-[var(--text-primary)] opacity-60" />
            </div>
          </div>
          <p className="text-lg text-[var(--text-secondary)]">
            {t('lights.noLights') || 'No lights found'}
          </p>
          <p className="mt-1 max-w-sm text-sm text-[var(--text-muted)]">
            {t('lights.noDevicesHint') || 'No lights, switches or scenes are available.'}
          </p>
        </div>
      )}

      {selectMode && (
        <div className="fixed bottom-24 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--surface-border)] bg-[var(--modal-bg)] px-3 py-2 shadow-xl backdrop-blur">
          <span className="px-2 text-xs font-bold text-[var(--text-primary)]">
            {multiSelected.size} {t('common.selected') || 'selected'}
          </span>
          <button
            type="button"
            onClick={handleMultiOn}
            className="rounded-full bg-[var(--accent-bg)] px-3 py-1.5 text-[11px] font-bold text-[var(--accent-color)]"
          >
            {t('lights.allOn') || 'All on'}
          </button>
          <button
            type="button"
            onClick={handleMultiOff}
            className="rounded-full bg-[var(--accent-bg)] px-3 py-1.5 text-[11px] font-bold text-[var(--accent-color)]"
          >
            {t('lights.allOff') || 'All off'}
          </button>
          <button
            type="button"
            onClick={handleToggleSelectMode}
            className="rounded-full px-3 py-1.5 text-[11px] font-bold text-[var(--text-secondary)]"
          >
            {t('common.cancel') || 'Cancel'}
          </button>
        </div>
      )}

      {undoAllOff && (
        <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[var(--surface-border)] bg-[var(--modal-bg)] px-3 py-2 shadow-lg">
          <button
            type="button"
            onClick={handleUndoAllOff}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--accent-bg)] px-3 text-[11px] font-bold text-[var(--accent-color)]"
          >
            <Undo2 className="h-3.5 w-3.5" />
            {t('common.undo') || 'Undo'}
          </button>
        </div>
      )}
    </div>
  );
}

export default memo(LightsPage);

