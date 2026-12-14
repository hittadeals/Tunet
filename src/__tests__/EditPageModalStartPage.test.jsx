import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import EditPageModal from '../modals/EditPageModal';

vi.mock('../contexts', () => ({
  usePages: () => ({ pagesConfig: { pages: ['home', 'lights'] } }),
}));

const renderModal = () =>
  render(
    <EditPageModal
      isOpen
      onClose={vi.fn()}
      t={(key) => key}
      editingPage="lights"
      pageSettings={{ lights: {} }}
      savePageSetting={vi.fn()}
      pageDefaults={{}}
      onDelete={vi.fn()}
    />
  );

describe('EditPageModal start page', () => {
  beforeEach(() => localStorage.clear());

  it('sets and clears the page as start page', () => {
    renderModal();

    const toggle = screen.getByRole('switch', { name: 'form.startPage' });
    fireEvent.click(toggle);
    expect(localStorage.getItem('tunet_start_page')).toBe('lights');

    fireEvent.click(toggle);
    expect(localStorage.getItem('tunet_start_page')).toBeNull();
  });
});

