import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import PageNavigation from '../components/pages/PageNavigation';

const MockIcon = () => null;
const mockUsePages = vi.fn();
const mockUseModalActions = vi.fn();

vi.mock('../contexts', () => ({
  usePages: () => mockUsePages(),
  useModalActions: () => mockUseModalActions(),
}));

const renderManager = () => {
  mockUsePages.mockReturnValue({
    pagesConfig: { pages: ['home', 'lights'] },
    persistConfig: vi.fn(),
    pageSettings: { home: {}, lights: {} },
    persistPageSettings: vi.fn(),
  });
  mockUseModalActions.mockReturnValue({ setShowAddPageModal: vi.fn() });

  render(
    <PageNavigation
      pages={[
        { id: 'home', label: 'Home', icon: MockIcon },
        { id: 'lights', label: 'Lights', icon: MockIcon },
      ]}
      activePage="home"
      setActivePage={vi.fn()}
      editMode
      setEditingPage={vi.fn()}
      t={(k) => k}
    />
  );
  fireEvent.click(screen.getByTestId('page-manager-trigger'));
};

describe('start page star', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('marks a page as the start page and clears it on a second press', () => {
    renderManager();

    const [firstStar] = screen.getAllByRole('button', { name: 'nav.startPage' });
    fireEvent.click(firstStar);
    expect(localStorage.getItem('tunet_start_page')).toBe('home');
    expect(firstStar).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(firstStar);
    expect(localStorage.getItem('tunet_start_page')).toBeNull();
    expect(firstStar).toHaveAttribute('aria-pressed', 'false');
  });
});
