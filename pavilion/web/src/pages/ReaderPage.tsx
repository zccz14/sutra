import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  GitBranch,
  Image as ImageIcon,
  Languages,
  List,
  Loader2,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  ApiError,
  detectClientSutraLang,
  fetchSutraDetail,
  fetchSutraTranslations,
  formatClientExport,
  ingestRepo,
  refreshRepo,
  translateSutra,
  type RecentSutra,
  type SutraLang,
} from '../lib/api';
import {
  formatBytes,
  formatCompactNumber,
  formatOrderNumber,
  formatRelativeTime,
  shortSha,
} from '../lib/format';
import { useI18n } from '../lib/i18n';
import { ContractCard, type TranslationViewMode } from '../components/ContractCard';
import { ExportDialog } from '../components/ExportDialog';
import { ShareCardDialog } from '../components/ShareCardDialog';
import { Badge, Button, cn, Input } from '../components/ui/primitives';

type ContractFilter = 'all' | 'abstract' | 'concrete';

export function ReaderPage({
  onVisited,
}: {
  onVisited: (item: RecentSutra) => void;
}) {
  const { owner = '', repo = '' } = useParams();
  const { lang, t } = useI18n();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<ContractFilter>('all');
  const [queryText, setQueryText] = useState('');
  const [expandAll, setExpandAll] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [mobileOutlineOpen, setMobileOutlineOpen] = useState(false);
  const [translationMode, setTranslationMode] = useState<TranslationViewMode>('original');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const detailQuery = useQuery({
    queryKey: ['sutra', owner.toLowerCase(), repo.toLowerCase()],
    queryFn: () => fetchSutraDetail(owner, repo),
    enabled: Boolean(owner && repo),
    retry: (failureCount, err) => {
      if (err instanceof ApiError && err.status === 404) return false;
      return failureCount < 1;
    },
  });

  const sutra = detailQuery.data;

  const sourceLang: SutraLang = useMemo(
    () => (sutra ? detectClientSutraLang(sutra.entries) : 'en'),
    [sutra],
  );
  const targetLang: SutraLang = sourceLang === 'zh' ? 'en' : 'zh';

  // Read-only cached translations query (zero LLM cost)
  const translationsQuery = useQuery({
    queryKey: ['sutra-translations', owner.toLowerCase(), repo.toLowerCase(), targetLang],
    queryFn: () => fetchSutraTranslations(owner, repo, targetLang),
    enabled: Boolean(sutra && owner && repo),
    staleTime: 5 * 60 * 1000,
  });

  const translationsMap = translationsQuery.data?.translations ?? {};
  const allTranslationsCached = Boolean(
    sutra &&
      translationsQuery.data &&
      translationsQuery.data.cachedCount >= sutra.entries.length,
  );

  const translateMutation = useMutation({
    mutationFn: () => translateSutra(owner, repo, targetLang),
    onSuccess: (res, _vars, _ctx) => {
      queryClient.setQueryData(
        ['sutra-translations', owner.toLowerCase(), repo.toLowerCase(), targetLang],
        {
          sourceLang: res.sourceLang,
          targetLang: res.targetLang,
          totalEntries: sutra?.entries.length ?? Object.keys(res.translations).length,
          cachedCount: Object.keys(res.translations).length,
          translationEnabled: true,
          translations: res.translations,
        },
      );
      if (res.translatedCount > 0) {
        toast.success(t('readerTransDone'));
      }
    },
    onError: (err) => {
      setTranslationMode('original');
      toast.error(err instanceof ApiError ? err.message : err.message);
    },
  });

  const handleSwitchTranslationMode = (nextMode: TranslationViewMode) => {
    if (nextMode === 'original') {
      setTranslationMode('original');
      return;
    }
    setTranslationMode(nextMode);
    if (!allTranslationsCached && !translateMutation.isPending) {
      translateMutation.mutate();
    }
  };

  useEffect(() => {
    if (!sutra) return;
    onVisited({
      owner: sutra.owner,
      repo: sutra.repo,
      displayName: sutra.displayName,
      contractCount: sutra.contractCount,
    });
  }, [sutra?.displayName, sutra?.contractCount]);

  useEffect(() => {
    setFilter('all');
    setQueryText('');
    setExpandAll(false);
    setExpandedIds(new Set());
    setFocusedId(null);
    setTranslationMode('original');
  }, [owner, repo]);

  const refreshMutation = useMutation({
    mutationFn: () => refreshRepo(owner, repo),
    onSuccess: (res) => {
      queryClient.setQueryData(['sutra', owner.toLowerCase(), repo.toLowerCase()], res.sutra);
      queryClient.invalidateQueries({ queryKey: ['sutras'] });
      queryClient.invalidateQueries({
        queryKey: ['sutra-translations', owner.toLowerCase(), repo.toLowerCase()],
      });
      toast.success(
        res.status === 'updated' ? t('submitSuccessUpdated') : t('submitSuccessUnchanged'),
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : err.message);
    },
  });

  const tryIngestMutation = useMutation({
    mutationFn: () => ingestRepo({ repo: `${owner}/${repo}` }),
    onSuccess: (res) => {
      queryClient.setQueryData(['sutra', owner.toLowerCase(), repo.toLowerCase()], res.sutra);
      queryClient.invalidateQueries({ queryKey: ['sutras'] });
      toast.success(t('submitSuccessIngested'));
    },
  });

  const visibleEntries = useMemo(() => {
    if (!sutra) return [];
    const q = queryText.trim().toLowerCase();
    return sutra.entries.filter((entry) => {
      if (filter === 'abstract' && entry.sliceCount !== 0) return false;
      if (filter === 'concrete' && entry.sliceCount === 0) return false;
      if (!q) return true;
      const tr = translationsMap[entry.id]?.text ?? '';
      return (
        entry.text.toLowerCase().includes(q) ||
        tr.toLowerCase().includes(q) ||
        entry.id.toLowerCase().includes(q) ||
        entry.rank.toLowerCase().includes(q)
      );
    });
  }, [sutra, filter, queryText, translationsMap]);

  const isExpanded = (id: string) => expandAll || expandedIds.has(id);

  const toggleEntryExpand = (id: string) => {
    if (expandAll) {
      const next = new Set((sutra?.entries ?? []).map((e) => e.id));
      next.delete(id);
      setExpandAll(false);
      setExpandedIds(next);
      return;
    }
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const jumpToContract = (id: string) => {
    setFocusedId(id);
    setMobileOutlineOpen(false);
    const el = document.getElementById(`contract-${id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Keyboard shortcuts for calm, hands-on-keyboard reading
  useEffect(() => {
    if (!sutra) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'e') {
        e.preventDefault();
        setExportOpen(true);
      } else if (e.key === 'c') {
        e.preventDefault();
        setCardOpen(true);
      } else if (e.key === 'j' || e.key === 'k') {
        if (visibleEntries.length === 0) return;
        e.preventDefault();
        const curIdx = focusedId ? visibleEntries.findIndex((x) => x.id === focusedId) : -1;
        const nextIdx =
          e.key === 'j'
            ? Math.min(curIdx + 1, visibleEntries.length - 1)
            : Math.max(curIdx <= 0 ? 0 : curIdx - 1, 0);
        const targetEntry = visibleEntries[nextIdx];
        if (targetEntry) jumpToContract(targetEntry.id);
      } else if (e.key === 's' && focusedId) {
        const entry = visibleEntries.find((x) => x.id === focusedId);
        if (entry && entry.sliceCount > 0) {
          e.preventDefault();
          toggleEntryExpand(entry.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sutra, visibleEntries, focusedId, expandAll]);

  const handleCopyExport = async () => {
    if (!sutra) return;
    try {
      await navigator.clipboard.writeText(formatClientExport(sutra.entries));
      toast.success(t('readerCopied'));
    } catch {
      // ignore
    }
  };

  if (detailQuery.isLoading) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <div className="space-y-4">
          <div className="h-8 w-56 animate-pulse rounded bg-[var(--secondary)]" />
          <div className="h-4 w-96 animate-pulse rounded bg-[var(--secondary)]" />
          <div className="mt-8 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-lg bg-[var(--secondary)]/60" />
            ))}
          </div>
        </div>
      </main>
    );
  }

  if (detailQuery.isError) {
    const notFound = detailQuery.error instanceof ApiError && detailQuery.error.status === 404;
    const tryErr =
      tryIngestMutation.error instanceof ApiError
        ? tryIngestMutation.error.message
        : tryIngestMutation.error instanceof Error
          ? tryIngestMutation.error.message
          : null;

    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
        <BookOpen className="mx-auto h-9 w-9 text-[var(--muted-foreground)]" />
        <h1 className="mt-4 font-serif-editorial text-xl font-semibold">
          {notFound ? t('readerNotFoundTitle') : detailQuery.error.message}
        </h1>
        <p className="mt-2 font-mono text-xs text-[var(--muted-foreground)]">
          {owner}/{repo}
        </p>
        {notFound && (
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t('readerNotFoundDesc')}</p>
        )}

        {tryErr && (
          <div className="mt-4 flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-left text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{tryErr}</span>
          </div>
        )}

        <div className="mt-6 flex items-center justify-center gap-2">
          <Link to="/">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t('readerBack')}</span>
            </Button>
          </Link>
          {notFound && (
            <Button
              size="sm"
              onClick={() => tryIngestMutation.mutate()}
              disabled={tryIngestMutation.isPending}
            >
              {tryIngestMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{t('readerTryIngest')}</span>
            </Button>
          )}
        </div>
      </main>
    );
  }

  if (!sutra) return null;

  const outlinePanel = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          {t('readerOutline')}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-[var(--muted-foreground)]">
          {visibleEntries.length}/{sutra.contractCount}
        </span>
      </div>
      <div className="border-b border-[var(--border)] p-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <Input
            ref={searchInputRef}
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder={t('readerSearchPlaceholder')}
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {visibleEntries.map((entry) => {
          const isAbstract = entry.sliceCount === 0;
          const active = focusedId === entry.id;
          const displayOutlineText =
            translationMode !== 'original' && translationsMap[entry.id]?.text
              ? translationsMap[entry.id].text
              : entry.text;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => jumpToContract(entry.id)}
              className={cn(
                'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                active
                  ? 'bg-[var(--accent)] text-[var(--foreground)] font-medium'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]',
              )}
            >
              <span className="mt-0.5 w-5 shrink-0 font-mono text-[10px] tabular-nums opacity-75">
                {formatOrderNumber(entry.order)}
              </span>
              <span
                className={cn(
                  'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                  isAbstract ? 'bg-[var(--foreground)]' : 'border border-[var(--muted-foreground)]',
                )}
              />
              <span className="line-clamp-2 leading-snug">{displayOutlineText}</span>
            </button>
          );
        })}
      </div>
      <div className="border-t border-[var(--border)] px-3 py-2 text-[10px] leading-relaxed text-[var(--muted-foreground)]">
        {t('readerShortcuts')}
      </div>
    </div>
  );

  const translatedLabel = targetLang === 'en' ? t('readerTransEn') : t('readerTransZh');

  return (
    <div className="mx-auto flex max-w-6xl">
      {/* Desktop sticky Table of Contracts (经目) */}
      <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-72 shrink-0 border-r border-[var(--border)] bg-[var(--sidebar)] lg:block">
        {outlinePanel}
      </aside>

      {/* Mobile Outline Drawer */}
      {mobileOutlineOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-black/40 lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileOutlineOpen(false);
          }}
        >
          <div className="h-full w-80 max-w-[85vw] border-r border-[var(--border)] bg-[var(--sidebar)] shadow-2xl">
            {outlinePanel}
          </div>
        </div>
      )}

      {/* Center Immersive Reading Column */}
      <main className="min-w-0 flex-1 px-4 pb-20 pt-6 sm:px-8 sm:pt-8">
        <div className="mx-auto max-w-[740px]">
          {/* Breadcrumb & top actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-foreground)] no-underline hover:text-[var(--foreground)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t('readerBack')}</span>
            </Link>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="outline"
                size="xs"
                className="lg:hidden"
                onClick={() => setMobileOutlineOpen(true)}
              >
                <List className="h-3.5 w-3.5" />
                <span>{t('readerOutline')}</span>
              </Button>
              <Button variant="outline" size="xs" onClick={handleCopyExport}>
                <Copy className="h-3.5 w-3.5" />
                <span>{t('readerCopyExport')}</span>
              </Button>
              <Button variant="outline" size="xs" onClick={() => setCardOpen(true)}>
                <ImageIcon className="h-3.5 w-3.5" />
                <span>{t('readerShareCard')}</span>
              </Button>
              <Button variant="outline" size="xs" onClick={() => setExportOpen(true)}>
                <FileText className="h-3.5 w-3.5" />
                <span>{t('readerExport')}</span>
              </Button>
              <Button
                variant="outline"
                size="xs"
                onClick={() => refreshMutation.mutate()}
                disabled={refreshMutation.isPending}
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', refreshMutation.isPending && 'animate-spin')}
                />
                <span>{refreshMutation.isPending ? t('readerRefreshing') : t('readerRefresh')}</span>
              </Button>
              <a href={sutra.htmlUrl} target="_blank" rel="noreferrer" className="no-underline">
                <Button variant="ghost" size="xs">
                  <span>{t('readerOpenGithub')}</span>
                  <ExternalLink className="h-3 w-3" />
                </Button>
              </a>
            </div>
          </div>

          {/* Book Cover / Sutra Header */}
          <header className="mt-5 border-b border-[var(--border)] pb-6">
            <div className="flex items-center gap-3">
              {sutra.ownerAvatarUrl && (
                <img
                  src={sutra.ownerAvatarUrl}
                  alt={sutra.owner}
                  className="h-9 w-9 rounded-full border border-[var(--border)] grayscale"
                />
              )}
              <div className="min-w-0">
                <h1 className="truncate font-mono text-xl font-semibold tracking-tight text-[var(--foreground)] sm:text-2xl">
                  {sutra.displayName}
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--muted-foreground)]">
                  {sutra.language && <Badge variant="secondary">{sutra.language}</Badge>}
                  {sutra.license && <Badge variant="outline">{sutra.license}</Badge>}
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Star className="h-3.5 w-3.5" />
                    {formatCompactNumber(sutra.stars)}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <GitBranch className="h-3 w-3" />
                    {sutra.defaultBranch}
                    {sutra.commitSha ? `@${shortSha(sutra.commitSha)}` : ''}
                  </span>
                  <span>
                    {t('readerSyncedAt')} {formatRelativeTime(sutra.fetchedAt, t, lang)}
                  </span>
                </div>
              </div>
            </div>

            {sutra.description && (
              <p className="mt-4 text-sm leading-relaxed text-[var(--muted-foreground)]">
                {sutra.description}
              </p>
            )}

            {/* Quick numeric summary */}
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 font-mono text-xs tabular-nums text-[var(--muted-foreground)]">
              <span className="font-semibold text-[var(--foreground)]">
                {sutra.contractCount} {t('cardContracts')}
              </span>
              <span>
                {sutra.abstractCount} {t('cardAxioms')}
              </span>
              <span>
                {sutra.sliceCount} {t('cardSlices')} · {sutra.totalSliceLines} {t('cardLines')}
              </span>
              <span>{formatBytes(sutra.rawBytes)}</span>
            </div>
          </header>

          {/* Reading Mode, Translation & Filter Bar */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex rounded-md border border-[var(--border)] p-0.5">
              {(
                [
                  { id: 'all', label: `${t('readerFilterAll')} (${sutra.contractCount})` },
                  { id: 'abstract', label: `${t('readerFilterAbstract')} (${sutra.abstractCount})` },
                  { id: 'concrete', label: `${t('readerFilterConcrete')} (${sutra.concreteCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    'rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer tabular-nums',
                    filter === tab.id
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Translation mode toggle (Original / Translated / Bilingual) */}
              <div className="inline-flex items-center rounded-md border border-[var(--border)] p-0.5">
                <button
                  type="button"
                  onClick={() => handleSwitchTranslationMode('original')}
                  className={cn(
                    'rounded px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                    translationMode === 'original'
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                  )}
                >
                  {t('readerTransOriginal')}
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchTranslationMode('translated')}
                  disabled={translateMutation.isPending}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-60',
                    translationMode === 'translated'
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                  )}
                >
                  {translateMutation.isPending && translationMode === 'translated' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Languages className="h-3 w-3" />
                  )}
                  <span>{translateMutation.isPending && translationMode === 'translated' ? t('readerTranslating') : translatedLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchTranslationMode('bilingual')}
                  disabled={translateMutation.isPending}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-60',
                    translationMode === 'bilingual'
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                  )}
                >
                  {translateMutation.isPending && translationMode === 'bilingual' && (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  )}
                  <span>{t('readerTransBilingual')}</span>
                </button>
              </div>

              <div className="inline-flex rounded-md border border-[var(--border)] p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setExpandAll(false);
                    setExpandedIds(new Set());
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    !expandAll
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                  )}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>{t('readerModeProse')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExpandAll(true)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    expandAll
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                  )}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span>{t('readerModeSlices')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Mobile inline search */}
          <div className="mt-3 lg:hidden">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
              <Input
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder={t('readerSearchPlaceholder')}
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          {/* Precedence rule hint */}
          <p className="mt-4 text-xs text-[var(--muted-foreground)]">{t('readerOrderHint')}</p>

          {translationMode !== 'original' && (
            <div className="mt-2.5 flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--secondary)]/45 px-3 py-2 text-xs text-[var(--muted-foreground)]">
              <Languages className="h-3.5 w-3.5 shrink-0 text-[var(--foreground)]" />
              <span>
                {translateMutation.isPending ? t('readerTranslating') : t('readerTransNotice')}
              </span>
            </div>
          )}

          {/* Ordered Contract Stream */}
          <section className="mt-4 space-y-3">
            {visibleEntries.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border)] px-6 py-12 text-center text-xs text-[var(--muted-foreground)]">
                {t('readerNoMatch')}
              </div>
            ) : (
              visibleEntries.map((entry) => {
                const tr = translationsMap[entry.id];
                return (
                  <ContractCard
                    key={entry.id}
                    entry={entry}
                    expanded={isExpanded(entry.id)}
                    focused={focusedId === entry.id}
                    translationMode={translationMode}
                    translatedText={tr?.text}
                    translatedFrom={tr?.sourceLang}
                    translatedTo={targetLang}
                    onToggleExpand={() => toggleEntryExpand(entry.id)}
                    onFocus={() => setFocusedId(entry.id)}
                  />
                );
              })
            )}
          </section>

          {/* Honest Snapshot Metadata Footer */}
          <footer className="mt-10 rounded-lg border border-[var(--border)] bg-[var(--secondary)]/35 p-4 text-xs text-[var(--muted-foreground)] space-y-2.5">
            <div className="font-medium text-[var(--foreground)]">{t('readerSnapshotNote')}</div>
            <p className="leading-relaxed">{t('readerSnapshotDetail')}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 font-mono text-[11px]">
              <span>
                {t('readerScope')}: {sutra.scope.include.join(', ') || '—'}
              </span>
              {sutra.scope.exclude.length > 0 && (
                <span>
                  {t('readerExclude')}: {sutra.scope.exclude.join(', ')}
                </span>
              )}
              {(sutra.limits.max_slice_lines || sutra.limits.max_entry_lines) && (
                <span>
                  {t('readerLimits')}: slice≤{sutra.limits.max_slice_lines ?? '∞'} / entry≤
                  {sutra.limits.max_entry_lines ?? '∞'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] opacity-80">
              <span>path: {sutra.sutraPath}</span>
              {sutra.commitSha && <span>commit: {sutra.commitSha}</span>}
              <span>sha256: {sutra.rawSha256.slice(0, 16)}…</span>
            </div>
          </footer>
        </div>
      </main>

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} sutra={sutra} />
      <ShareCardDialog open={cardOpen} onClose={() => setCardOpen(false)} sutra={sutra} />
    </div>
  );
}
