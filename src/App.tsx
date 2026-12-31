import { useEffect, useState } from 'react';
import { api } from './api/client.ts';
import type { DataMode } from '../shared/types.ts';
import { OverviewPage } from './pages/OverviewPage.tsx';
import { StocksPage } from './pages/StocksPage.tsx';
import { StockDetailPage } from './pages/StockDetailPage.tsx';
import { HistoricalPerformancePage } from './pages/HistoricalPerformancePage.tsx';
import { EconomyPage } from './pages/EconomyPage.tsx';
import { PortfolioPage } from './pages/PortfolioPage.tsx';
import { BacktestPage } from './pages/BacktestPage.tsx';
import { ComparePage } from './pages/ComparePage.tsx';
import { MethodPage } from './pages/MethodPage.tsx';
import { Moon, RefreshCw, Sun } from 'lucide-react';

const NAV_ITEMS = [
  { path: '/', label: 'نمای بازار' },
  { path: '/stocks', label: 'سهم‌ها' },
  { path: '/portfolio', label: 'سبدساز' },
  { path: '/backtest', label: 'بک‌تست' },
  { path: '/economy', label: 'اقتصاد' },
  { path: '/compare', label: 'مقایسه' },
  { path: '/method', label: 'روش' },
];

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname || '/');
  const [dataMode, setDataMode] = useState<DataMode>('test');
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [compareCodes, setCompareCodes] = useState<string[]>([]);
  const [isDark, setIsDark] = useState(() => {
    try {
      return localStorage.getItem('boursino-theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('boursino-theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [isDark]);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname || '/');
    window.addEventListener('popstate', onPopState);
    api
      .getHealth()
      .then((res) => setDataMode(res.meta.data_mode))
      .catch(() => {});
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (to: string) => {
    const [pathOnly] = to.split('?');
    window.history.pushState({}, '', to);
    setPathname(pathOnly || '/');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const toggleCompare = (code: string) => {
    setCompareCodes((prev) => {
      if (prev.includes(code)) return prev.filter((c) => c !== code);
      if (prev.length >= 4) return prev;
      return [...prev, code];
    });
  };

  const handleSync = async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const res = await api.triggerSync();
      if (res.meta?.data_mode) {
        setDataMode(res.meta.data_mode);
      }
      if (res.data.error_fa) {
        setSyncNotice(res.data.error_fa);
      } else {
        setSyncNotice(res.data.note_fa || 'همگام‌سازی زنده از TSETMC با موفقیت انجام شد.');
      }
    } catch (e) {
      setSyncNotice(e instanceof Error ? e.message : 'خطا در اجرای همگام‌سازی');
    } finally {
      setSyncing(false);
    }
  };

  const isNavActive = (itemPath: string) => {
    if (itemPath === '/') return pathname === '/';
    return pathname === itemPath || pathname.startsWith(`${itemPath}/`);
  };

  const stockHistoryMatch = pathname.match(/^\/stocks\/([^/]+)\/history$/);
  const stockMatch = !stockHistoryMatch ? pathname.match(/^\/stocks\/([^/]+)$/) : null;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Bar: strictly 3 zones, single row, whitespace-nowrap links */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-sm">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Wordmark */}
          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-lg font-extrabold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            بورسینو
          </button>

          {/* Zone 2: Primary nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => navigate(item.path)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  isNavActive(item.path)
                    ? 'border-[var(--accent)] text-[var(--accent)] font-semibold'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              disabled={syncing}
              onClick={handleSync}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] px-3.5 py-1.5 text-xs font-medium text-white transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              به‌روزرسانی
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav className="md:hidden border-t border-[var(--border-hairline)] px-4 h-10 flex items-center justify-between gap-2 overflow-x-auto text-xs font-medium">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => navigate(item.path)}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                isNavActive(item.path)
                  ? 'border-[var(--accent)] text-[var(--accent)] font-semibold'
                  : 'border-transparent text-[var(--text-secondary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Permanent Test Mode Banner (Spec Section 6 & 8) */}
      {dataMode === 'test' && (
        <div className="border-b border-[var(--warn-border)] bg-[var(--warn-bg)]">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--warn-text)]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <strong className="font-bold">داده آزمایشی</strong>
              <span aria-hidden="true">·</span>
              <span>
                اتصال زنده به TSETMC نیازمند سرور ایرانی یا IRAN_BOURSE_PROXY است؛ اعداد زیر برای نمایش و آزمون ساختار واقعی بورسینو هستند.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label="تغییر حالت روشن و تیره"
              className="inline-flex items-center gap-1 font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDark ? <Sun className="h-3.5 w-3.5" aria-hidden="true" /> : <Moon className="h-3.5 w-3.5" aria-hidden="true" />}
              {isDark ? 'حالت روشن' : 'حالت تیره'}
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {syncNotice && pathname !== '/' && (
          <div className="mb-5 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] px-4 py-3 text-xs text-[var(--warn-text)] flex items-start justify-between gap-3">
            <span>{syncNotice}</span>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              بستن
            </button>
          </div>
        )}
        {pathname === '/' && (
          <OverviewPage onNavigate={navigate} onSync={handleSync} syncNotice={syncNotice} />
        )}
        {pathname === '/stocks' && (
          <StocksPage
            onNavigate={navigate}
            compareCodes={compareCodes}
            onToggleCompare={toggleCompare}
          />
        )}
        {stockHistoryMatch && (
          <HistoricalPerformancePage
            insCode={decodeURIComponent(stockHistoryMatch[1])}
            isDark={isDark}
            onNavigate={navigate}
          />
        )}
        {stockMatch && (
          <StockDetailPage
            insCode={decodeURIComponent(stockMatch[1])}
            isDark={isDark}
            onNavigate={navigate}
            compareCodes={compareCodes}
            onToggleCompare={toggleCompare}
          />
        )}
        {pathname === '/economy' && <EconomyPage isDark={isDark} />}
        {pathname === '/portfolio' && <PortfolioPage onNavigate={navigate} />}
        {pathname === '/backtest' && <BacktestPage isDark={isDark} onNavigate={navigate} />}
        {pathname === '/compare' && (
          <ComparePage
            compareCodes={compareCodes}
            onToggleCompare={toggleCompare}
            onNavigate={navigate}
          />
        )}
        {pathname === '/method' && <MethodPage />}
        {pathname !== '/' &&
          pathname !== '/stocks' &&
          !stockHistoryMatch &&
          !stockMatch &&
          pathname !== '/economy' &&
          pathname !== '/portfolio' &&
          pathname !== '/backtest' &&
          pathname !== '/compare' &&
          pathname !== '/method' && (
            <OverviewPage onNavigate={navigate} onSync={handleSync} syncNotice={syncNotice} />
          )}
      </main>

      {/* Fixed Disclaimer Footer (Exact Persian text from Spec Section 8) */}
      <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] mt-8">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-[var(--text-muted)]">
          <p>
            بورسینو ابزار تحلیلی است و توصیهٔ خرید یا فروش نیست. امتیازها تضمینی برای بازده آینده نیستند.
          </p>
          {dataMode !== 'test' && (
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDark ? <Sun className="h-3.5 w-3.5" aria-hidden="true" /> : <Moon className="h-3.5 w-3.5" aria-hidden="true" />}
              {isDark ? 'حالت روشن' : 'حالت تیره'}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
