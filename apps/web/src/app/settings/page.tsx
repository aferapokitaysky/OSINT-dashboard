'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, Eye, EyeOff, KeyRound, Search, ShieldCheck, Trash2, Wifi } from 'lucide-react';
import { api, type Provider } from '@/lib/api';
import { Badge, QueryError, Skeleton } from '@/components/ui/primitives';

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const providers = useQuery({ queryKey: ['providers'], queryFn: api.providers });

  const [filterTab, setFilterTab] = useState<'all' | 'keys' | 'free'>('all');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [showKey, setShowKey] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const saveKeyMut = useMutation({
    mutationFn: ({ name, apiKey }: { name: string; apiKey: string }) => api.setProviderKey(name, apiKey),
    onSuccess: (res, vars) => {
      setDrafts((p) => ({ ...p, [vars.name]: '' }));
      setFeedback({ type: 'ok', text: `Ключ для «${res.name}» сохранён и сразу активирован` });
      queryClient.invalidateQueries({ queryKey: ['providers'] });
    },
    onError: (err) => {
      setFeedback({ type: 'err', text: `Ошибка сохранения ключа: ${(err as Error).message}` });
    },
  });

  const deleteKeyMut = useMutation({
    mutationFn: (name: string) => api.deleteProviderKey(name),
    onSuccess: (res) => {
      setFeedback({ type: 'ok', text: `Ключ для «${res.name}» удалён` });
      queryClient.invalidateQueries({ queryKey: ['providers'] });
    },
    onError: (err) => {
      setFeedback({ type: 'err', text: `Ошибка удаления ключа: ${(err as Error).message}` });
    },
  });

  const list = providers.data ?? [];
  const acceptsKey = (p: Provider) => Boolean(p.supportsApiKey || p.requiresApiKey || p.name === 'shodan');
  const keyProvidersCount = list.filter(acceptsKey).length;
  const freeActiveCount = list.filter((p) => !p.requiresApiKey && p.enabled).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list
      .filter((p) => {
        if (filterTab === 'keys') return acceptsKey(p);
        if (filterTab === 'free') return !p.requiresApiKey;
        return true;
      })
      .filter((p) => {
        if (!q) return true;
        return (
          p.displayName.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          (p.description ?? '').toLowerCase().includes(q) ||
          p.supports.some((s) => s.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => Number(acceptsKey(b)) - Number(acceptsKey(a)));
  }, [list, filterTab, search]);

  return (
    <div className="mx-auto max-w-6xl animate-fade-up space-y-6 pb-12">
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow">Источники данных</p>
          <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-white">Провайдеры и API-ключи</h1>
          <p className="mt-1.5 max-w-2xl text-xs leading-5 text-zinc-400">
            30+ бесплатных OSINT-источников работают сразу из коробки. Для расширенных провайдеров (Shodan, VirusTotal, AbuseIPDB, HIBP) вы можете вставить API-ключ прямо здесь — он применится мгновенно без перезапуска сервера.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 font-mono text-emerald-300">
            {list.filter((p) => p.enabled).length} / {list.length} активны
          </span>
        </div>
      </header>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-zinc-400 hover:text-white">
            ✕
          </button>
        </div>
      )}

      <section className="grid gap-5 lg:grid-cols-[1.4fr_.6fr]">
        <div className="glass-panel p-5">
          <div className="flex flex-col gap-3 border-b border-white/[0.07] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Wifi className="h-4 w-4 text-[#98aee2]" />
              <h2 className="text-sm font-semibold text-white">Каталог провайдеров</h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', `Все (${list.length})`],
                  ['keys', `С API-ключом (${keyProvidersCount})`],
                  ['free', `Бесплатные (${freeActiveCount})`],
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilterTab(tab)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    filterTab === tab ? 'bg-[#6c8cd5] text-white' : 'bg-[#1c1c20] text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск провайдера по названию или типу (IP, DOMAIN, EMAIL…)"
              className="w-full rounded-lg border border-white/[0.07] bg-[#141416] py-2 pl-9 pr-3 text-xs text-zinc-200 outline-none placeholder:text-zinc-500 focus:border-[#6c8cd5]"
            />
          </div>

          {providers.isLoading && (
            <div className="mt-4 space-y-3">
              {[1, 2, 3, 4].map((x) => (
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
            <div className="mt-3 divide-y divide-white/[0.06]">
              {filtered.map((provider: Provider) => {
                const draft = drafts[provider.name] ?? '';
                const visible = Boolean(showKey[provider.name]);
                return (
                  <article className="py-4 space-y-3" key={provider.name}>
                    <div className="flex flex-col gap-2.5 md:flex-row md:items-start md:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium text-white">{provider.displayName}</p>
                          <span className="font-mono text-[10px] text-zinc-500">{provider.name}</span>
                          {provider.homepage && (
                            <a
                              href={provider.homepage}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Получить API-ключ / сайт провайдера"
                              className="inline-flex items-center gap-1 text-[10.5px] text-[#98aee2] hover:underline"
                            >
                              <span>Сайт</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        {provider.description && (
                          <p className="mt-1 text-xs text-zinc-400">{provider.description}</p>
                        )}
                        <p className="mt-1 font-mono text-[10.5px] text-zinc-500">
                          {provider.freeTier || 'Публичный источник'} · {provider.supports.join(', ')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge value={provider.enabled ? 'READY' : 'DISABLED'} />
                      </div>
                    </div>

                    {acceptsKey(provider) && (
                      <div className="rounded-xl border border-white/[0.07] bg-[#141416] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400 mb-2">
                          <span className="flex items-center gap-1.5">
                            <KeyRound className="h-3.5 w-3.5 text-[#98aee2]" />
                            {provider.maskedKey ? (
                              <span>
                                Подключён ключ: <code className="font-mono text-zinc-200">{provider.maskedKey}</code>{' '}
                                ({provider.keySource === 'ui' ? 'из настроек' : 'из .env'})
                              </span>
                            ) : (
                              <span>API-ключ не задан — вставьте ключ для активации</span>
                            )}
                          </span>
                          {provider.keySource === 'ui' && (
                            <button
                              type="button"
                              disabled={deleteKeyMut.isPending}
                              onClick={() => deleteKeyMut.mutate(provider.name)}
                              className="inline-flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300"
                            >
                              <Trash2 className="h-3 w-3" /> Удалить ключ
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="flex flex-1 items-center rounded-lg border border-white/[0.08] bg-[#1c1c20] px-2.5 focus-within:border-[#6c8cd5]">
                            <input
                              type={visible ? 'text' : 'password'}
                              value={draft}
                              onChange={(e) => setDrafts((p) => ({ ...p, [provider.name]: e.target.value }))}
                              placeholder={provider.maskedKey ? 'Заменить API-ключ…' : 'Вставьте API-ключ…'}
                              className="w-full bg-transparent py-1.5 font-mono text-xs text-zinc-100 outline-none placeholder:text-zinc-500"
                            />
                            <button
                              type="button"
                              onClick={() => setShowKey((p) => ({ ...p, [provider.name]: !visible }))}
                              className="ml-1.5 text-zinc-500 hover:text-zinc-200"
                              title={visible ? 'Скрыть' : 'Показать'}
                            >
                              {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={!draft.trim() || saveKeyMut.isPending}
                            onClick={() => saveKeyMut.mutate({ name: provider.name, apiKey: draft.trim() })}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6c8cd5] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#7d9be0] disabled:opacity-40"
                          >
                            <Check className="h-3.5 w-3.5" /> Сохранить
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <section className="wb-card rounded-2xl p-5">
            <KeyRound className="h-4 w-4 text-[#98aee2]" />
            <h2 className="mt-3 text-sm font-semibold text-white">Безопасное хранение ключей</h2>
            <p className="mt-1.5 text-xs leading-5 text-zinc-400">
              Введённые API-ключи сохраняются на сервере (`0600`) и никогда не передаются обратно в браузер — интерфейс видит только замаскированный префикс.
            </p>
          </section>
          <section className="wb-card rounded-2xl p-5">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h2 className="mt-3 text-sm font-semibold text-white">Карты без API-ключей</h2>
            <p className="mt-1.5 text-xs leading-5 text-zinc-400">
              2D/3D гео-карты и общая карта расследования используют бесплатные тайлы OpenStreetMap в тёмном оформлении — без ограничений и платных ключей.
            </p>
          </section>
        </aside>
      </section>
    </div>
  );
}
