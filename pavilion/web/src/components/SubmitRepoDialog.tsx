import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError, ingestRepo } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, Dialog, Input } from './ui/primitives';

export function SubmitRepoDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [repo, setRepo] = useState('');
  const [path, setPath] = useState('');

  const mutation = useMutation({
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
      setRepo('');
      setPath('');
      onClose();
      navigate(`/s/${res.sutra.owner}/${res.sutra.repo}`);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repo.trim() || mutation.isPending) return;
    mutation.mutate({
      repo: repo.trim(),
      ...(path.trim() ? { path: path.trim() } : {}),
    });
  };

  const errMsg =
    mutation.error instanceof ApiError
      ? mutation.error.message
      : mutation.error instanceof Error
        ? mutation.error.message
        : null;

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!mutation.isPending) {
          mutation.reset();
          onClose();
        }
      }}
      title={t('submitDialogTitle')}
      description={t('submitDialogDesc')}
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-2">
          <Input
            autoFocus
            value={repo}
            onChange={(e) => {
              setRepo(e.target.value);
              if (mutation.error) mutation.reset();
            }}
            placeholder={t('submitPlaceholder')}
            disabled={mutation.isPending}
          />
          <Input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder={t('submitPathPlaceholder')}
            disabled={mutation.isPending}
            className="font-mono text-xs"
          />
        </div>

        {errMsg && (
          <div className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="leading-relaxed">{errMsg}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="outline" size="sm" onClick={onClose} disabled={mutation.isPending}>
            {t('cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={!repo.trim() || mutation.isPending}>
            {mutation.isPending ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{t('submittingBtn')}</span>
              </>
            ) : (
              <>
                <span>{t('submitBtn')}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
