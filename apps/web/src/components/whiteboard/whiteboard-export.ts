import type { BoardCluster, BoardNote, GraphEdge, Investigation, InvestigationGraph } from '@/lib/api';

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildMarkdownReport(
  investigation: Pick<Investigation, 'id' | 'title' | 'description' | 'status' | 'createdAt' | 'updatedAt'>,
  graph: Pick<InvestigationGraph, 'nodes' | 'edges'>,
  notes: BoardNote[],
  clusters: BoardCluster[],
  manualEdges: GraphEdge[],
  cardConfidence: Record<string, number>,
): string {
  const allEdges = [...graph.edges, ...manualEdges];
  const lines: string[] = [
    `# 0xDash OSINT Отчёт: ${investigation.title}`,
    '',
    `- **ID кейса:** \`${investigation.id}\``,
    `- **Статус:** ${investigation.status}`,
    `- **Дата формирования:** ${new Date().toISOString()}`,
    `- **Индикаторов (IOC):** ${graph.nodes.length}`,
    `- **Связей:** ${allEdges.length}`,
    ...(investigation.description ? ['', `> ${investigation.description}`] : []),
    '',
    '## 1. Индикаторы (IOC)',
    '',
    '| Тип | Значение | Риск | Уверенность |',
    '| --- | --- | --- | --- |',
  ];

  for (const n of graph.nodes) {
    const conf = cardConfidence[n.id] !== undefined ? `${cardConfidence[n.id]}%` : '—';
    lines.push(`| \`${n.kind}\` | \`${n.label.replace(/\|/g, '\\|')}\` | ${n.riskScore ?? 0} | ${conf} |`);
  }

  const findings = graph.nodes.flatMap((n) => (n.findings ?? []).map((f) => ({ node: n.label, ...f })));
  if (findings.length > 0) {
    lines.push('', '## 2. Выявленные сигналы и риски', '');
    for (const f of findings) {
      lines.push(`- **[${f.severity}]** \`${f.node}\` (${f.source}): ${f.title} — ${f.description}`);
    }
  }

  if (allEdges.length > 0) {
    const labelById = new Map(graph.nodes.map((n) => [n.id, n.label]));
    lines.push('', '## 3. Граф связей', '');
    for (const e of allEdges) {
      const src = labelById.get(e.source) ?? e.source;
      const dst = labelById.get(e.target) ?? e.target;
      lines.push(`- \`${src}\` — *${e.relation || 'linked'}* → \`${dst}\``);
    }
  }

  if (clusters.length > 0) {
    lines.push('', '## 4. Кластеры', '');
    for (const cl of clusters) {
      lines.push(`- **${cl.name}** (${cl.cardIds.length} объектов)`);
    }
  }

  if (notes.length > 0) {
    lines.push('', '## 5. Заметки аналитика', '');
    for (const note of notes) {
      lines.push(`### ${note.title || 'Заметка'}`, '', note.body || '', '');
    }
  }

  return lines.join('\n');
}

