import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeft, Loader2, Radar } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError, fetchDiscoveryStatus, triggerDiscovery } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button } from '../components/ui/primitives';

export function AboutPage() {
  const { lang, t } = useI18n();
  const queryClient = useQueryClient();
  const statusQuery = useQuery({
    queryKey: ['discovery-status'],
    queryFn: fetchDiscoveryStatus,
  });

  const runMutation = useMutation({
    mutationFn: triggerDiscovery,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['discovery-status'] });
      queryClient.invalidateQueries({ queryKey: ['sutras'] });
      toast.success(`${t('discoverDone')} (+${res.ingestedCount})`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : err.message);
    },
  });

  const soulItems = [
    { title: t('aboutSoul1Title'), body: t('aboutSoul1Body') },
    { title: t('aboutSoul2Title'), body: t('aboutSoul2Body') },
    { title: t('aboutSoul3Title'), body: t('aboutSoul3Body') },
    { title: t('aboutSoul4Title'), body: t('aboutSoul4Body') },
  ];

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-foreground)] no-underline hover:text-[var(--foreground)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>{t('readerBack')}</span>
      </Link>

      <header className="mt-5 border-b border-[var(--border)] pb-6">
        <h1 className="font-serif-editorial text-2xl font-semibold tracking-tight sm:text-3xl">
          {t('aboutTitle')}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
          {t('aboutSubtitle')}
        </p>
      </header>

      <section className="mt-8 space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          {t('aboutSoulHeading')}
        </h2>
        <div className="space-y-3">
          {soulItems.map((item, idx) => (
            <div
              key={item.title}
              className="rounded-lg border border-[var(--border)] border-l-2 border-l-[var(--foreground)] bg-[var(--axiom-bg)] px-4 py-3.5"
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-[var(--muted-foreground)]">0{idx + 1}</span>
                <h3 className="text-sm font-semibold text-[var(--foreground)]">{item.title}</h3>
              </div>
              <p className="mt-1.5 font-serif-editorial text-sm leading-7 text-[var(--foreground)]/90">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          {t('aboutPublishHeading')}
        </h2>
        <ol className="space-y-2.5 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 text-sm leading-relaxed">
          <li className="flex gap-3">
            <span className="font-mono text-xs text-[var(--muted-foreground)]">01</span>
            <span>{t('aboutStep1')}</span>
          </li>
          <li className="flex gap-3">
            <span className="font-mono text-xs text-[var(--muted-foreground)]">02</span>
            <span>{t('aboutStep2')}</span>
          </li>
          <li className="flex gap-3">
            <span className="font-mono text-xs text-[var(--muted-foreground)]">03</span>
            <span>{t('aboutStep3')}</span>
          </li>
          <li className="flex gap-3">
            <span className="font-mono text-xs text-[var(--muted-foreground)]">04</span>
            <span>{t('aboutStep4')}</span>
          </li>
        </ol>
      </section>

      <section className="mt-10 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            {t('aboutDiscoveryHeading')}
          </h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() => runMutation.mutate()}
            disabled={runMutation.isPending}
          >
            {runMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Radar className="h-3.5 w-3.5" />
            )}
            <span>{runMutation.isPending ? t('discovering') : t('discoverNow')}</span>
          </Button>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] divide-y divide-[var(--border)]">
          {!statusQuery.data?.runs.length ? (
            <div className="px-4 py-6 text-center text-xs text-[var(--muted-foreground)]">
              {t('aboutNoRuns')}
            </div>
          ) : (
            statusQuery.data.runs.map((run) => (
              <div
                key={run.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Badge variant={run.status === 'ok' ? 'secondary' : 'destructive'}>{run.status}</Badge>
                  <span className="font-mono text-[var(--muted-foreground)]">{run.trigger}</span>
                  <span className="text-[var(--muted-foreground)]">
                    {formatRelativeTime(run.finishedAt ?? run.startedAt, t, lang)}
                  </span>
                </div>
                <div className="font-mono text-[11px] tabular-nums text-[var(--muted-foreground)]">
                  found {run.candidatesFound} · indexed {run.ingestedCount} · skipped {run.skippedCount}
                  {run.errorCount > 0 ? ` · err ${run.errorCount}` : ''}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </main>
  );
}
