import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Languages, Menu, Moon, Plus, Sun } from 'lucide-react';
import { useI18n, type Lang } from '../lib/i18n';
import { PavilionLogo } from './PavilionLogo';
import { Button, cn } from './ui/primitives';

export function TopBar({
  dark,
  onToggleTheme,
  onOpenDrawer,
  onOpenSubmit,
  rightSlot,
}: {
  dark: boolean;
  onToggleTheme: () => void;
  onOpenDrawer: () => void;
  onOpenSubmit: () => void;
  rightSlot?: React.ReactNode;
}) {
  const { lang, setLang, t } = useI18n();
  const [langOpen, setLangOpen] = useState(false);
  const langRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!langOpen) return;
    const onDown = (e: MouseEvent) => {
      if (langRef.current && !langRef.current.contains(e.target as Node)) setLangOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLangOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [langOpen]);

  const chooseLang = (next: Lang) => {
    setLang(next);
    setLangOpen(false);
  };

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-[var(--border)] bg-[var(--background)]/92 backdrop-blur-sm">
      <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <Button variant="ghost" size="icon" onClick={onOpenDrawer} aria-label="Menu">
            <Menu className="h-4 w-4" />
          </Button>
          <Link to="/" className="flex min-w-0 items-center gap-2.5 no-underline">
            <PavilionLogo className="h-7 w-7 shrink-0" />
            <div className="flex items-baseline gap-2 truncate">
              <span className="font-serif-editorial text-base font-semibold tracking-tight text-[var(--foreground)]">
                {t('appName')}
              </span>
              <span className="hidden text-xs text-[var(--muted-foreground)] sm:inline">
                {t('appEnglish')}
              </span>
            </div>
          </Link>
        </div>

        <div className="flex items-center gap-1.5">
          {rightSlot}
          <Button variant="default" size="sm" onClick={onOpenSubmit}>
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('navSubmit')}</span>
          </Button>

          {/* Language switcher: IconButton + dropdown per frontend manual */}
          <div ref={langRef} className="relative">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setLangOpen((o) => !o)}
              aria-label={t('langLabel')}
              title={t('langLabel')}
            >
              <Languages className="h-4 w-4" />
            </Button>
            {langOpen && (
              <div className="absolute right-0 z-50 mt-1 w-32 rounded-md border border-[var(--border)] bg-[var(--popover)] p-1 shadow-lg">
                {(
                  [
                    { value: 'zh', label: '中文' },
                    { value: 'en', label: 'English' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => chooseLang(item.value)}
                    className={cn(
                      'flex w-full items-center justify-between rounded-sm px-2.5 py-1.5 text-xs transition-colors cursor-pointer',
                      lang === item.value
                        ? 'bg-[var(--accent)] font-medium text-[var(--foreground)]'
                        : 'text-[var(--foreground)] hover:bg-[var(--accent)]',
                    )}
                  >
                    <span>{item.label}</span>
                    {lang === item.value && <Check className="h-3.5 w-3.5" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleTheme}
            aria-label={dark ? t('themeLight') : t('themeDark')}
            title={dark ? t('themeLight') : t('themeDark')}
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </div>
    </header>
  );
}
