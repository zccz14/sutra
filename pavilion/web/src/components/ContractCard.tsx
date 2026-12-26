import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Code2, Copy } from 'lucide-react';
import { toast } from 'sonner';
import type { SutraEntry, SutraLang } from '../lib/api';
import { formatOrderNumber } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, cn } from './ui/primitives';

export type TranslationViewMode = 'original' | 'translated' | 'bilingual';

function countLinesQuick(s: string): number {
  if (!s) return 1;
  const trimmed = s.endsWith('\r\n') ? s.slice(0, -2) : s.endsWith('\n') ? s.slice(0, -1) : s;
  return trimmed ? trimmed.split('\n').length : 1;
}

export function ContractCard({
  entry,
  expanded,
  focused,
  translationMode = 'original',
  translatedText,
  translatedFrom,
  translatedTo,
  onToggleExpand,
  onFocus,
}: {
  entry: SutraEntry;
  expanded: boolean;
  focused: boolean;
  translationMode?: TranslationViewMode;
  translatedText?: string;
  translatedFrom?: SutraLang;
  translatedTo?: SutraLang;
  onToggleExpand: () => void;
  onFocus: () => void;
}) {
  const { t } = useI18n();
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const isAbstract = entry.sliceCount === 0;
  const hasRealTranslation = Boolean(
    translatedText &&
      translatedText !== entry.text &&
      translatedFrom &&
      translatedTo &&
      translatedFrom !== translatedTo,
  );
  const showTranslated = translationMode !== 'original' && hasRealTranslation;
  const showBilingual = translationMode === 'bilingual' && hasRealTranslation;

  const copySlice = async (slice: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(slice);
      setCopiedIdx(idx);
      toast.success(t('readerCopied'));
      window.setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <article
      id={`contract-${entry.id}`}
      onClick={onFocus}
      className={cn(
        'scroll-mt-24 rounded-lg border transition-colors',
        isAbstract
          ? 'border-[var(--border)] border-l-2 border-l-[var(--foreground)] bg-[var(--axiom-bg)]'
          : 'border-[var(--border)] bg-[var(--card)]',
        focused && 'ring-1 ring-[var(--foreground)]/40',
      )}
    >
      <div className="flex gap-3.5 px-4 py-4 sm:gap-5 sm:px-5 sm:py-4.5">
        {/* Order column */}
        <div className="w-8 shrink-0 pt-0.5 text-right">
          <span
            className={cn(
              'font-mono text-xs tabular-nums',
              isAbstract
                ? 'font-semibold text-[var(--foreground)]'
                : 'text-[var(--muted-foreground)]',
            )}
          >
            {formatOrderNumber(entry.order)}
          </span>
        </div>

        {/* Content column */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {isAbstract ? (
              <Badge variant="default" className="text-[10px] tracking-wide">
                {t('readerAxiomBadge')}
              </Badge>
            ) : (
              <Badge variant="secondary" className="text-[10px]">
                {t('readerConcreteBadge')}
              </Badge>
            )}
            <span className="font-mono text-[11px] text-[var(--muted-foreground)]">{entry.id}</span>
            <span className="text-[10px] text-[var(--muted-foreground)]/60">·</span>
            <span
              className="font-mono text-[11px] text-[var(--muted-foreground)]/80"
              title={`rank: ${entry.rank}`}
            >
              rank:{entry.rank}
            </span>
            {showTranslated && translatedFrom && translatedTo && (
              <>
                <span className="text-[10px] text-[var(--muted-foreground)]/60">·</span>
                <span className="rounded bg-[var(--secondary)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
                  {translatedFrom}→{translatedTo}
                </span>
              </>
            )}
          </div>

          <p
            className={cn(
              'mt-2.5 whitespace-pre-wrap break-words text-[var(--foreground)]',
              isAbstract
                ? 'font-serif-editorial text-[16px] leading-[1.85] font-medium'
                : 'text-[14.5px] leading-[1.78]',
            )}
          >
            {showTranslated ? translatedText : entry.text}
          </p>

          {showBilingual && (
            <div className="mt-2.5 border-t border-dashed border-[var(--border)] pt-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]/80">
                {t('readerOriginalLabel')}
              </span>
              <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-[1.7] text-[var(--muted-foreground)]">
                {entry.text}
              </p>
            </div>
          )}

          {!isAbstract && (
            <div className="mt-3">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleExpand();
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-xs text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)] cursor-pointer"
              >
                {expanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                <Code2 className="h-3.5 w-3.5" />
                <span>{expanded ? t('readerHideSlices') : t('readerShowSlices')}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-80">
                  ({entry.sliceCount} {t('cardSlices')} · {entry.sliceLines} {t('cardLines')})
                </span>
              </button>

              {expanded && (
                <div className="mt-3 space-y-2.5">
                  {entry.slices.map((slice, idx) => {
                    const lines = countLinesQuick(slice);
                    return (
                      <div
                        key={idx}
                        className="overflow-hidden rounded-md border border-[var(--border)] bg-[var(--code-bg)]"
                      >
                        <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-1.5 text-[11px] text-[var(--muted-foreground)]">
                          <span className="font-mono tabular-nums">
                            {t('readerSliceIndex')} #{idx + 1} · {lines} {t('cardLines')}
                          </span>
                          <Button
                            variant="ghost"
                            size="xs"
                            className="h-6 px-2 text-[11px]"
                            onClick={(e) => {
                              e.stopPropagation();
                              copySlice(slice, idx);
                            }}
                          >
                            {copiedIdx === idx ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{t('readerCopySlice')}</span>
                          </Button>
                        </div>
                        <pre className="m-0 max-h-[460px] overflow-auto p-3 text-[12px] leading-[1.6] text-[var(--foreground)]">
                          <code>{slice}</code>
                        </pre>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
