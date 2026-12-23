import type { BoardCluster, BoardMapCard, Investigation, InvestigationGraph } from '@/lib/api';

export interface CaseBriefing {
  title: string;
  generatedAt: string;
  stats: {
    entities: number;
    edges: number;
    findings: number;
    geoPoints: number;
    clusters: number;
    crossCaseHits: number;
    byKind: Record<string, number>;
  };
  topHubs: Array<{ id: string; label: string; kind: string; degree: number }>;
  topFindings: Array<{ entityLabel: string; severity: string; title: string; description: string; source: string }>;
  locations: string[];
  nextSteps: string[];
  markdown: string;
}

export function buildCaseBriefing(params: {
  investigation: Pick<Investigation, 'id' | 'title' | 'status'>;
  graph: Pick<InvestigationGraph, 'nodes' | 'edges'>;
  maps: BoardMapCard[];
  clusters: BoardCluster[];
  correlations: Record<string, Array<{ id: string; title: string }>>;
  degrees: Record<string, number>;
}): CaseBriefing {
  const { investigation, graph, maps, clusters, correlations, degrees } = params;
  const byKind: Record<string, number> = {};
  const allFindings: CaseBriefing['topFindings'] = [];
  const nextSteps: string[] = [];

  for (const n of graph.nodes) {
    byKind[n.kind] = (byKind[n.kind] ?? 0) + 1;
    for (const f of n.findings ?? []) {
      allFindings.push({
        entityLabel: n.label,
        severity: f.severity,
        title: f.title,
        description: f.description,
        source: f.source,
      });
    }

    const ranProviders = new Set((n.results ?? []).map((r) => r.provider));
    if (ranProviders.size === 0 && nextSteps.length < 6) {
      nextSteps.push(`Запустить базовую проверку для необработанного индикатора ${n.kind} «${n.label}»`);
    } else if (n.kind === 'IP' && !ranProviders.has('ip-geo') && nextSteps.length < 6) {
      nextSteps.push(`Проверить геолокацию (GeoIP) и VPN/Tor для IP ${n.label}`);
    } else if (n.kind === 'DOMAIN' && !ranProviders.has('web-tech-trackers') && nextSteps.length < 6) {
      nextSteps.push(`Снять скриншот и трекеры (GA/YM/AdSense) с домена ${n.label}`);
    } else if (n.kind === 'USERNAME' && !ranProviders.has('github-email-leak') && nextSteps.length < 6) {
      nextSteps.push(`Проверить публичные коммиты GitHub для ника ${n.label}`);
    }
  }

  const sevRank: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1, INFO: 0 };
  allFindings.sort((a, b) => (sevRank[b.severity] ?? 0) - (sevRank[a.severity] ?? 0));

  const topHubs = graph.nodes
    .map((n) => ({ id: n.id, label: n.label, kind: n.kind, degree: degrees[n.id] ?? 0 }))
    .filter((h) => h.degree > 0)
    .sort((a, b) => b.degree - a.degree)
    .slice(0, 5);

  const crossCaseHits = Object.keys(correlations).filter((k) => (correlations[k]?.length ?? 0) > 0).length;
  if (crossCaseHits > 0) {
    nextSteps.unshift(`Изучить кросс-кейс пересечения: ${crossCaseHits} индикатор(ов) найдены в других досках`);
  }
  if (maps.length >= 2 && nextSteps.length < 6) {
    nextSteps.push(`Открыть Общую гео-карту (${maps.length} точек) и проверить расстояния/маршруты`);
  }

  const locations = Array.from(new Set(maps.map((m) => m.label).filter(Boolean))).slice(0, 8);
  const generatedAt = new Date().toISOString();

  const mdLines = [
    `# Сводка 0xDash: ${investigation.title}`,
    `Статус: ${investigation.status} · Сущностей: ${graph.nodes.length} · Связей: ${graph.edges.length} · Находок: ${allFindings.length}`,
    '',
    ...(topHubs.length ? ['## Ключевые узлы (хабы)', ...topHubs.map((h) => `- ${h.kind} \`${h.label}\` (связей: ${h.degree})`), ''] : []),
    ...(allFindings.length ? ['## Главные сигналы риска', ...allFindings.slice(0, 6).map((f) => `- [${f.severity}] \`${f.entityLabel}\`: ${f.description}`), ''] : []),
    ...(locations.length ? ['## География', ...locations.map((l) => `- ${l}`), ''] : []),
    ...(nextSteps.length ? ['## Что проверить дальше', ...nextSteps.map((s) => `- [ ] ${s}`)] : []),
  ];

  return {
    title: investigation.title,
    generatedAt,
    stats: {
      entities: graph.nodes.length,
      edges: graph.edges.length,
      findings: allFindings.length,
      geoPoints: maps.length,
      clusters: clusters.length,
      crossCaseHits,
      byKind,
    },
    topHubs,
    topFindings: allFindings.slice(0, 8),
    locations,
    nextSteps: nextSteps.slice(0, 6),
    markdown: mdLines.join('\n'),
  };
}
