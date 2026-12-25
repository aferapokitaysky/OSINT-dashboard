'use client';

import { useQuery } from '@tanstack/react-query';
import { Clock3, Fingerprint } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, EmptyState, QueryError, Skeleton } from '@/components/ui/primitives';

export default function LogsPage() {
  const activity = useQuery({ queryKey: ['activity'], queryFn: () => api.activity() });

  return (
    <div className="mx-auto max-w-6xl animate-fade-up space-y-6 pb-12">
      <header className="border-b border-white/[0.08] pb-6">
        <p className="eyebrow">Журнал действий</p>
        <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-white">Журнал аудита</h1>
        <p className="mt-1.5 max-w-2xl text-xs leading-5 text-zinc-400">
          Хронология всех действий в системе: создание досок, добавление сущностей, запуск проверок и загрузка улик.
        </p>
      </header>

      <section className="glass-panel p-5">
        <div className="flex items-center gap-2.5 border-b border-white/[0.07] pb-4">
          <Fingerprint className="h-4 w-4 text-zinc-400" />
          <h2 className="text-sm font-semibold text-white">История событий</h2>
        </div>

        {activity.isLoading && (
          <div className="mt-4 space-y-2.5">
            {[1, 2, 3, 4].map((x) => (
              <Skeleton key={x} className="h-14" />
            ))}
          </div>
        )}
        {activity.isError && (
          <div className="mt-4">
            <QueryError error={activity.error} />
          </div>
        )}
        {!activity.isLoading && !activity.isError && !activity.data?.items.length && (
          <div className="mt-4">
            <EmptyState
              title="Событий пока нет"
              description="Записи появятся автоматически при работе с досками, обогащением и файлами."
            />
          </div>
        )}

        {activity.data?.items.length ? (
          <div className="mt-2 divide-y divide-white/[0.06]">
            {activity.data.items.map((record) => (
              <article key={record.id} className="flex items-center gap-4 py-3.5">
                <Clock3 className="h-4 w-4 shrink-0 text-zinc-500" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge value={record.action} />
                    <span className="text-xs text-zinc-300">{record.actor?.displayName || 'Система'}</span>
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-zinc-500">
                    {record.targetType ? `${record.targetType}` : ''}
                    {record.targetId ? ` · ${record.targetId}` : ''}
                  </p>
                </div>
                <time className="shrink-0 font-mono text-[11px] text-zinc-500">
                  {new Date(record.createdAt).toLocaleString('ru')}
                </time>
              </article>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
