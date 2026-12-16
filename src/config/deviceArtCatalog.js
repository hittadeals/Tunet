import { DEVICE_ART } from './deviceArt';
import { HA_DEVICE_ART } from './haDeviceArt.generated';
import { getHaDeviceArtSearchTerms } from './haDeviceArtSearch';

// The full picker catalog is large, so it only ships with the lazily loaded
// illustration picker instead of the initial dashboard bundle.
export const DEVICE_ART_CATALOG = [...DEVICE_ART, ...HA_DEVICE_ART];

const CATALOG_BY_KEY = new Map(DEVICE_ART_CATALOG.map((entry) => [entry.key, entry]));

/** Category used to group the illustration picker. */
const CATEGORY_RULES = [
  ['bulbs', /(bulb|filament)/],
  ['pendants', /(pendant|chandelier|cluster)/],
  ['strips', /(strip|led_|garland|christmas)/],
  ['outdoor', /(outdoor|garden|bollard|floodlight|post)/],
  ['wall', /(wall|sconce|lantern)/],
  ['floor', /(floor|arc_|torchiere|tripod)/],
  ['ceiling', /(ceiling|track_|downlight)/],
  ['table', /(table|desk|lamp|night)/],
];

export function getDeviceArtCategory(key) {
  const configured = CATALOG_BY_KEY.get(key)?.category;
  if (configured) return configured;
  for (const [category, pattern] of CATEGORY_RULES) {
    if (pattern.test(key)) return category;
  }
  return 'appliances';
}

export function getDeviceArtOptions(t) {
  return DEVICE_ART_CATALOG.map((entry) => ({
    key: entry.key,
    searchTerms: getHaDeviceArtSearchTerms(entry),
    label: (() => {
      if (entry.label) return entry.label;
      const i18nKey = `deviceArt.kind.${entry.key}`;
      const translated = t ? t(i18nKey) : i18nKey;
      return translated === i18nKey
        ? entry.key
            .split('_')
            .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
            .join(' ')
        : translated;
    })(),
  }));
}