function deterministicUuid(seed: string): string {
  // Deterministic pseudo-UUIDv4-formatted ID for STIX 2.1 compliance
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  const raw = `${hex(h1)}${hex(h2)}${hex(h1 ^ h2)}${hex(h1 + h2)}`;
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-a${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
}

export function buildStix21Bundle(
  investigation: Pick<Investigation, 'id' | 'title' | 'description'>,
  graph: Pick<InvestigationGraph, 'nodes' | 'edges'>,
  manualEdges: GraphEdge[],
) {
  const now = new Date().toISOString();
  const objects: Array<Record<string, unknown>> = [];
  const stixIdByNode = new Map<string, string>();

  for (const node of graph.nodes) {
    let type = 'indicator';
    const extra: Record<string, unknown> = {};
    if (node.kind === 'IP') {
      type = node.label.includes(':') ? 'ipv6-addr' : 'ipv4-addr';
      extra.value = node.label;
    } else if (node.kind === 'DOMAIN') {
      type = 'domain-name';
      extra.value = node.label;
    } else if (node.kind === 'EMAIL') {
      type = 'email-addr';
      extra.value = node.label;
    } else if (node.kind === 'URL') {
      type = 'url';
      extra.value = node.label;
    } else if (node.kind === 'HASH') {
      type = 'file';
      const alg = node.label.length === 32 ? 'MD5' : node.label.length === 40 ? 'SHA-1' : 'SHA-256';
      extra.hashes = { [alg]: node.label };
    } else {
      type = 'indicator';
      extra.name = `${node.kind}: ${node.label}`;
      extra.pattern_type = 'stix';
      extra.pattern = `[x-osint-entity:value = '${node.label.replace(/'/g, "\\'")}']`;
      extra.valid_from = now;
    }

    const stixId = `${type}--${deterministicUuid(`${investigation.id}:${node.id}`)}`;
    stixIdByNode.set(node.id, stixId);
    objects.push({
      type,
      spec_version: '2.1',
      id: stixId,
      created: now,
      modified: now,
      ...extra,
    });
  }

  for (const edge of [...graph.edges, ...manualEdges]) {
    const src = stixIdByNode.get(edge.source);
    const dst = stixIdByNode.get(edge.target);
    if (!src || !dst || src === dst) continue;
    objects.push({
      type: 'relationship',
      spec_version: '2.1',
      id: `relationship--${deterministicUuid(`${edge.source}:${edge.target}:${edge.relation}`)}`,
      created: now,
      modified: now,
      relationship_type: (edge.relation || 'related-to').toLowerCase().replace(/[^a-z0-9-]/g, '-'),
      source_ref: src,
      target_ref: dst,
    });
  }

  return {
    type: 'bundle',
    id: `bundle--${deterministicUuid(`bundle:${investigation.id}`)}`,
    spec_version: '2.1',
    objects,
  };
}

export function buildPrintableHtmlReport(
  investigation: Pick<Investigation, 'id' | 'title' | 'description' | 'status' | 'createdAt' | 'updatedAt'>,
  graph: Pick<InvestigationGraph, 'nodes' | 'edges'>,
  notes: BoardNote[],
  clusters: BoardCluster[],
  manualEdges: GraphEdge[],
  cardConfidence: Record<string, number>,
): string {
  const allEdges = [...graph.edges, ...manualEdges];
  const rows = graph.nodes
    .map(
      (n) =>
        `<tr><td><code>${escapeHtml(n.kind)}</code></td><td><code>${escapeHtml(n.label)}</code></td><td>${n.riskScore ?? 0}</td><td>${cardConfidence[n.id] !== undefined ? `${cardConfidence[n.id]}%` : '—'}</td></tr>`,
    )
    .join('');

  const noteBlocks = notes
    .map(
      (n) =>
        `<div class="note"><h4>${escapeHtml(n.title || 'Заметка')}</h4><pre>${escapeHtml(n.body || '')}</pre></div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<title>0xDash OSINT Отчёт — ${escapeHtml(investigation.title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #141416; color: #e4e4e7; margin: 0; padding: 32px; line-height: 1.5; }
  h1 { margin: 0 0 8px; font-size: 24px; color: #fff; }
  h2 { margin: 28px 0 12px; font-size: 14px; text-transform: uppercase; letter-spacing: .08em; color: #98aee2; border-bottom: 1px solid #27272c; padding-bottom: 6px; }
  .meta { color: #a1a1aa; font-size: 13px; margin-bottom: 20px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #27272c; }
  th { color: #a1a1aa; font-weight: 600; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #f4f4f5; }
  .note { background: #1c1c20; border: 1px solid #27272c; border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; }
  .note h4 { margin: 0 0 6px; font-size: 13px; color: #fff; }
  .note pre { margin: 0; white-space: pre-wrap; font-family: inherit; font-size: 12.5px; color: #d4d4d8; }
  @media print { .no-print { display: none; } body { background: #fff; color: #111; padding: 16px; } h1, .note h4, code { color: #111; } h2 { color: #1d4ed8; border-color: #ddd; } th, td { border-color: #e5e7eb; } .note { background: #f9fafb; border-color: #e5e7eb; } }
</style>
</head>
<body>
  <div class="no-print" style="margin-bottom:16px"><button onclick="window.print()" style="background:#6c8cd5;color:#fff;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;font-weight:600">Печать / Сохранить в PDF</button></div>
  <h1>${escapeHtml(investigation.title)}</h1>
  <div class="meta">ID: ${escapeHtml(investigation.id)} · Статус: ${escapeHtml(investigation.status)} · Индикаторов: ${graph.nodes.length} · Связей: ${allEdges.length} · Кластеров: ${clusters.length}</div>
  ${investigation.description ? `<p>${escapeHtml(investigation.description)}</p>` : ''}
  <h2>Индикаторы (IOC)</h2>
  <table><thead><tr><th>Тип</th><th>Значение</th><th>Риск</th><th>Уверенность</th></tr></thead><tbody>${rows}</tbody></table>
  ${noteBlocks ? `<h2>Заметки</h2>${noteBlocks}` : ''}
</body>
</html>`;
}
