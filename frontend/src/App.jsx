import { Suspense, useCallback, useEffect, useState } from 'react';
import { MODELS, getModelById } from './modules/registry';
import HomeHub from './pages/HomeHub';
import ErrorBoundary from './shared/ErrorBoundary';
import Icon from './shared/icons';
import ModulePlaceholder from './shared/ModulePlaceholder';
import { useColorScheme } from './shared/theme';
import './App.css';

function readHashModelId() {
  if (typeof window === 'undefined') return null;
  const match = window.location.hash.match(/^#model=([a-z0-9-]+)$/i);
  return match ? match[1] : null;
}

function ModelFallback() {
  return (
    <div className="erp-page grid gap-4" aria-busy="true" aria-label="Loading module">
      <div className="erp-skel h-9 max-w-xs" />
      <div className="erp-skel h-20" />
      <div className="erp-skel h-64" />
    </div>
  );
}

export default function App() {
  const [activeId, setActiveId] = useState(readHashModelId);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { resolved: theme, toggle: toggleTheme } = useColorScheme();

  const activeModel = activeId ? getModelById(activeId) : null;

  useEffect(() => {
    const syncFromLocation = () => setActiveId(readHashModelId());
    window.addEventListener('hashchange', syncFromLocation);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncFromLocation);
      window.removeEventListener('popstate', syncFromLocation);
    };
  }, []);

  useEffect(() => {
    document.title = activeModel ? `${activeModel.title} · EDU.ERP` : 'EDU.ERP — Student Portal';
  }, [activeModel]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const openModel = useCallback((id) => {
    setActiveId(id);
    setDrawerOpen(false);
    if (window.location.hash !== `#model=${id}`) {
      window.location.hash = `model=${id}`;
    }
  }, []);

  const goHome = useCallback(() => {
    setActiveId(null);
    setDrawerOpen(false);
    if (window.location.hash) {
      window.history.pushState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  const ActiveComponent = activeModel?.component || null;
  const nextThemeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  const sidebarNav = (
    <div className="erp-sidebar__inner">
      <div className="erp-sidebar__brand">
        <button
          type="button"
          onClick={goHome}
          className="flex items-center gap-2.5 border-0 bg-transparent p-0 text-left cursor-pointer"
        >
          <span className="erp-brand-mark" aria-hidden="true">
            E
          </span>
          <span className="grid">
            <span className="text-[15px] font-bold tracking-tight text-[var(--ink-primary)] leading-none">
              EDU.ERP
            </span>
            <span className="text-[12px] text-[var(--ink-muted)] mt-1 leading-none">
              Student Portal
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close navigation menu"
          className="erp-mobile-only min-h-[40px] min-w-[40px] grid place-items-center rounded-[var(--radius-control)] border-0 bg-transparent text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          <Icon name="close" size={18} />
        </button>
      </div>

      <nav className="erp-sidebar__nav" aria-label="Portal modules">
        <button
          type="button"
          onClick={goHome}
          aria-current={!activeModel ? 'page' : undefined}
          className={`erp-side-item ${!activeModel ? 'is-active' : ''}`}
        >
          <span className="erp-side-item__icon">
            <Icon name="grid" size={16} />
          </span>
          <span>Hub</span>
        </button>

        <div className="erp-sidebar__group">
          <p className="erp-sidebar__label">Modules</p>
          <ul className="erp-sidebar__list">
            {MODELS.map((mod) => {
              const isCurrent = activeModel?.id === mod.id;
              return (
                <li key={mod.id}>
                  <button
                    type="button"
                    onClick={() => openModel(mod.id)}
                    aria-current={isCurrent ? 'page' : undefined}
                    className={`erp-side-item ${isCurrent ? 'is-active' : ''}`}
                  >
                    <span className="erp-side-item__icon">
                      <Icon name={mod.icon} size={16} />
                    </span>
                    <span className="truncate">{mod.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>

      <div className="erp-sidebar__footer">
        <div className="text-[12px] text-[var(--ink-muted)] px-2 pb-2">
          Academic Year 2025–26
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-pressed={theme === 'dark'}
          aria-label={nextThemeLabel}
          className="erp-side-theme"
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
          <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="erp-shell" data-theme={theme}>
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      {/* Mobile / Tablet Compact Top Bar (< 960px) */}
      <header className="erp-mobile-bar">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            aria-controls="erp-sidebar-drawer"
            className="min-h-[44px] min-w-[44px] grid place-items-center rounded-[var(--radius-control)] border-0 bg-transparent text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Icon name="menu" size={18} />
          </button>
          <span className="text-[15px] font-bold tracking-tight text-[var(--ink-primary)]">
            EDU.ERP
          </span>
          <span className="text-[13px] text-[var(--ink-muted)] truncate">
            · {activeModel ? activeModel.title : 'Hub'}
          </span>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-pressed={theme === 'dark'}
          aria-label={nextThemeLabel}
          className="min-h-[44px] min-w-[44px] grid place-items-center rounded-[var(--radius-control)] border-0 bg-transparent text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
        </button>
      </header>

      <div className="erp-layout">
        {/* Persistent Desktop Sidebar */}
        <aside className="erp-sidebar-desktop" aria-label="Sidebar">
          {sidebarNav}
        </aside>

        {/* Mobile Slide-Over Drawer */}
        {drawerOpen && (
          <div
            className="erp-drawer-backdrop"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
        )}
        <aside
          id="erp-sidebar-drawer"
          className={`erp-sidebar-drawer ${drawerOpen ? 'is-open' : ''}`}
          aria-label="Mobile navigation"
          aria-hidden={!drawerOpen}
        >
          {sidebarNav}
        </aside>

        {/* 60% Workspace Canvas */}
        <main id="main-content" className="erp-workspace" tabIndex={-1}>
          {!activeModel ? (
            <HomeHub onOpenModel={openModel} />
          ) : (
            <ErrorBoundary key={activeModel.id} onBack={goHome}>
              <Suspense fallback={<ModelFallback />}>
                {ActiveComponent ? (
                  <ActiveComponent theme={theme} />
                ) : (
                  <ModulePlaceholder module={activeModel} onBack={goHome} />
                )}
              </Suspense>
            </ErrorBoundary>
          )}
        </main>
      </div>
    </div>
  );
}
