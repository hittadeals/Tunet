import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AddPageModal from '../modals/AddPageModal';

const renderModal = (props = {}) =>
  render(
    <AddPageModal
      isOpen
      onClose={vi.fn()}
      t={(key) => key}
      newPageLabel=""
      setNewPageLabel={vi.fn()}
      newPageIcon=""
      setNewPageIcon={vi.fn()}
      {...props}
    />
  );

describe('AddPageModal alarm type', () => {
  it('creates an alarm page from its own type tab', () => {
    const onCreateAlarm = vi.fn();
    renderModal({ onCreateAlarm });

    fireEvent.click(screen.getByRole('button', { name: 'addCard.type.alarm' }));
    const createButtons = screen.getAllByRole('button', { name: 'page.create' });
    fireEvent.click(createButtons[createButtons.length - 1]);

    expect(onCreateAlarm).toHaveBeenCalledTimes(1);
  });
});
