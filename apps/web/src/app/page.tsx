'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock3, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { getAllFolders } from '@/lib/folders';
import { BoardCard } from '@/components/dashboard/board-card';
import { EmptyState, QueryError, Skeleton } from '@/components/ui/primitives';

type CounterTab = 'entities' | 'findings' | 'evidence' | 'alerts';

export default function Home() {
  const router = useRouter();
  const client = useQueryClient();
  const { session } = useAuth();
  const [counterTab, setCounterTab] = useState<CounterTab>('entities');

  const investigations = useQuery({ queryKey: ['investigations'], queryFn: () => api.investigations() });
  const entities = useQuery({ queryKey: ['entities'], queryFn: () => api.entities() });
  const activity = useQuery({ queryKey: ['activity'], queryFn: () => api.activity() });

  const createQuickBoard = useMutation({
    mutationFn: () => {
      const n = (investigations.data?.items.length ?? 0) + 1;
      return api.createInvestigation({ title: `Интерактивная доска №${n}` });
    },
    onSuccess: (created) => {
      client.invalidateQueries({ queryKey: ['investigations'] });
      router.push(`/investigations/${created.id}`);
    },
  });

  const items = investigations.data?.items ?? [];
  const folders = useMemo(() => getAllFolders(items), [items]);
  const totals = useMemo(
    () =>
      items.reduce(
        (acc, item) => ({
          entities: acc.entities + item.counts.entities,
          findings: acc.findings + item.counts.findings,
          evidence: acc.evidence + item.counts.evidence,
          alerts: acc.alerts + item.counts.alerts,
        }),
        { entities: 0, findings: 0, evidence: 0, alerts: 0 },
      ),
    [items],
  );

  // Donut breakdown: IP/Domains/URLs vs other entities
  const donut = useMemo(() => {
    const list = entities.data?.items ?? [];
    const netCount = list.filter((e) => ['IP', 'DOMAIN', 'URL', 'ASN'].includes(e.kind)).length;
    const otherCount = list.length - netCount;
    const total = Math.max(1, list.length);
    const circ = 2 * Math.PI * 26;
    const netDash = (netCount / total) * circ;
    return { netCount, otherCount, total: list.length, circ, netDash };
  }, [entities.data]);

  const counterValue = totals[counterTab];
  const counterLabelMap: Record<CounterTab, string> = {
    entities: 'карточек',
    findings: 'находок',
    evidence: 'файлов',
    alerts: 'алертов',
  };

  return (
    <div className="mx-auto max-w-[1400px] animate-fade-up space-y-6 pb-12">
      {/* Greeting Header (matches Screenshot 1) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          Привет, {session?.name || session?.email?.split('@')[0] || 'Admin'}
        </h1>
        <button
          type="button"
          disabled={createQuickBoard.isPending}
          onClick={() => createQuickBoard.mutate()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#6c8cd5] px-4 py-2 text-xs font-semibold text-white shadow-md shadow-[#6c8cd5]/20 transition hover:bg-[#7d9ce0] disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" /> Создать доску
        </button>
      </div>

      {/* 0xDash Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-[#141416] shadow-[0_16px_40px_-20px_rgba(0,0,0,0.85)]">
        <img
          src="/banner-0xdash.jpg"
          alt="0xDash — OSINT Workspace"
          className="h-32 w-full object-cover object-center sm:h-40 md:h-44 select-none"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141416]/50 via-transparent to-transparent" />
      </div>

      {/* 3 Top Widgets Row (matches Screenshot 1) */}
      <section className="grid gap-4 lg:grid-cols-[1.55fr_0.9fr_0.95fr]">
        {/* Widget 1: Активность по кейсам */}
        <div className="glass-panel flex min-h-[168px] flex-col p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-500">Активность по кейсам</span>
            <Link href="/logs" className="text-[11px] text-[#98aee2] hover:text-white">
              Открыть журнал
            </Link>
          </div>
          <div className="mt-3 flex-1">
            {activity.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-6" />
                <Skeleton className="h-6" />
              </div>
            ) : !activity.data?.items.length ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <p className="text-xs text-zinc-500">Пока нет событий активности.</p>
                <Link href="/investigations" className="mt-1 text-xs text-[#6c8cd5] hover:underline">
                  Открыть доски
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {activity.data.items.slice(0, 4).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <Clock3 className="h-3 w-3 shrink-0 text-zinc-500" />
                      <span className="truncate text-zinc-300">{ev.action.replaceAll('.', ' · ')}</span>
                      <span className="truncate text-[11px] text-zinc-500">{ev.actor?.displayName || 'System'}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                      {new Date(ev.createdAt).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Widget 2: Счётчик with pill tabs */}
        <div className="glass-panel flex min-h-[168px] flex-col justify-between p-4">
          <span className="text-[11px] font-medium text-zinc-500">Счётчик</span>
          <div className="my-2">
            <p className="font-mono text-3xl font-semibold text-white">
              {investigations.isLoading ? '—' : counterValue}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {counterLabelMap[counterTab]} · {items.length} досок
            </p>
          </div>
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#141416] p-1">
            {(
              [
                ['entities', 'Карточки'],
                ['findings', 'Находки'],
                ['evidence', 'Файлы'],
                ['alerts', 'Алерты'],
              ] as Array<[CounterTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCounterTab(key)}
                className={`rounded-md py-1 text-[10.5px] transition ${
                  counterTab === key ? 'bg-[#27272c] text-white font-medium' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Widget 3: Что на досках (Donut Chart) */}
        <div className="glass-panel flex min-h-[168px] flex-col justify-between p-4">
          <span className="text-[11px] font-medium text-zinc-500">Что на досках</span>
          <div className="flex items-center gap-5 py-1">
            <svg width="72" height="72" viewBox="0 0 72 72" className="shrink-0 -rotate-90">
              <circle cx="36" cy="36" r="26" fill="none" stroke="#3f3f46" strokeWidth="8" />
              {donut.total > 0 && (
                <circle
                  cx="36"
                  cy="36"
                  r="26"
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="8"
                  strokeDasharray={`${donut.netDash} ${donut.circ}`}
                  strokeLinecap="round"
                />
              )}
            </svg>
            <div className="flex-1 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-zinc-400">
                  <span className="h-2 w-2 rounded-full bg-amber-400" /> Сайты и IP
                </span>
                <span className="font-mono text-zinc-200">{donut.netCount}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-zinc-400">
                  <span className="h-2 w-2 rounded-full bg-zinc-500" /> Прочее / Текст
                </span>
                <span className="font-mono text-zinc-200">{donut.otherCount}</span>
              </div>
            </div>
          </div>
          <div className="text-[10.5px] text-zinc-500">Всего сущностей: {donut.total}</div>
        </div>
      </section>

      {/* Недавние доски */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-200">Недавние доски</h2>
          <Link href="/investigations" className="text-xs text-zinc-400 transition hover:text-white">
            Открыть все ›
          </Link>
        </div>

        {investigations.isLoading && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((x) => (
              <Skeleton key={x} className="h-44" />
            ))}
          </div>
        )}
        {investigations.isError && <QueryError error={investigations.error} />}
        {!investigations.isLoading && !investigations.isError && items.length === 0 && (
          <EmptyState
            title="Пока нет досок"
            description="Нажмите «Создать доску», чтобы начать первое OSINT-расследование."
          />
        )}

        {items.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {items.slice(0, 8).map((item) => (
              <BoardCard key={item.id} item={item} folders={folders} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
