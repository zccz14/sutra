import React, { useEffect, useMemo, useState } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { NavDrawer } from './components/NavDrawer';
import { SubmitRepoDialog } from './components/SubmitRepoDialog';
import { TopBar } from './components/TopBar';
import { readRecentSutras, recordRecentSutra, type RecentSutra } from './lib/api';
import { EN, I18nContext, ZH, type DictKey, type Lang } from './lib/i18n';
import { AboutPage } from './pages/AboutPage';
import { LibraryPage } from './pages/LibraryPage';
import { ReaderPage } from './pages/ReaderPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const LANG_KEY = 'sutra-pavilion.lang.v1';
const THEME_KEY = 'sutra-pavilion.theme.v1';

export function App() {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (saved === 'en' || saved === 'zh') return saved;
    } catch {
      // ignore
    }
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  });

  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [recent, setRecent] = useState<RecentSutra[]>(() => readRecentSutras());

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [dark]);

  const setLang = (next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // ignore
    }
  };

  const i18n = useMemo(
    () => ({
      lang,
      setLang,
      t: (key: DictKey) => (lang === 'zh' ? ZH[key] : EN[key]),
    }),
    [lang],
  );

  const handleVisited = (item: RecentSutra) => {
    setRecent(recordRecentSutra(item));
  };

  return (
    <QueryClientProvider client={queryClient}>
      <I18nContext.Provider value={i18n}>
        <HashRouter>
          <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
            <TopBar
              dark={dark}
              onToggleTheme={() => setDark((d) => !d)}
              onOpenDrawer={() => setDrawerOpen(true)}
              onOpenSubmit={() => setSubmitOpen(true)}
            />
            <NavDrawer
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              recent={recent}
              onOpenSubmit={() => setSubmitOpen(true)}
            />
            <SubmitRepoDialog open={submitOpen} onClose={() => setSubmitOpen(false)} />

            <Routes>
              <Route path="/" element={<LibraryPage />} />
              <Route path="/s/:owner/:repo" element={<ReaderPage onVisited={handleVisited} />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
          <Toaster position="bottom-right" richColors={false} />
        </HashRouter>
      </I18nContext.Provider>
    </QueryClientProvider>
  );
}

export default App;
