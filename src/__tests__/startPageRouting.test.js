import { describe, it, expect, beforeEach, vi } from 'vitest';
import { StrictMode, createElement } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { usePageRouting } from '../hooks/usePageRouting';

const routerState = vi.hoisted(() => ({
  location: { pathname: '/page/home' },
  params: { pageId: undefined },
  navigate: vi.fn(),
}));

vi.mock('react-router-dom', () => ({
  useLocation: () => routerState.location,
  useNavigate: () => routerState.navigate,
  useParams: () => routerState.params,
}));

describe('start page preference', () => {
  beforeEach(() => {
    localStorage.clear();
    routerState.location = { pathname: '/' };
    routerState.params = { pageId: undefined };
    routerState.navigate.mockReset();
  });

  it('opens on the stored start page instead of the last visited page', () => {
    localStorage.setItem('tunet_start_page', 'alarm');
    localStorage.setItem('tunet_active_page', 'lights');

    const { result } = renderHook(() => usePageRouting());

    expect(result.current.activePage).toBe('alarm');
  });

  it('overrides the route left over from the previous session', () => {
    localStorage.setItem('tunet_start_page', 'alarm');
    localStorage.setItem('tunet_active_page', 'lights');
    routerState.params = { pageId: 'lights' };
    routerState.location = { pathname: '/page/lights' };

    const { result } = renderHook(() => usePageRouting());

    expect(result.current.activePage).toBe('alarm');
    expect(routerState.navigate).toHaveBeenCalledWith('/page/alarm', { replace: true });
  });
});
