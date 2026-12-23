'use client';

import React, { useMemo, useState } from 'react';
import { ClipboardList, Copy, Check, Sparkles, X } from 'lucide-react';
import type { BoardCluster, BoardMapCard, GraphNode, Investigation } from '@/lib/api';
import { buildCaseBriefing } from './whiteboard-briefing';

interface Props {
  investigation: Investigation;
  nodes: GraphNode[];
  edgesCount: number;
  maps: BoardMapCard[];
  clusters: BoardCluster[];
  hubs: Array<{ id: string; label: string; degree: number }>;
  correlationsCount: number;
  onFocusCard: (cardId: string) => void;
  onClose: () => void;
}

export function CaseBriefingModal({
  investigation,
  nodes,
  edgesCount,
  maps,
  clusters,
  hubs,
  correlationsCount,
  onFocusCard,
  onClose,
}: Props) {
  const [copied, setCopied] = useState(false);

  const briefing = useMemo(() => {
    const degrees: Record<string, number> = {};
    for (const h of hubs) degrees[h.id] = h.degree;
    const correlations: Record<string, Array<{ id: string; title: string }>> = {};
    for (let i = 0; i < correlationsCount; i++) {
      correlations[`corr-${i}`] = [{ id: `c-${i}`, title: 'Related' }];
    }
    const base = buildCaseBriefing({
      investigation,
      graph: { nodes, edges: Array.from({ length: edgesCount }, (_, i) => ({ id: `e-${i}`, source: '', target: '', relation: '' })) },
      maps,
      clusters,
      correlations,
      degrees,
    });
    return base;
  }, [investigation, nodes, edgesCount, maps, clusters, hubs, correlationsCount]);

  function copyMd() {
    void navigator.clipboard?.writeText(briefing.markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div onClick={(e) => e.stopPropagation()} className="liquid-glass-pill max-h-[82vh] w-full max-w-xl overflow-y-auto wb-scroll rounded-2xl p-5 text-zinc-200">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-[#6c8cd5]" />
            <h3 className="text-sm font-semibold text-white">Сводка расследования: {briefing.title}</h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={copyMd}
              className="flex items-center gap-1 rounded-lg bg-[#6c8cd5]/25 px-2.5 py-1 text-[11px] font-medium text-[#bacaee] transition hover:bg-[#6c8cd5]/40 hover:text-white"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Скопировано' : 'Копировать MD'}</span>
            </button>
            <button onClick={onClose} className="rounded-lg p-1 text-zinc-400 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {[
            ['Сущности', briefing.stats.entities],
            ['Связи', briefing.stats.edges],
            ['Находки', briefing.stats.findings],
            ['Гео-точки', briefing.stats.geoPoints],
            ['Кластеры', briefing.stats.clusters],
            ['Кросс-кейс', briefing.stats.crossCaseHits],
          ].map(([label, val]) => (
            <div key={String(label)} className="rounded-xl border border-white/[0.07] bg-[#18181b] p-2.5 text-center">
              <div className="font-mono text-base font-semibold text-white">{val}</div>
              <div className="text-[10px] text-zinc-500">{label}</div>
            </div>
          ))}
        </div>

        {briefing.topHubs.length > 0 && (
          <div className="mt-4">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Ключевые узлы (хабы)
            </div>
            <div className="space-y-1">
              {briefing.topHubs.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => { onFocusCard(h.id); onClose(); }}
                  className="flex w-full items-center justify-between rounded-lg bg-white/[0.04] px-3 py-1.5 text-xs transition hover:bg-white/10"
                >
                  <span className="truncate font-mono text-zinc-100">{h.label}</span>
                  <span className="font-mono text-[10px] text-[#98aee2]">{h.kind} · {h.degree} связ.</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {briefing.topFindings.length > 0 && (
          <div className="mt-4">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Главные сигналы риска
            </div>
            <div className="space-y-1.5">
              {briefing.topFindings.slice(0, 6).map((f, idx) => (
                <div key={idx} className="rounded-lg border border-white/[0.06] bg-[#18181b] px-3 py-2 text-[11.5px]">
                  <span
                    className={`mr-1.5 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                      f.severity === 'HIGH' || f.severity === 'CRITICAL'
                        ? 'bg-rose-500/20 text-rose-300'
                        : f.severity === 'MEDIUM'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-white/10 text-zinc-300'
                    }`}
                  >
                    {f.severity}
                  </span>
                  <span className="font-mono text-zinc-200">{f.entityLabel}</span>
                  <p className="mt-1 text-[11px] text-zinc-400">{f.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {briefing.nextSteps.length > 0 && (
          <div className="mt-4">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Что проверить дальше
            </div>
            <ul className="space-y-1.5 text-xs text-zinc-300">
              {briefing.nextSteps.map((step, i) => (
                <li key={i} className="flex items-start gap-2 rounded-lg bg-[#6c8cd5]/10 px-3 py-2">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#98aee2]" />
                  <span>{step}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
