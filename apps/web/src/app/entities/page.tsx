'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Search } from 'lucide-react';
import { api, EntityKind } from '@/lib/api';
import { Badge, EmptyState, GlassSelect, QueryError, Skeleton } from '@/components/ui/primitives';

const kinds: EntityKind[] = ['IP', 'DOMAIN', 'URL', 'EMAIL', 'HASH', 'USERNAME', 'PHONE', 'CRYPTO_WALLET', 'ASN', 'PERSON', 'COMPANY', 'SOCIAL_PROFILE'];

export default function EntitiesPage() {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<string>('ALL');

  const entities = useQuery({ queryKey: ['entities'], queryFn: () => api.entities() });
  const items = useMemo(
    () =>
      (entities.data?.items ?? []).filter(
        (item) => (kind === 'ALL' || item.kind === kind) && item.value.toLowerCase().includes(query.toLowerCase()),
      ),
    [entities.data, kind, query],
  );

  const kindOptions = [
    { value: 'ALL', label: 'Все типы сущностей' },
    ...kinds.map((k) => ({ value: k, label: k })),
  ];

  return (
    <div className="mx-auto max-w-6xl animate-fade-up space-y-6 pb-12">
      <header className="border-b border-white/[0.08] pb-6">
        <p className="eyebrow">Реестр / индекс индикаторов</p>
        <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-white">Сущности</h1>
        <p className="mt-1.5 max-w-2xl text-xs leading-5 text-zinc-400">
          Все индикаторы и объекты, собранные на ваших досках. Нажмите на карточку, чтобы открыть полное досье.
        </p>
      </header>

      <div className="grid gap-3 md:grid-cols-[1fr_240px]">
        <label className="glass-panel flex items-center gap-3 px-3.5 py-2.5">
          <Search className="h-4 w-4 text-zinc-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-transparent text-sm text-white outline-none placeholder:text-zinc-500"
            placeholder="Фильтр по значению (IP, домен, email…)"
          />
        </label>
        <GlassSelect value={kind} onChange={setKind} options={kindOptions} />
      </div>

      {entities.isLoading && (
        <div className="grid gap-3 md:grid-cols-2">
          {[1, 2, 3, 4].map((x) => (
            <Skeleton key={x} className="h-28" />
          ))}
        </div>
      )}
      {entities.isError && <QueryError error={entities.error} />}
      {!entities.isLoading && !entities.isError && !items.length && (
        <EmptyState
          title={query || kind !== 'ALL' ? 'Ничего не найдено' : 'Реестр пока пуст'}
          description={
            query || kind !== 'ALL'
              ? 'Попробуйте сбросить фильтр или изменить запрос.'
              : 'Сущности появятся здесь после добавления на любую доску.'
          }
        />
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {items.map((item) => (
          <Link href={`/entities/${item.id}`} key={item.id} className="wb-card group rounded-2xl p-4">
            <div className="flex items-center justify-between gap-3">
              <Badge value={item.kind} />
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-zinc-400">
                  Риск <b className="text-zinc-100">{item.riskScore.toFixed(1)}</b>
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-zinc-500 transition group-hover:translate-x-0.5 group-hover:text-white" />
              </div>
            </div>
            <p className="mt-3 truncate font-mono text-sm font-medium text-white">{item.value}</p>
            <p className="mt-1.5 text-[11px] text-zinc-500">
              Обновлено: {item.lastEnrichedAt ? new Date(item.lastEnrichedAt).toLocaleString('ru') : 'ещё не проверялось'}
            </p>
          </Link>
        ))}
      </div>
    </div>
  );
}
