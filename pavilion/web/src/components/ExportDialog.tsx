import React, { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { toast } from 'sonner';
import { formatClientExport, type SutraDetail } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, cn, Dialog } from './ui/primitives';

export function ExportDialog({
  open,
  onClose,
  sutra,
}: {
  open: boolean;
  onClose: () => void;
  sutra: SutraDetail;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'text' | 'json'>('text');
  const [copied, setCopied] = useState(false);

  const content = useMemo(() => {
    if (tab === 'text') return formatClientExport(sutra.entries);
    return JSON.stringify(
      sutra.entries.map((e) => ({
        order: e.order,
        id: e.id,
        slices: e.sliceCount,
        text: e.text,
      })),
      null,
      2,
    );
  }, [sutra.entries, tab]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      toast.success(t('readerCopied'));
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    const ext = tab === 'text' ? 'txt' : 'json';
    const blob = new Blob([content], { type: tab === 'text' ? 'text/plain;charset=utf-8' : 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sutra.owner}-${sutra.repo}-sutra-export.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('exportTitle')}
      description={t('exportDesc')}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-md border border-[var(--border)] p-0.5">
            {(['text', 'json'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setTab(mode)}
                className={cn(
                  'rounded px-3 py-1 text-xs font-medium transition-colors cursor-pointer',
                  tab === mode
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                )}
              >
                {mode === 'text' ? t('exportTabText') : t('exportTabJson')}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleDownload}>
              <Download className="h-3.5 w-3.5" />
              <span>{t('exportDownload')}</span>
            </Button>
            <Button variant="default" size="sm" onClick={handleCopy}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{t('exportCopy')}</span>
            </Button>
          </div>
        </div>

        <pre className="max-h-[420px] overflow-auto rounded-md border border-[var(--border)] bg-[var(--code-bg)] p-3.5 text-xs leading-relaxed text-[var(--foreground)] whitespace-pre-wrap break-words">
          {content}
        </pre>
      </div>
    </Dialog>
  );
}
