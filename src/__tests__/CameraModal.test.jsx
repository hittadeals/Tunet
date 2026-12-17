import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../components/camera/CameraFeed', () => ({
  default: ({ entityId }) => <div data-testid="camera-feed-mock">{entityId}</div>,
}));

import CameraModal from '../modals/CameraModal';

const originalRequestFullscreen = HTMLElement.prototype.requestFullscreen;

afterEach(() => {
  if (originalRequestFullscreen) {
    HTMLElement.prototype.requestFullscreen = originalRequestFullscreen;
  } else {
    delete HTMLElement.prototype.requestFullscreen;
  }
  delete document.exitFullscreen;
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => null,
  });
});

const renderModal = (props = {}) => {
  const onClose = props.onClose || vi.fn();
  render(
    <CameraModal
      show
      onClose={onClose}
      entityId="camera.front"
      entity={{ attributes: { friendly_name: 'Front door' } }}
      t={(key) => key}
      {...props}
    />
  );
  return { onClose };
};

describe('CameraModal fullscreen', () => {
  it('falls back to an in-modal fullscreen view when the Fullscreen API is missing', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'camera.fullscreen' }));

    expect(screen.getByRole('button', { name: 'camera.exitFullscreen' })).toBeInTheDocument();
    expect(screen.getByTestId('camera-feed-mock')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'camera.exitFullscreen' }));
    expect(screen.getByRole('button', { name: 'camera.fullscreen' })).toBeInTheDocument();
  });

  it('exits the fullscreen fallback on Escape without closing the modal', () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'camera.fullscreen' }));

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'camera.fullscreen' })).toBeInTheDocument();
  });

  it('uses the native Fullscreen API on the feed container when available', async () => {
    let fullscreenElement = null;
    const requestFullscreen = vi.fn(function request() {
      fullscreenElement = this;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    });
    HTMLElement.prototype.requestFullscreen = requestFullscreen;
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    });

    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'camera.fullscreen' }));

    await waitFor(() => expect(requestFullscreen).toHaveBeenCalledTimes(1));
    expect(requestFullscreen.mock.contexts[0]).toContainElement(
      screen.getByTestId('camera-feed-mock')
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'camera.exitFullscreen' })).toBeInTheDocument()
    );
  });

  it('falls back to the in-modal fullscreen view when requestFullscreen rejects', async () => {
    const requestFullscreen = vi.fn(() => Promise.reject(new Error('denied')));
    HTMLElement.prototype.requestFullscreen = requestFullscreen;

    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'camera.fullscreen' }));

    await waitFor(() => expect(requestFullscreen).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'camera.exitFullscreen' })).toBeInTheDocument()
    );
  });
});
