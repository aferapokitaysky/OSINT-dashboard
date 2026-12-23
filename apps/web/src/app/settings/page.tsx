'use client';

import { useQuery } from '@tanstack/react-query';
import { KeyRound, ShieldCheck, Wifi } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, QueryError, Skeleton } from '@/components/ui/primitives';

export default function SettingsPage() {
  const providers = useQuery({ queryKey: ['providers'], queryFn: api.providers });

  return (
    <div className="mx-auto max-w-6xl animate-fade-up space-y-6 pb-12">
      <header className="border-b border-white/[0.08] pb-6">
        <p className="eyebrow">Источники данных</p>
        <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-white">Провайдеры и доступ</h1>
        <p className="mt-1.5 max-w-2xl text-xs leading-5 text-zinc-400">
          API-ключи хранятся только на сервере в `.env`. Здесь отображается доступность источников и поддерживаемые типы сущностей.
        </p>
      </header>

      <section className="grid gap-5 lg:grid-cols-[1.35fr_.65fr]">
        <div className="glass-panel p-5">
          <div className="flex items-center gap-2.5 border-b border-white/[0.07] pb-4">
            <Wifi className="h-4 w-4 text-zinc-400" />
            <h2 className="text-sm font-semibold text-white">Подключённые провайдеры</h2>
          </div>

          {providers.isLoading && (
            <div className="mt-4 space-y-3">
              {[1, 2, 3].map((x) => (
                <Skeleton key={x} className="h-16" />
              ))}
            </div>
          )}
          {providers.isError && (
            <div className="mt-4">
              <QueryError error={providers.error} />
            </div>
          )}
          {providers.data && (
            <div className="mt-2 divide-y divide-white/[0.06]">
              {providers.data.map((provider) => (
                <article className="flex flex-col gap-3 py-4 md:flex-row md:items-center" key={provider.name}>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-white">{provider.displayName}</p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {provider.freeTier || 'Публичный источник'} · {provider.supports.join(', ')}
                    </p>
                  </div>
                  <Badge value={provider.enabled ? provider.status || 'READY' : 'DISABLED'} />
                </article>
              ))}
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <section className="wb-card rounded-2xl p-5">
            <KeyRound className="h-4 w-4 text-zinc-400" />
            <h2 className="mt-3 text-sm font-semibold text-white">Ключи только на сервере</h2>
            <p className="mt-1.5 text-xs leading-5 text-zinc-400">
              Секреты провайдеров никогда не передаются в браузер и задаются через переменные окружения.
            </p>
          </section>
          <section className="wb-card rounded-2xl p-5">
            <ShieldCheck className="h-4 w-4 text-zinc-400" />
            <h2 className="mt-3 text-sm font-semibold text-white">Изоляция по доскам</h2>
            <p className="mt-1.5 text-xs leading-5 text-zinc-400">
              Результаты проверок, улики и таймлайн доступны только в рамках ваших расследований.
            </p>
          </section>
        </aside>
      </section>
    </div>
  );
}
