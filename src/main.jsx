import { StrictMode, Component } from 'react';
import PropTypes from 'prop-types';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import './styles/index.css';
import App from './App.jsx';
import { ConfigProvider } from './contexts/ConfigContext';
import { PageProvider } from './contexts/PageContext';
import { ToastProvider } from './contexts/ToastContext';
import ToastContainer from './components/ui/ToastContainer';
import { installClientErrorHandlers, reportClientError } from './utils/clientTelemetry';

installClientErrorHandlers();

function isChunkLoadError(error) {
  const message = String(error?.message || error || '').toLowerCase();
  return (
    message.includes('failed to fetch dynamically imported module') ||
    message.includes('importing a module script failed') ||
    message.includes('loading chunk')
  );
}

function reloadForChunkErrorOnce() {
  if (globalThis.window === undefined) return;
  const key = 'tunet_chunk_reload_once';
  if (globalThis.sessionStorage.getItem(key) === '1') return;
  globalThis.sessionStorage.setItem(key, '1');
  globalThis.window.history.go(0);
}

if (globalThis.window !== undefined) {
  globalThis.window.addEventListener('unhandledrejection', (event) => {
    if (!isChunkLoadError(event?.reason)) return;
    reloadForChunkErrorOnce();
  });
}

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('App Error:', error, errorInfo);
    reportClientError(error, { source: 'react', componentStack: errorInfo?.componentStack });
    if (isChunkLoadError(error)) {
      reloadForChunkErrorOnce();
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
            color: 'white',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            padding: '20px',
          }}
        >
          <div style={{ textAlign: 'center', maxWidth: '500px' }}>
            <h1 style={{ fontSize: '2.5rem', marginBottom: '1rem', fontWeight: '300' }}>
              Oops! Something went wrong
            </h1>
            <p style={{ marginBottom: '2rem', color: '#94a3b8', fontSize: '1.1rem' }}>
              The application encountered an unexpected error.
            </p>
            <button
              onClick={() => globalThis.window.history.go(0)}
              style={{
                padding: '12px 32px',
                fontSize: '1rem',
                fontWeight: '600',
                color: 'white',
                background: '#3b82f6',
                border: 'none',
                borderRadius: '12px',
                cursor: 'pointer',
                transition: 'all 0.2s',
                boxShadow: '0 4px 12px rgba(59, 130, 246, 0.4)',
              }}
              onMouseOver={(e) => (/** @type {HTMLElement} */ (e.target).style.background = '#2563eb')}
              onMouseOut={(e) => (/** @type {HTMLElement} */ (e.target).style.background = '#3b82f6')}
              onFocus={(e) => (e.target.style.background = '#2563eb')}
              onBlur={(e) => (e.target.style.background = '#3b82f6')}
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ErrorBoundary.propTypes = {
  children: PropTypes.node,
};

// Register service worker for PWA installability
let updateRequested = false;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        // Ask the user before switching to a new build, so the running
        // dashboard is never replaced mid-session.
        const waiting = registration.waiting;
        if (waiting) {
          showUpdateToast(waiting);
        }
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdateToast(installing);
            }
          });
        });

        // Browsers only check for a new worker on navigation. A wall tablet or
        // installed PWA can stay open for days, so check when it regains focus.
        const checkForUpdate = () => registration.update().catch(() => {});
        window.addEventListener('focus', checkForUpdate);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkForUpdate();
        });
      })
      .catch(() => {});
  });

  // Only reload when the user asked for the update. The first activation of
  // the worker also fires controllerchange, and reloading then would throw
  // away the running session.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updateRequested) return;
    updateRequested = false;
    globalThis.window.location.reload();
  });
}

function showUpdateToast(worker) {
  const container = document.createElement('div');
  container.className =
    'pointer-events-auto fixed right-4 bottom-4 z-[10000] flex items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg backdrop-blur-md';
  container.style.background = 'var(--status-info-bg, rgba(37, 99, 235, 0.12))';
  container.style.borderColor = 'var(--status-info-border, rgba(37, 99, 235, 0.26))';
  container.style.color = 'var(--status-info-fg, #1d4ed8)';

  const text = document.createElement('span');
  text.textContent = 'A new version of Tunet is available.';
  container.appendChild(text);

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Reload';
  button.className = 'rounded-lg border border-current px-3 py-1 text-xs font-bold';
  button.addEventListener('click', () => {
    updateRequested = true;
    worker.postMessage({ type: 'SKIP_WAITING' });
    container.remove();
  });
  container.appendChild(button);

  document.body.appendChild(container);
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <ToastProvider>
        <ConfigProvider>
          <PageProvider>
            <HashRouter>
              <App />
            </HashRouter>
          </PageProvider>
        </ConfigProvider>
        <ToastContainer />
      </ToastProvider>
    </ErrorBoundary>
  </StrictMode>
);
