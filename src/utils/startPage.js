export const START_PAGE_KEY = 'tunet_start_page';

const getDefaultStorage = () => {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
};

/** Stored start page for this device, or an empty string when none is set. */
export const readStartPage = (storage = getDefaultStorage()) => {
  try {
    return String(storage?.getItem(START_PAGE_KEY) || '');
  } catch {
    return '';
  }
};

/** Persist the start page. An empty id clears the setting. */
export const writeStartPage = (pageId, storage = getDefaultStorage()) => {
  try {
    if (!pageId) storage?.removeItem(START_PAGE_KEY);
    else storage?.setItem(START_PAGE_KEY, String(pageId));
  } catch {
    // Private mode / quota: the dashboard still works, it just forgets.
  }
};

/**
 * Page the dashboard idles back to: the start page while it still exists, else home.
 * @param {{ startPage?: string, pages?: string[] }} options
 */
export const resolveResetPage = ({ startPage, pages } = {}) => {
  const known = Array.isArray(pages) ? pages : [];
  return startPage && known.includes(startPage) ? startPage : 'home';
};

/**
 * Page to open the dashboard on. The route wins, then the start page, then the
 * last visited page, then home. Candidates that are not in `pages` are ignored so
 * a deleted page cannot redirect the app to a dead route.
 */
/** @typedef {{ routePage?: string, startPage?: string, lastPage?: string, pages?: string[] }} StartPageOptions */

/** @param {StartPageOptions} options */
export const resolveStartPage = ({ routePage, startPage, lastPage, pages }) => {
  const known = Array.isArray(pages) && pages.length > 0 ? new Set(pages) : null;
  const isValid = (id) => Boolean(id) && (!known || known.has(id));

  if (isValid(routePage)) return routePage;
  if (isValid(startPage)) return startPage;
  if (isValid(lastPage)) return lastPage;
  return 'home';
};
