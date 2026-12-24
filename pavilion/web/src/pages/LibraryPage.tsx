import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  GitBranch,
  Loader2,
  Search,
  Star,
} from 'lucide-react';
import { toast } from 'sonner';
import { ApiError, fetchSutras, ingestRepo, type SortMode, type SutraSummary } from '../lib/api';
import { formatCompactNumber, formatRelativeTime, shortSha } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Input, Select } from '../components/ui/primitives';

function SutraShelfCard({ item }: { item: SutraSummary }) {
  const { lang, t } = useI18n();
  const abstractRatio =
    item.contractCount > 0 ? Math.round((item.abstractCount / item.contractCount) * 100) : 0;

  return (
    <Link
      to={`/s/${item.owner}/${item.repo}`}
      className="group flex flex-col justify-between rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 no-underline transition-colors hover:border-[var(--foreground)]/45"
    >
      <div>
        {/* Top row: repo name + stars */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {item.ownerAvatarUrl ? (
              <img
                src={item.ownerAvatarUrl}
                alt={item.owner}
                className="h-6 w-6 shrink-0 rounded-full border border-[var(--border)] grayscale"
                loading="lazy"
              />
            ) : (
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--secondary)] text-[10px] font-mono">
                {item.owner.slice(0, 1).toUpperCase()}
              </div>
            )}
            <h2 className="truncate font-mono text-sm font-semibold text-[var(--foreground)] group-hover:underline">
              {item.displayName}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-2 text-xs text-[var(--muted-foreground)]">
            {item.language && <Badge variant="secondary">{item.language}</Badge>}
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Star className="h-3.5 w-3.5" />
              {formatCompactNumber(item.stars)}
            </span>
          </div>
        </div>

        {/* Description */}
        {item.description && (
          <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[var(--muted-foreground)]">
            {item.description}
          </p>
        )}

        {/* First Axiom preview — immediate taste of the repo's Soul */}
        {item.firstAxiom && (
          <blockquote className="mt-3.5 border-l-2 border-[var(--foreground)]/70 pl-3 font-serif-editorial text-[13.5px] leading-6 text-[var(--foreground)]/90 line-clamp-2">
            {item.firstAxiom}
          </blockquote>
        )}
      </div>

      {/* Metrics & honest snapshot footer */}
      <div className="mt-4 space-y-2.5 border-t border-[var(--border)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted-foreground)] tabular-nums">
          <div className="flex items-center gap-3">
            <span className="font-medium text-[var(--foreground)]">
              {item.contractCount} {t('cardContracts')}
            </span>
            <span>
              {item.abstractCount} {t('cardAxioms')}
            </span>
            <span>
              {item.sliceCount} {t('cardSlices')}
            </span>
          </div>
          <span className="font-mono text-[10px] opacity-75">
            {abstractRatio}% L0
          </span>
        </div>

        {/* Minimalist ratio bar */}
        <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--secondary)]">
          <div
            className="h-full bg-[var(--foreground)] transition-all"
            style={{ width: `${Math.max(abstractRatio, item.abstractCount > 0 ? 4 : 0)}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted-foreground)]">
          <span className="inline-flex items-center gap-1 font-mono truncate">
            <GitBranch className="h-3 w-3 shrink-0" />
            <span className="truncate">
              {item.defaultBranch}
              {item.commitSha ? `@${shortSha(item.commitSha)}` : ''}
            </span>
          </span>
          <span className="shrink-0">
            {formatRelativeTime(item.fetchedAt, t, lang)}
          </span>
        </div>
      </div>
    </Link>
  );
}

export function LibraryPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [language, setLanguage] = useState('all');
  const [sort, setSort] = useState<SortMode>('stars');
  const [quickRepo, setQuickRepo] = useState('');

  const listQuery = useQuery({
    queryKey: ['sutras', search, language, sort],
    queryFn: () => fetchSutras({ q: search, lang: language, sort }),
  });

  const ingestMutation = useMutation({
    mutationFn: ingestRepo,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['sutras'] });
      queryClient.setQueryData(
        ['sutra', res.sutra.owner.toLowerCase(), res.sutra.repo.toLowerCase()],
        res.sutra,
      );
      toast.success(
        res.status === 'ingested'
          ? t('submitSuccessIngested')
          : res.status === 'updated'
            ? t('submitSuccessUpdated')
            : t('submitSuccessUnchanged'),
      );
      setQuickRepo('');
      navigate(`/s/${res.sutra.owner}/${res.sutra.repo}`);
    },
  });

  const languageOptions = useMemo(() => {
    const langs = listQuery.data?.languages ?? [];
    return [
      { value: 'all', label: t('filterAllLanguages') },
      ...langs.map((l) => ({ value: l, label: l })),
    ];
  }, [listQuery.data?.languages, t]);

  const sortOptions = useMemo(
    () => [
      { value: 'stars', label: t('sortStars') },
      { value: 'updated', label: t('sortUpdated') },
      { value: 'contracts', label: t('sortContracts') },
      { value: 'recent', label: t('sortRecent') },
    ],
    [t],
  );

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickRepo.trim() || ingestMutation.isPending) return;
    ingestMutation.mutate({ repo: quickRepo.trim() });
  };

  const quickError =
    ingestMutation.error instanceof ApiError
      ? ingestMutation.error.message
      : ingestMutation.error instanceof Error
        ? ingestMutation.error.message
        : null;

  const stats = listQuery.data?.stats;
  const items = listQuery.data?.items ?? [];

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
      {/* Editorial Hero */}
      <section className="max-w-3xl">
        <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
          {t('heroEyebrow')}
        </div>
        <h1 className="mt-2.5 font-serif-editorial text-2xl font-semibold leading-snug tracking-tight text-[var(--foreground)] sm:text-4xl">
          {t('heroTitle')}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--muted-foreground)] sm:text-[15px]">
          {t('heroDesc')}
        </p>

        {/* Inline instant submit bar — error displayed directly underneath input */}
        <form onSubmit={handleQuickSubmit} className="mt-6 flex flex-col gap-2 sm:flex-row">
          <div className="flex-1">
            <Input
              value={quickRepo}
              onChange={(e) => {
                setQuickRepo(e.target.value);
                if (ingestMutation.error) ingestMutation.reset();
              }}
              placeholder={t('submitPlaceholder')}
              disabled={ingestMutation.isPending}
              className="h-10 font-mono text-xs sm:text-sm"
            />
          </div>
          <Button
            type="submit"
            className="h-10 shrink-0 px-5"
            disabled={!quickRepo.trim() || ingestMutation.isPending}
          >
            {ingestMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{t('submittingBtn')}</span>
              </>
            ) : (
              <>
                <span>{t('submitBtn')}</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
        </form>

        {quickError && (
          <div className="mt-2.5 flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{quickError}</span>
          </div>
        )}
      </section>

      {/* Quiet metrics strip */}
      <section className="mt-8 grid grid-cols-2 gap-3 border-y border-[var(--border)] py-4 sm:grid-cols-4">
        {[
          { label: t('statSutras'), value: stats?.totalSutras ?? 0 },
          { label: t('statContracts'), value: stats?.totalContracts ?? 0 },
          { label: t('statAbstract'), value: stats?.totalAbstract ?? 0 },
          { label: t('statSlices'), value: stats?.totalSlices ?? 0 },
        ].map((metric) => (
          <div key={metric.label} className="space-y-0.5">
            <div className="font-mono text-xl font-semibold tabular-nums tracking-tight text-[var(--foreground)]">
              {formatCompactNumber(metric.value)}
            </div>
            <div className="text-xs text-[var(--muted-foreground)]">{metric.label}</div>
          </div>
        ))}
      </section>

      {/* Search & Filter Toolbar */}
      <section className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          <Select
            value={language}
            onValueChange={setLanguage}
            options={languageOptions}
            className="w-40"
            ariaLabel={t('filterAllLanguages')}
          />
          <Select
            value={sort}
            onValueChange={(v) => setSort(v as SortMode)}
            options={sortOptions}
            className="w-40"
            ariaLabel={t('sortStars')}
          />
        </div>
      </section>

      {/* Shelf Grid */}
      <section className="mt-6">
        {listQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-52 animate-pulse rounded-lg border border-[var(--border)] bg-[var(--secondary)]/50"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border)] px-6 py-16 text-center">
            <BookOpen className="h-8 w-8 text-[var(--muted-foreground)]" />
            <h2 className="mt-3 text-sm font-medium text-[var(--foreground)]">{t('emptyTitle')}</h2>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--muted-foreground)]">
              {t('emptyDesc')}
            </p>
            {(search || language !== 'all') && (
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => {
                  setSearch('');
                  setLanguage('all');
                }}
              >
                {t('emptyReset')}
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {items.map((item) => (
              <SutraShelfCard key={item.fullName} item={item} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
