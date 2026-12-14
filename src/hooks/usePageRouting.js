import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { readStartPage, resolveStartPage } from '../utils/startPage';

const readLastPage = () => {
  try {
    return localStorage.getItem('tunet_active_page') || '';
  } catch {
    return '';
  }
};

/**
 * Keeps dashboard page state in sync with route params and localStorage.
 * Route shape: /page/:pageId
 *
 * The page to open on comes from the device start page when one is set, otherwise
 * from the last visited page. Validation against existing pages happens where the
 * page list is known (App), so this hook stays usable without the page provider.
 */
export function usePageRouting() {
  const location = useLocation();
  const navigate = useNavigate();
  const { pageId } = useParams();

  const [activePage, _setActivePage] = useState(() => {
    const startPage = readStartPage();
    // Opening the dashboard is a launch, not a deep link: a stored start page
    // beats the route left over from the previous session.
    if (startPage) return startPage;
    return resolveStartPage({ routePage: pageId, startPage, lastPage: readLastPage() });
  });

  useEffect(() => {
    const startPage = readStartPage();
    if (!startPage) return;
    const target = `/page/${startPage}`;
    if (location.pathname !== target) navigate(target, { replace: true });
    // Launch-time only: later navigation must not be overridden.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The route param effect must not undo the start page on the first run.
  const skipFirstRouteRef = useRef(Boolean(readStartPage()));

  const setActivePage = useCallback(
    (page) => {
      _setActivePage(page);
      try {
        localStorage.setItem('tunet_active_page', page);
      } catch {}
      navigate(`/page/${page}`, { replace: true });
    },
    [navigate]
  );

  useEffect(() => {
    if (!pageId) return;
    if (skipFirstRouteRef.current) {
      skipFirstRouteRef.current = false;
      return;
    }
    _setActivePage(pageId);
    try {
      localStorage.setItem('tunet_active_page', pageId);
    } catch {}
  }, [pageId]);

  useEffect(() => {
    if (!activePage || pageId) return;
    const target = `/page/${activePage}`;
    if (location.pathname !== target) {
      navigate(target, { replace: true });
    }
  }, [activePage, pageId, location.pathname, navigate]);

  return { activePage, setActivePage };
}

