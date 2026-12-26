import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import type { SutraDetail } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, cn, Dialog } from './ui/primitives';

type CardTheme = 'light' | 'dark';
type CardLangOption = 'auto' | 'en' | 'zh';
type SnippetFormat = 'markdown' | 'picture' | 'url';

function buildCardUrl(
  origin: string,
  sutra: SutraDetail,
  opts: { theme: CardTheme; lang: CardLangOption; explicitTheme?: boolean },
): string {
  const base = `${origin}/card/${encodeURIComponent(sutra.owner)}/${encodeURIComponent(sutra.repo)}.svg`;
  const params = new URLSearchParams();
  if (opts.explicitTheme || opts.theme !== 'light') {
    params.set('theme', opts.theme);
  }
  if (opts.lang !== 'auto') {
    params.set('lang', opts.lang);
  }
  if (sutra.sutraPath && sutra.sutraPath !== 'sutra.json') {
    params.set('path', sutra.sutraPath);
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function ShareCardDialog({
  open,
  onClose,
  sutra,
}: {
  open: boolean;
  onClose: () => void;
  sutra: SutraDetail;
}) {
  const { t } = useI18n();
  const [cardTheme, setCardTheme] = useState<CardTheme>('light');
  const [cardLang, setCardLang] = useState<CardLangOption>('auto');
  const [format, setFormat] = useState<SnippetFormat>('picture');
  const [copied, setCopied] = useState(false);

  const origin =
    typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? window.location.origin
      : 'https://sutra.ntnl.io';

  const previewUrl = useMemo(
    () => buildCardUrl('', sutra, { theme: cardTheme, lang: cardLang, explicitTheme: true }),
    [sutra, cardTheme, cardLang],
  );

  const publicOrigin =
    origin.includes('localhost') || origin.includes('127.0.0.1') ? 'https://sutra.ntnl.io' : origin;

  const readerUrl = `${publicOrigin}/#/s/${encodeURIComponent(sutra.owner)}/${encodeURIComponent(sutra.repo)}`;

  const snippet = useMemo(() => {
    const selectedUrl = buildCardUrl(publicOrigin, sutra, { theme: cardTheme, lang: cardLang });
    if (format === 'url') {
      return selectedUrl;
    }
    if (format === 'markdown') {
      return `[![${sutra.displayName} — Sutra Card](${selectedUrl})](${readerUrl})`;
    }
    const darkUrl = buildCardUrl(publicOrigin, sutra, {
      theme: 'dark',
      lang: cardLang,
      explicitTheme: true,
    });
    const lightUrl = buildCardUrl(publicOrigin, sutra, {
      theme: 'light',
      lang: cardLang,
      explicitTheme: true,
    });
    const fallbackUrl = buildCardUrl(publicOrigin, sutra, { theme: 'light', lang: cardLang });
    return [
      `<a href="${readerUrl}">`,
      `  <picture>`,
      `    <source media="(prefers-color-scheme: dark)" srcset="${darkUrl}" />`,
      `    <source media="(prefers-color-scheme: light)" srcset="${lightUrl}" />`,
      `    <img alt="${sutra.displayName} — Sutra Card" src="${fallbackUrl}" width="800" />`,
      `  </picture>`,
      `</a>`,
    ].join('\n');
  }, [publicOrigin, sutra, cardTheme, cardLang, format, readerUrl]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      toast.success(t('readerCopied'));
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('shareCardTitle')}
      description={t('shareCardDesc')}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        {/* Live SVG Card Preview */}
        <div
          className={cn(
            'rounded-lg border border-[var(--border)] p-4 transition-colors',
            cardTheme === 'dark' ? 'bg-[#09090b]' : 'bg-[#f4f4f5]',
          )}
        >
          <img
            src={previewUrl}
            alt={`${sutra.displayName} Sutra Card`}
            className="mx-auto block w-full max-w-[740px] h-auto rounded-lg"
          />
        </div>

        {/* Options Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Theme toggle */}
            <div className="inline-flex rounded-md border border-[var(--border)] p-0.5">
              {(['light', 'dark'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setCardTheme(mode)}
                  className={cn(
                    'rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    cardTheme === mode
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                  )}
                >
                  {mode === 'light' ? t('shareCardThemeLight') : t('shareCardThemeDark')}
                </button>
              ))}
            </div>

            {/* Language toggle: Auto / EN / 中文 */}
            <div className="inline-flex rounded-md border border-[var(--border)] p-0.5">
              {(
                [
                  { id: 'auto', label: t('shareCardLangAuto') },
                  { id: 'en', label: 'EN' },
                  { id: 'zh', label: '中文' },
                ] as const
              ).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setCardLang(l.id)}
                  className={cn(
                    'rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    cardLang === l.id
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                  )}
                >
                  {l.label}
                </button>
              ))}
            </div>

            {/* Snippet format toggle */}
            <div className="inline-flex rounded-md border border-[var(--border)] p-0.5">
              {(
                [
                  { id: 'picture', label: t('shareCardFmtPicture') },
                  { id: 'markdown', label: 'Markdown' },
                  { id: 'url', label: 'URL' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFormat(tab.id)}
                  className={cn(
                    'rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    format === tab.id
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <a href={previewUrl} target="_blank" rel="noreferrer" className="no-underline">
              <Button variant="outline" size="sm">
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{t('shareCardOpenSvg')}</span>
              </Button>
            </a>
            <Button variant="default" size="sm" onClick={handleCopy}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{t('shareCardCopy')}</span>
            </Button>
          </div>
        </div>

        {/* Embed Code Box */}
        <pre className="max-h-48 overflow-auto rounded-md border border-[var(--border)] bg-[var(--code-bg)] p-3 font-mono text-xs leading-relaxed text-[var(--foreground)] whitespace-pre">
          {snippet}
        </pre>

        <p className="text-[11px] leading-relaxed text-[var(--muted-foreground)]">
          {t('shareCardCacheNote')}
        </p>
      </div>
    </Dialog>
  );
}
