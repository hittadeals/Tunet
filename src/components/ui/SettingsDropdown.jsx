// Dropdown Menu Component that looks nice
import React, { memo, useState, useRef, useEffect } from 'react';
import { Settings, Palette, LayoutGrid, Server, Type, Edit2, Plus, Check } from '../../icons';

function SettingsDropdown({
  onOpenSettings,
  onOpenTheme,
  onOpenLayout,
  onOpenHeader,
  onAddCard,
  onToggleEdit,
  editMode,
  isMobile,
  t,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  // Close when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleEscape = (event) => {
      if (event.key === 'Escape') setIsOpen(false);
    };

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen]);

  const handleSelect = (action) => {
    setIsOpen(false);
    if (typeof action === 'function') action();
  };

  const handleTrigger = () => {
    setIsOpen((open) => !open);
  };

  return (
    <div className="relative z-50" ref={dropdownRef}>
      <button
        onClick={handleTrigger}
        className={`group relative z-50 flex flex-shrink-0 items-center justify-center border transition-all duration-300 focus-visible:ring-2 focus-visible:ring-[var(--accent-color)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)] focus-visible:outline-none ${
          isMobile
            ? 'h-11 w-11 rounded-full border-transparent'
            : 'rounded-full border-transparent p-2'
        } ${isOpen ? 'scale-105 border-[var(--accent-color)] bg-[var(--accent-color)] text-white shadow-lg' : 'text-[var(--text-secondary)] hover:border-[var(--glass-border)] hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]'}`}
        aria-label={t('menu.settings')}
        aria-expanded={isOpen}
        aria-controls="settings-dropdown-menu"
        data-testid="settings-dropdown-trigger"
      >
        <Settings
          className={`h-5 w-5 transition-transform duration-500 ${isOpen ? 'rotate-90' : 'group-hover:rotate-45'}`}
        />
      </button>

      {/* Dropdown Menu */}
      <div
        id="settings-dropdown-menu"
        className={`absolute top-full right-0 z-50 mt-2 max-h-[min(70dvh,24rem)] w-60 origin-top-right transform overflow-y-auto overscroll-contain rounded-3xl border border-[var(--glass-border)] p-2.5 shadow-2xl backdrop-blur-xl transition-all duration-200 ${
          isOpen
            ? 'translate-y-0 scale-100 opacity-100'
            : 'pointer-events-none -translate-y-2 scale-95 opacity-0'
        }`}
        style={{ backgroundColor: 'var(--card-bg)', backdropFilter: 'blur(20px)' }}
        role="menu"
        aria-hidden={!isOpen}
        inert={!isOpen}
        data-testid="settings-dropdown-menu"
      >
        <div className="space-y-1">
          {onToggleEdit && editMode && (
            <>
              <button
                onClick={() => handleSelect(onToggleEdit)}
                className="group flex w-full items-center gap-3 rounded-2xl bg-[var(--status-success-bg)] px-3 py-2.5 text-left transition-colors hover:opacity-90"
                aria-label={t('nav.done')}
                role="menuitem"
                data-testid="settings-menu-done"
              >
                <div className="rounded-xl bg-[var(--status-success-fg)] p-2 text-[var(--bg-primary)] transition-transform group-hover:scale-105">
                  <Check className="h-4 w-4" />
                </div>
                <p className="text-sm font-bold text-[var(--text-primary)]">{t('nav.done')}</p>
              </button>
              <div className="mx-2 my-1.5 h-px bg-[var(--glass-border)]" />
            </>
          )}

          {editMode && (
            <button
              onClick={() =>
                handleSelect(() =>
                  window.dispatchEvent(new window.CustomEvent('tunet:open-page-manager'))
                )
              }
              className="group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--glass-bg-hover)]"
              aria-label={t('nav.pages')}
              role="menuitem"
              data-testid="settings-menu-pages"
            >
              <div className="rounded-xl bg-[var(--accent-bg)] p-2 text-[var(--accent-color)] transition-colors group-hover:bg-[var(--accent-color)] group-hover:text-white">
                <LayoutGrid className="h-4 w-4" />
              </div>
              <p className="text-sm font-bold text-[var(--text-primary)]">{t('nav.pages')}</p>
            </button>
          )}

          {isMobile && onAddCard && (
            <button
              onClick={() => handleSelect(onAddCard)}
              className="group flex w-full items-center gap-3 rounded-2xl bg-[var(--accent-bg)] px-3 py-2.5 text-left transition-colors hover:bg-[var(--glass-bg-hover)]"
              aria-label={t('nav.addCard')}
              role="menuitem"
              data-testid="settings-menu-add-card"
            >
              <div className="rounded-xl bg-[var(--accent-color)] p-2 text-white shadow-sm transition-transform group-hover:scale-105">
                <Plus className="h-4 w-4" />
              </div>
              <p className="text-sm font-bold text-[var(--text-primary)]">{t('nav.addCard')}</p>
            </button>
          )}

          {onToggleEdit && !editMode && (
            <>
              <button
                onClick={() => handleSelect(onToggleEdit)}
                className="group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--glass-bg-hover)]"
                aria-label={t('menu.edit')}
                role="menuitem"
                data-testid="settings-menu-edit"
              >
                <div className="rounded-xl bg-[var(--glass-bg)] p-2 text-[var(--text-secondary)] transition-colors">
                  <Edit2 className="h-4 w-4" />
                </div>
                <p className="text-sm font-bold text-[var(--text-primary)]">{t('menu.edit')}</p>
              </button>
              <div className="mx-2 my-1.5 h-px bg-[var(--glass-border)]" />
            </>
          )}

          <button
            onClick={() => handleSelect(onOpenTheme)}
            className="group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--glass-bg-hover)]"
            aria-label={t('settings.openAppearance')}
            role="menuitem"
            data-testid="settings-menu-theme"
          >
            <div className="rounded-xl bg-pink-500/10 p-2 text-pink-400 transition-colors group-hover:bg-pink-500 group-hover:text-white">
              <Palette className="h-4 w-4" />
            </div>
            <p className="text-sm font-bold text-[var(--text-primary)]">
              {t('system.tabAppearance')}
            </p>
          </button>

          <button
            onClick={() => handleSelect(onOpenLayout)}
            className="group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--glass-bg-hover)]"
            aria-label={t('settings.openLayout')}
            role="menuitem"
            data-testid="settings-menu-layout"
          >
            <div className="rounded-xl bg-[var(--accent-bg)] p-2 text-[var(--accent-color)] transition-colors group-hover:bg-[var(--accent-color)] group-hover:text-white">
              <LayoutGrid className="h-4 w-4" />
            </div>
            <p className="text-sm font-bold text-[var(--text-primary)]">{t('system.tabLayout')}</p>
          </button>

          <button
            onClick={() => handleSelect(onOpenHeader)}
            className="group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--glass-bg-hover)]"
            aria-label={t('settings.openHeader')}
            role="menuitem"
            data-testid="settings-menu-header"
          >
            <div className="rounded-xl bg-indigo-500/10 p-2 text-indigo-400 transition-colors group-hover:bg-indigo-500 group-hover:text-white">
              <Type className="h-4 w-4" />
            </div>
            <p className="text-sm font-bold text-[var(--text-primary)]">{t('system.tabHeader')}</p>
          </button>

          <div className="mx-2 my-1.5 h-px bg-[var(--glass-border)]" />

          <button
            onClick={() => handleSelect(onOpenSettings)}
            className="group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--glass-bg-hover)]"
            aria-label={t('settings.openSystem')}
            role="menuitem"
            data-testid="settings-menu-system"
          >
            <div className="rounded-xl bg-[var(--status-success-bg)] p-2 text-[var(--status-success-fg)] transition-colors group-hover:opacity-90">
              <Server className="h-4 w-4" />
            </div>
            <p className="text-sm font-bold text-[var(--text-primary)]">{t('menu.system')}</p>
          </button>
        </div>
      </div>
    </div>
  );
}

export default memo(SettingsDropdown);
