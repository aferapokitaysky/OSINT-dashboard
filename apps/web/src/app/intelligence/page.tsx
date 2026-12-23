'use client';

import { FormEvent, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, CircleAlert, Radar, Sparkles } from 'lucide-react';
import { api, detectEntityKind, EntityKind } from '@/lib/api';
import { useEnrichmentUpdates } from '@/lib/realtime';
import { Badge, Button, EmptyState, GlassSelect, QueryError, Skeleton } from '@/components/ui/primitives';

const kinds: EntityKind[] = ['IP', 'DOMAIN', 'URL', 'EMAIL', 'HASH', 'USERNAME', 'PHONE', 'CRYPTO_WALLET', 'ASN', 'PERSON', 'COMPANY', 'SOCIAL_PROFILE'];

export default function IntelligencePage() {
  const [value, setValue] = useState('');
  const [manualKind, setManualKind] = useState<EntityKind | ''>('');
  const [investigationId, setInvestigationId] = useState('');
  const [job, setJob] = useState<{ id: string; entityId: string } | null>(null);

  const cases = useQuery({ queryKey: ['investigations'], queryFn: () => api.investigations() });
  const providers = useQuery({ queryKey: ['providers'], queryFn: api.providers });
  const kind = manualKind || detectEntityKind(value);
  const live = useEnrichmentUpdates(job?.entityId);

  const supportedProviders = useMemo(
    () => providers.data?.filter((provider) => kind && provider.supports.includes(kind)) ?? [],
    [providers.data, kind],
  );

  const run = useMutation({
    mutationFn: async () => {
      if (!investigationId || !kind) throw new Error('Выберите доску и тип сущности.');
      const entity = await api.addEntity(investigationId, { value: value.trim(), kind });
      const enrichment = await api.enrich(entity.entity.id);
      return { id: enrichment.jobId, entityId: entity.entity.id };
    },
    onSuccess: setJob,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    run.mutate();
  }

  const caseItems = cases.data?.items ?? [];
  const caseOptions = caseItems.map((c) => ({
    value: c.id,
    label: c.title,
    hint: `${c.counts.entities} сущн. · ${c.status}`,
  }));

  return (
    <div className="mx-auto max-w-6xl animate-fade-up space-y-6 pb-12">
      <section className="border-b border-white/[0.08] pb-6">
        <p className="eyebrow">OSINT-поиск / сбор данных</p>
        <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-white">Проверка индикатора</h1>
        <p className="mt-1.5 max-w-2xl text-xs leading-5 text-zinc-400">
          Введите IP, домен, email, URL, хэш или никнейм — индикатор автоматически добавится на выбранную доску и пройдёт проверку по доступным провайдерам.
        </p>
      </section>

      <form onSubmit={submit} className="grid gap-4 lg:grid-cols-[1.5fr_.85fr]">
        <section className="glass-panel p-5">
          <label className="field-label">Индикатор</label>
          <input
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setJob(null);
            }}
            className="mt-2.5 w-full border-b border-white/[0.12] bg-transparent pb-3 font-mono text-lg text-white outline-none placeholder:text-zinc-600 focus:border-[#6c8cd5]"
            placeholder="92.119.112.22, example.com, user@mail.com…"
            autoFocus
          />
          <div className="mt-4 flex flex-wrap gap-1.5">
            {kinds.map((item) => (
              <button
                type="button"
                key={item}
                onClick={() => setManualKind(manualKind === item ? '' : item)}
                className={`rounded-md border px-2.5 py-1 font-mono text-[10px] font-medium transition ${
                  kind === item
                    ? 'border-white/20 bg-[#27272c] text-white'
                    : 'border-white/[0.07] bg-[#141416] text-zinc-400 hover:border-white/15 hover:text-zinc-200'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
          {value && (
            <p className="mt-4 text-xs text-zinc-400">
              Определённый тип: <b className="font-mono text-zinc-100">{kind ?? 'Не распознан — выберите вручную'}</b>
            </p>
          )}
        </section>

        <section className="glass-panel flex flex-col justify-between p-5">
          <div>
            <label className="field-label">Доска расследования</label>
            <GlassSelect
              value={investigationId}
              onChange={setInvestigationId}
              options={caseOptions}
              placeholder="Выберите доску…"
              className="mt-2.5"
            />
            <p className="mt-2.5 text-[11px] leading-5 text-zinc-500">
              Результат автоматически появится карточкой на выбранной доске.
            </p>
          </div>
          <Button type="submit" className="mt-5 w-full" loading={run.isPending} disabled={!value.trim() || !kind || !investigationId}>
            Запустить проверку <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </section>
      </form>

      {cases.isError && <QueryError error={cases.error} />}
      {!cases.isLoading && caseItems.length === 0 && (
        <EmptyState
          title="Сначала создайте доску"
          description="Все проверки и карточки результатов сохраняются внутри доски расследования."
          action={
            <Link href="/investigations">
              <Button>Открыть доски</Button>
            </Link>
          }
        />
      )}

      {run.isError && <QueryError error={run.error} />}

      {job && (
        <section aria-live="polite" className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-400" />
              <div>
                <p className="text-sm font-medium text-white">Обогащение запущено</p>
                <p className="mt-0.5 text-xs text-emerald-200/75">
                  Задача #{job.id} · {live.connected ? 'live-канал подключён' : live.reconnectAttempt ? `переподключение (${live.reconnectAttempt}/5)…` : 'подключение к live-каналу…'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Link href={`/investigations/${investigationId}`}>
                <Button variant="secondary">Открыть доску</Button>
              </Link>
              <Link href={`/entities/${job.entityId}`}>
                <Button>Открыть досье</Button>
              </Link>
            </div>
          </div>
          {live.updates.length > 0 && (
            <div className="mt-4 divide-y divide-white/10 border-t border-white/10 pt-2">
              {live.updates.slice(-5).reverse().map((update, index) => (
                <div className="flex items-center justify-between gap-4 py-1.5 text-xs text-zinc-200" key={`${update.provider || 'job'}-${index}`}>
                  <span>{update.provider ? `${update.provider} — ${update.status || 'завершено'}` : update.status === 'completed' ? 'Проверка завершена' : 'Выполняется проверка'}</span>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {update.completed !== undefined && update.total !== undefined ? `${update.completed}/${update.total}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="grid gap-4 md:grid-cols-3">
        <article className="wb-card rounded-2xl p-5">
          <Radar className="h-4 w-4 text-zinc-400" />
          <h2 className="mt-4 text-sm font-semibold text-white">Прозрачность источников</h2>
          <p className="mt-1.5 text-xs leading-5 text-zinc-400">
            Каждый результат привязан к провайдеру, времени опроса и статусу ответа.
          </p>
        </article>
        <article className="wb-card rounded-2xl p-5">
          <CircleAlert className="h-4 w-4 text-zinc-400" />
          <h2 className="mt-4 text-sm font-semibold text-white">Контроль лимитов</h2>
          <p className="mt-1.5 text-xs leading-5 text-zinc-400">
            Ошибки и лимиты провайдеров отображаются явно без ложного «чисто».
          </p>
        </article>
        <article className="wb-card rounded-2xl p-5">
          <Sparkles className="h-4 w-4 text-zinc-400" />
          <h2 className="mt-4 text-sm font-semibold text-white">Совместимые провайдеры</h2>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {providers.isLoading ? (
              <Skeleton className="h-6 w-28" />
            ) : supportedProviders.length ? (
              supportedProviders.map((x) => <Badge key={x.name} value={x.displayName} />)
            ) : (
              <span className="text-xs text-zinc-500">Введите индикатор, чтобы увидеть провайдеры.</span>
            )}
          </div>
        </article>
      </section>
    </div>
  );
}
