import React, { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, Compass, ExternalLink, Library, Plus, ScrollText, X } from 'lucide-react';
import type { RecentSutra } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { PavilionLogo } from './PavilionLogo';
import { Button, cn } from './ui/primitives';

export function NavDrawer({
  open,
  onClose,
  recent,
  onOpenSubmit,
}: {
  open: boolean;
  onClose: () => void;
  recent: RecentSutra[];
  onOpenSubmit: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const go = (to: string) => {
    navigate(to);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-40 flex bg-black/35 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full w-[276px] flex-col border-r border-[var(--border)] bg-[var(--sidebar)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <PavilionLogo className="h-7 w-7" />
            <div>
              <div className="font-serif-editorial text-sm font-semibold leading-none tracking-tight">
                {t('appName')}
              </div>
              <div className="mt-1 text-[11px] leading-none text-[var(--muted-foreground)]">
                {t('appEnglish')}
              </div>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t('close')}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
          <div className="space-y-1">
            <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
              {t('navBrowse')}
            </div>
            <button
              type="button"
              onClick={() => go('/')}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors cursor-pointer',
                location.pathname === '/'
                  ? 'bg-[var(--accent)] font-medium text-[var(--foreground)]'
                  : 'text-[var(--foreground)] hover:bg-[var(--accent)]',
              )}
            >
              <Library className="h-4 w-4 shrink-0" />
              <span>{t('navShelf')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSubmit();
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--accent)] cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{t('navSubmit')}</span>
            </button>
            <button
              type="button"
              onClick={() => go('/about')}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors cursor-pointer',
                location.pathname === '/about'
                  ? 'bg-[var(--accent)] font-medium text-[var(--foreground)]'
                  : 'text-[var(--foreground)] hover:bg-[var(--accent)]',
              )}
            >
              <Compass className="h-4 w-4 shrink-0" />
              <span>{t('navAbout')}</span>
            </button>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
              <span>{t('navRecent')}</span>
              <span className="tabular-nums">{recent.length}</span>
            </div>
            {recent.length === 0 ? (
              <p className="px-2.5 py-1.5 text-xs text-[var(--muted-foreground)]">{t('navNoRecent')}</p>
            ) : (
              recent.map((item) => {
                const path = `/s/${item.owner}/${item.repo}`;
                const active = location.pathname.toLowerCase() === path.toLowerCase();
                return (
                  <button
                    key={item.displayName}
                    type="button"
                    onClick={() => go(path)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer',
                      active
                        ? 'bg-[var(--accent)] font-medium text-[var(--foreground)]'
                        : 'text-[var(--foreground)] hover:bg-[var(--accent)]',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]" />
                      <span className="truncate font-mono">{item.displayName}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-[10px] text-[var(--muted-foreground)]">
                      {item.contractCount}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="space-y-1">
            <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
              {t('navExternal')}
            </div>
            <a
              href="https://github.com/zccz14/sutra"
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-sm text-[var(--foreground)] no-underline transition-colors hover:bg-[var(--accent)]"
            >
              <span className="flex items-center gap-2.5">
                <ScrollText className="h-4 w-4 shrink-0" />
                <span>{t('navSutraCli')}</span>
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
            </a>
          </div>
        </nav>

        <div className="border-t border-[var(--border)] px-4 py-3 text-[11px] text-[var(--muted-foreground)]">
          sutra.ntnl.io · public snapshots
        </div>
      </aside>
    </div>
  );
}
