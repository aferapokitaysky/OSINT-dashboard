import type { BoardMapCard, BoardNote, BoardStroke, GraphEdge, GraphNode, ProviderResult } from '@/lib/api';

export type HandleSide = 'top' | 'right' | 'bottom' | 'left';

export interface CardGeometry {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AnchorResult {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  axis: 'horizontal' | 'vertical';
}

export function handlePosition(geom: CardGeometry, side: HandleSide): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: geom.x + geom.w / 2, y: geom.y };
    case 'bottom':
      return { x: geom.x + geom.w / 2, y: geom.y + geom.h };
    case 'left':
      return { x: geom.x, y: geom.y + geom.h / 2 };
    case 'right':
      return { x: geom.x + geom.w, y: geom.y + geom.h / 2 };
  }
}

export function bestAnchors(a: CardGeometry, b: CardGeometry, pad = 3): AnchorResult {
  const acx = a.x + a.w / 2;
  const acy = a.y + a.h / 2;
  const bcx = b.x + b.w / 2;
  const bcy = b.y + b.h / 2;
  const dx = bcx - acx;
  const dy = bcy - acy;

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { x1: a.x + a.w + pad, y1: acy, x2: b.x - pad, y2: bcy, axis: 'horizontal' }
      : { x1: a.x - pad, y1: acy, x2: b.x + b.w + pad, y2: bcy, axis: 'horizontal' };
  }
  return dy >= 0
    ? { x1: acx, y1: a.y + a.h + pad, x2: bcx, y2: b.y - pad, axis: 'vertical' }
    : { x1: acx, y1: a.y - pad, x2: bcx, y2: b.y + b.h + pad, axis: 'vertical' };
}

export function bezierPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  axis: 'horizontal' | 'vertical',
): string {
  if (axis === 'horizontal') {
    const dx = Math.abs(x2 - x1);
    const offset = Math.max(48, Math.min(160, dx * 0.45));
    const dir = x2 >= x1 ? 1 : -1;
    return `M ${x1} ${y1} C ${x1 + dir * offset} ${y1}, ${x2 - dir * offset} ${y2}, ${x2} ${y2}`;
  }
  const dy = Math.abs(y2 - y1);
  const offset = Math.max(48, Math.min(160, dy * 0.45));
  const dir = y2 >= y1 ? 1 : -1;
  return `M ${x1} ${y1} C ${x1} ${y1 + dir * offset}, ${x2} ${y2 - dir * offset}, ${x2} ${y2}`;
}

export function draftBezierFromHandle(
  source: CardGeometry,
  side: HandleSide,
  targetX: number,
  targetY: number,
): string {
  const start = handlePosition(source, side);
  const axis: 'horizontal' | 'vertical' = side === 'left' || side === 'right' ? 'horizontal' : 'vertical';
  return bezierPath(start.x, start.y, targetX, targetY, axis);
}

export function rectsIntersect(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number,
): boolean {
  return ax1 <= bx2 && ax2 >= bx1 && ay1 <= by2 && ay2 >= by1;
}

export function hitTestCard(
  geometries: Record<string, CardGeometry>,
  worldX: number,
  worldY: number,
  excludeId?: string,
): string | null {
  for (const g of Object.values(geometries)) {
    if (g.id === excludeId) continue;
    if (worldX >= g.x && worldX <= g.x + g.w && worldY >= g.y && worldY <= g.y + g.h) {
      return g.id;
    }
  }
  return null;
}

export function strokeToSvgPath(points: Array<[number, number]>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0][0]} ${points[0][1]} L ${points[0][0] + 0.5} ${points[0][1] + 0.5}`;
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i][0] + points[i + 1][0]) / 2;
    const my = (points[i][1] + points[i + 1][1]) / 2;
    d += ` Q ${points[i][0]} ${points[i][1]}, ${mx} ${my}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last[0]} ${last[1]}`;
}

export function extractCoords(data: unknown): { lat: number; lon: number; label?: string } | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  const loc = obj.location as Record<string, unknown> | undefined;
  const lat = Number(obj.latitude ?? obj.lat ?? loc?.latitude);
  const lon = Number(obj.longitude ?? obj.lon ?? obj.lng ?? loc?.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) {
    const parts = [obj.city, obj.region, obj.country_name ?? obj.country].filter(
      (v): v is string => typeof v === 'string' && v.length > 0,
    );
    return { lat, lon, label: parts.join(', ') || `${lat.toFixed(4)}, ${lon.toFixed(4)}` };
  }
  return null;
}

export function flattenEntries(data: unknown, prefix = '', depth = 0): Array<[string, string]> {
  if (data === null || data === undefined) return [];
  if (depth > 2) return [[prefix || 'value', typeof data === 'object' ? JSON.stringify(data) : String(data)]];
  if (Array.isArray(data)) {
    if (data.length === 0) return [];
    if (data.every((item) => typeof item !== 'object' || item === null)) {
      return [[prefix || 'items', data.slice(0, 12).join(', ') + (data.length > 12 ? ` (+${data.length - 12})` : '')]];
    }
    return data.slice(0, 8).flatMap((item, idx) => flattenEntries(item, prefix ? `${prefix}[${idx}]` : `[${idx}]`, depth + 1));
  }
  if (typeof data === 'object') {
    const entries: Array<[string, string]> = [];
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      if (v === null || v === undefined || v === '') continue;
      const key = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'object') {
        entries.push(...flattenEntries(v, key, depth + 1));
      } else {
        entries.push([key, String(v)]);
      }
      if (entries.length >= 40) break;
    }
    return entries;
  }
  return [[prefix || 'value', String(data)]];
}

export function computeAutoLayout(params: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  resultCards: Array<{ id: string; entityId: string; result: ProviderResult }>;
  allMaps: BoardMapCard[];
  notes: BoardNote[];
  hiddenIds: string[];
}): Record<string, { x: number; y: number }> {
  const { nodes, edges, resultCards, allMaps, notes, hiddenIds } = params;
  const nextPos: Record<string, { x: number; y: number }> = {};
  const visibleNodes = nodes.filter((n) => !hiddenIds.includes(n.id));
  const relatedIds = new Set(edges.map((e) => e.target));
  const primaries = visibleNodes.filter((n) => (n.results?.length ?? 0) > 0 || !relatedIds.has(n.id));
  const secondaries = visibleNodes.filter((n) => !primaries.some((p) => p.id === n.id));

  let curY = 100;
  for (const node of primaries) {
    const nodeResults = resultCards.filter((r) => r.entityId === node.id);
    const blockHeight = Math.max(140, nodeResults.length * 315);
    nextPos[node.id] = { x: 100, y: curY + Math.max(0, blockHeight / 2 - 36) };
    nodeResults.forEach((r, idx) => {
      nextPos[r.id] = { x: 430, y: curY + idx * 315 };
      const linkedMap = allMaps.find((m) => m.sourceNodeId === r.id);
      if (linkedMap) nextPos[linkedMap.id] = { x: 810, y: curY + idx * 315 };
    });
    curY += blockHeight + 80;
  }

  secondaries.forEach((node, idx) => {
    const parentEdge = edges.find((e) => e.target === node.id);
    const parentPos = parentEdge ? nextPos[parentEdge.source] : undefined;
    nextPos[node.id] = parentPos
      ? { x: parentPos.x + 730, y: 100 + idx * 115 }
      : { x: 830, y: 100 + idx * 115 };
  });

  notes.forEach((n, idx) => {
    nextPos[n.id] = { x: 100 + idx * 290, y: curY + 20 };
  });

  return nextPos;
}

export function edgeExists(edges: GraphEdge[], source: string, target: string): boolean {
  return edges.some((e) => e.source === source && e.target === target);
}

export function addUniqueEdge(edges: GraphEdge[], source: string, target: string, relation = 'linked'): GraphEdge[] {
  if (!source || !target || source === target || edgeExists(edges, source, target)) return edges;
  return [...edges, { id: `m-${source}-${target}-${Date.now()}`, source, target, relation }];
}

export interface OsintQueryLink {
  label: string;
  query: string;
  url: string;
}

export function buildOsintQueries(kind: string, rawValue: string): OsintQueryLink[] {
  const v = rawValue.trim();
  const enc = encodeURIComponent(v);
  const quoted = encodeURIComponent(`"${v}"`);

  switch (kind) {
    case 'DOMAIN':
      return [
        { label: 'Google: индексированные страницы', query: `site:${v}`, url: `https://www.google.com/search?q=${encodeURIComponent(`site:${v}`)}` },
        { label: 'Google: публичные документы (PDF/DOCX)', query: `site:${v} (filetype:pdf OR filetype:docx OR filetype:xlsx)`, url: `https://www.google.com/search?q=${encodeURIComponent(`site:${v} (filetype:pdf OR filetype:docx OR filetype:xlsx)`)}` },
        { label: 'Google: субдомены', query: `site:*.${v} -www.${v}`, url: `https://www.google.com/search?q=${encodeURIComponent(`site:*.${v} -www.${v}`)}` },
        { label: 'crt.sh (SSL-сертификаты)', query: `%.${v}`, url: `https://crt.sh/?q=%25.${enc}` },
        { label: 'Wayback Machine (архив)', query: `web/*/${v}`, url: `https://web.archive.org/web/*/${enc}` },
        { label: 'Shodan (хосты домена)', query: `hostname:${v}`, url: `https://www.shodan.io/search?query=${encodeURIComponent(`hostname:${v}`)}` },
        { label: 'VirusTotal', query: v, url: `https://www.virustotal.com/gui/domain/${enc}` },
        { label: 'GitHub упоминания', query: `"${v}"`, url: `https://github.com/search?q=${quoted}&type=code` },
      ];
    case 'IP':
      return [
        { label: 'Shodan Host', query: v, url: `https://www.shodan.io/host/${enc}` },
        { label: 'Censys Host', query: v, url: `https://search.censys.io/hosts/${enc}` },
        { label: 'VirusTotal IP', query: v, url: `https://www.virustotal.com/gui/ip-address/${enc}` },
        { label: 'AbuseIPDB', query: v, url: `https://www.abuseipdb.com/check/${enc}` },
        { label: 'BGP.he.net (ASN/маршруты)', query: v, url: `https://bgp.he.net/ip/${enc}` },
        { label: 'Google упоминания', query: `"${v}"`, url: `https://www.google.com/search?q=${quoted}` },
      ];
    case 'EMAIL':
      return [
        { label: 'Google точное совпадение', query: `"${v}"`, url: `https://www.google.com/search?q=${quoted}` },
        { label: 'DuckDuckGo поиск', query: `"${v}"`, url: `https://duckduckgo.com/?q=${quoted}` },
        { label: 'GitHub упоминания', query: `"${v}"`, url: `https://github.com/search?q=${quoted}` },
        { label: 'HaveIBeenPwned', query: v, url: `https://haveibeenpwned.com/` },
      ];
    case 'USERNAME':
      return [
        { label: 'Google точное совпадение', query: `"${v}"`, url: `https://www.google.com/search?q=${quoted}` },
        { label: 'GitHub профиль', query: v, url: `https://github.com/${enc}` },
        { label: 'Reddit профиль', query: v, url: `https://www.reddit.com/user/${enc}` },
        { label: 'DuckDuckGo упоминания', query: `"${v}"`, url: `https://duckduckgo.com/?q=${quoted}` },
      ];
    case 'CRYPTO_WALLET':
      return [
        ...(v.startsWith('0x')
          ? [{ label: 'Etherscan', query: v, url: `https://etherscan.io/address/${enc}` }]
          : v.startsWith('T')
          ? [{ label: 'TronScan', query: v, url: `https://tronscan.org/#/address/${enc}` }]
          : [{ label: 'Blockstream (BTC)', query: v, url: `https://blockstream.info/address/${enc}` }]),
        { label: 'Google упоминания адреса', query: `"${v}"`, url: `https://www.google.com/search?q=${quoted}` },
        { label: 'GitHub упоминания', query: `"${v}"`, url: `https://github.com/search?q=${quoted}` },
      ];
    default:
      return [
        { label: 'Google точное совпадение', query: `"${v}"`, url: `https://www.google.com/search?q=${quoted}` },
        { label: 'DuckDuckGo поиск', query: `"${v}"`, url: `https://duckduckgo.com/?q=${quoted}` },
        { label: 'Wayback Machine', query: v, url: `https://web.archive.org/web/*/${enc}` },
      ];
  }
}

export interface ExtractedIoc {
  kind: 'IP' | 'EMAIL' | 'URL' | 'DOMAIN' | 'HASH' | 'CRYPTO_WALLET';
  value: string;
}

export function extractIocsFromText(rawText: string): ExtractedIoc[] {
  const seen = new Set<string>();
  const out: ExtractedIoc[] = [];
  const push = (kind: ExtractedIoc['kind'], value: string) => {
    const clean = value.trim().replace(/[),.;:]+$/, '');
    const key = `${kind}:${clean.toLowerCase()}`;
    if (!clean || seen.has(key)) return;
    seen.add(key);
    out.push({ kind, value: clean });
  };

  for (const val of rawText.match(/https?:\/\/[^\s"'<>]+/gi) ?? []) push('URL', val);
  for (const val of rawText.match(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g) ?? []) push('EMAIL', val);
  for (const val of rawText.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? []) {
    const octets = val.split('.').map(Number);
    if (octets.every((n) => n >= 0 && n <= 255)) push('IP', val);
  }
  for (const val of rawText.match(/\b(?:bc1[a-zA-HJ-NP-Z0-9]{25,62}|0x[a-fA-F0-9]{40}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|T[1-9A-HJ-NP-Za-km-z]{33})\b/g) ?? []) {
    push('CRYPTO_WALLET', val);
  }
  for (const val of rawText.match(/\b(?:[a-fA-F0-9]{64}|[a-fA-F0-9]{40}|[a-fA-F0-9]{32})\b/g) ?? []) {
    if (!seen.has(`CRYPTO_WALLET:${val.toLowerCase()}`)) push('HASH', val);
  }
  for (const m of rawText.match(/\b(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+(?:com|net|org|io|ru|ua|de|nl|uk|info|biz|xyz|co|me|dev|app|ai|gov|edu)\b/gi) ?? []) {
    const val = m.toLowerCase();
    const inEmail = out.some((item) => item.kind === 'EMAIL' && item.value.toLowerCase().endsWith(`@${val}`));
    if (!inEmail) push('DOMAIN', val);
  }

  return out.slice(0, 60);
}

/**
 * Undirected BFS shortest path between two nodes on the whiteboard.
 */
export function findShortestPath(
  edges: Array<{ id: string; source: string; target: string }>,
  startId: string,
  endId: string,
): { nodeIds: string[]; edgeIds: string[] } | null {
  if (!startId || !endId) return null;
  if (startId === endId) return { nodeIds: [startId], edgeIds: [] };

  const adj = new Map<string, Array<{ next: string; edgeId: string }>>();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    if (!adj.has(e.target)) adj.set(e.target, []);
    adj.get(e.source)!.push({ next: e.target, edgeId: e.id });
    adj.get(e.target)!.push({ next: e.source, edgeId: e.id });
  }

  const visited = new Set<string>([startId]);
  const prev = new Map<string, { parent: string; edgeId: string }>();
  const queue: string[] = [startId];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const { next, edgeId } of adj.get(cur) ?? []) {
      if (visited.has(next)) continue;
      visited.add(next);
      prev.set(next, { parent: cur, edgeId });
      if (next === endId) {
        const nodeIds: string[] = [endId];
        const edgeIds: string[] = [];
        let trace = endId;
        while (trace !== startId) {
          const step = prev.get(trace)!;
          edgeIds.push(step.edgeId);
          nodeIds.push(step.parent);
          trace = step.parent;
        }
        nodeIds.reverse();
        edgeIds.reverse();
        return { nodeIds, edgeIds };
      }
      queue.push(next);
    }
  }
  return null;
}

/**
 * Computes degree centrality for all nodes to highlight key investigation hubs.
 */
export function computeDegreeCentrality(
  nodeIds: string[],
  edges: Array<{ source: string; target: string }>,
): { degrees: Record<string, number>; maxDegree: number; hubs: string[] } {
  const degrees: Record<string, number> = {};
  for (const id of nodeIds) degrees[id] = 0;
  for (const e of edges) {
    degrees[e.source] = (degrees[e.source] ?? 0) + 1;
    degrees[e.target] = (degrees[e.target] ?? 0) + 1;
  }
  let maxDegree = 0;
  for (const id of Object.keys(degrees)) {
    if (degrees[id] > maxDegree) maxDegree = degrees[id];
  }
  const threshold = Math.max(2, Math.ceil(maxDegree * 0.7));
  const hubs = Object.keys(degrees)
    .filter((id) => degrees[id] >= threshold)
    .sort((a, b) => degrees[b] - degrees[a]);
  return { degrees, maxDegree, hubs };
}

/**
 * Radial concentric rings layout centered on a focus node (or top hub).
 */
export function computeRadialLayout(
  nodeIds: string[],
  edges: Array<{ source: string; target: string }>,
  centerId?: string,
): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  if (nodeIds.length === 0) return out;

  const centrality = computeDegreeCentrality(nodeIds, edges);
  const root = centerId && nodeIds.includes(centerId) ? centerId : centrality.hubs[0] ?? nodeIds[0];

  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    if (!adj.has(e.target)) adj.set(e.target, []);
    adj.get(e.source)!.push(e.target);
    adj.get(e.target)!.push(e.source);
  }

  const depth = new Map<string, number>([[root, 0]]);
  const queue = [root];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const d = depth.get(cur)!;
    for (const n of adj.get(cur) ?? []) {
      if (!depth.has(n)) {
        depth.set(n, d + 1);
        queue.push(n);
      }
    }
  }

  let maxD = 0;
  depth.forEach((d) => { if (d > maxD) maxD = d; });
  for (const id of nodeIds) {
    if (!depth.has(id)) depth.set(id, maxD + 1);
  }

  const rings = new Map<number, string[]>();
  for (const id of nodeIds) {
    const r = depth.get(id) ?? 1;
    if (!rings.has(r)) rings.set(r, []);
    rings.get(r)!.push(id);
  }

  const cx = 640;
  const cy = 420;
  rings.forEach((ids, ringIdx) => {
    if (ringIdx === 0) {
      out[ids[0]] = { x: cx, y: cy };
      return;
    }
    const radius = ringIdx * 340;
    const step = (Math.PI * 2) / Math.max(1, ids.length);
    ids.forEach((id, i) => {
      const angle = i * step - Math.PI / 2;
      out[id] = {
        x: Math.round(cx + Math.cos(angle) * radius),
        y: Math.round(cy + Math.sin(angle) * radius),
      };
    });
  });

  return out;
}

/**
 * Groups nodes into neat columns by cluster membership + unclustered column.
 */
export function computeClusterLayout(
  nodeIds: string[],
  clusters: Array<{ id: string; cardIds: string[] }>,
): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  const placed = new Set<string>();
  let colX = 80;

  for (const cl of clusters) {
    const members = cl.cardIds.filter((id) => nodeIds.includes(id) && !placed.has(id));
    if (members.length === 0) continue;
    members.forEach((id, idx) => {
      out[id] = { x: colX, y: 100 + idx * 185 };
      placed.add(id);
    });
    colX += 380;
  }

  const remaining = nodeIds.filter((id) => !placed.has(id));
  remaining.forEach((id, idx) => {
    const col = Math.floor(idx / 6);
    const row = idx % 6;
    out[id] = { x: colX + col * 340, y: 100 + row * 165 };
  });

  return out;
}

/**
 * Great-circle Haversine distance between two lat/lon coordinates in kilometers.
 */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

export function estimateTravelTimes(km: number): { flightHours: number; driveHours: number } {
  // Commercial jet ~850 km/h (+0.5h takeoff/landing), car ~80 km/h
  const flightHours = km < 10 ? 0 : Number((km / 850 + 0.5).toFixed(1));
  const driveHours = Number((km / 80).toFixed(1));
  return { flightHours, driveHours };
}

/**
 * Clean, strictly sequential non-overlapping "Привести в порядок" (Tidy) layout:
 * Places each primary entity in Column 1, its OSINT result cards stacked neatly in Column 2,
 * its maps & related discovered entities aligned in Column 3, and notes in a tidy bottom row.
 */
export function computeTidyLayout(params: {
  nodes: Array<{ id: string; kind: string }>;
  edges: Array<{ source: string; target: string }>;
  resultCards: Array<{ id: string; entityId: string }>;
  allMaps: Array<{ id: string; sourceNodeId?: string }>;
  notes: Array<{ id: string }>;
  hiddenIds: string[];
}): Record<string, { x: number; y: number }> {
  const hidden = new Set(params.hiddenIds);
  const visibleNodes = params.nodes.filter((n) => !hidden.has(n.id));
  const incomingCount = new Map<string, number>();
  for (const n of visibleNodes) incomingCount.set(n.id, 0);
  for (const e of params.edges) {
    if (incomingCount.has(e.target) && e.source !== e.target) {
      incomingCount.set(e.target, (incomingCount.get(e.target) ?? 0) + 1);
    }
  }

  // Roots = entities with 0 incoming auto-edges (or all if cyclic)
  let roots = visibleNodes.filter((n) => (incomingCount.get(n.id) ?? 0) === 0);
  if (roots.length === 0) roots = visibleNodes;

  const out: Record<string, { x: number; y: number }> = {};
  const placed = new Set<string>();
  const col1X = 80;
  const col2X = 410;
  const col3X = 830;
  let cursorY = 80;

  for (const root of roots) {
    const myResults = params.resultCards.filter((r) => r.entityId === root.id && !hidden.has(r.id));
    const myResultIds = new Set(myResults.map((r) => r.id));
    const myMaps = params.allMaps.filter(
      (m) => !hidden.has(m.id) && (m.sourceNodeId === root.id || (m.sourceNodeId && myResultIds.has(m.sourceNodeId))),
    );
    const myRelated = params.edges
      .filter((e) => e.source === root.id && !placed.has(e.target) && !hidden.has(e.target) && e.target !== root.id)
      .map((e) => e.target)
      .filter((tid, idx, arr) => arr.indexOf(tid) === idx && !roots.some((r) => r.id === tid));

    const resultsH = Math.max(1, myResults.length) * 230;
    const col3H = myMaps.length * 255 + myRelated.length * 98;
    const blockH = Math.max(110, resultsH, col3H);

    // Center root vertically relative to its block
    out[root.id] = { x: col1X, y: Math.round(cursorY + Math.min(80, (blockH - 76) / 2)) };
    placed.add(root.id);

    myResults.forEach((r, idx) => {
      out[r.id] = { x: col2X, y: cursorY + idx * 230 };
      placed.add(r.id);
    });

    let c3Y = cursorY;
    for (const m of myMaps) {
      out[m.id] = { x: col3X, y: c3Y };
      placed.add(m.id);
      c3Y += 255;
    }
    for (const relId of myRelated) {
      out[relId] = { x: col3X, y: c3Y };
      placed.add(relId);
      c3Y += 98;
    }

    cursorY += blockH + 56;
  }

  // Place any remaining unplaced nodes cleanly in a row
  const remainingNodes = visibleNodes.filter((n) => !placed.has(n.id));
  remainingNodes.forEach((n, idx) => {
    out[n.id] = { x: col1X + (idx % 4) * 290, y: cursorY + Math.floor(idx / 4) * 110 };
    placed.add(n.id);
  });
  if (remainingNodes.length > 0) {
    cursorY += Math.ceil(remainingNodes.length / 4) * 110 + 48;
  }

  // Place standalone maps & notes in neat horizontal grid below
  const remainingMaps = params.allMaps.filter((m) => !hidden.has(m.id) && !placed.has(m.id));
  remainingMaps.forEach((m, idx) => {
    out[m.id] = { x: col1X + (idx % 3) * 340, y: cursorY + Math.floor(idx / 3) * 255 };
    placed.add(m.id);
  });
  if (remainingMaps.length > 0) {
    cursorY += Math.ceil(remainingMaps.length / 3) * 255 + 48;
  }

  const visibleNotes = params.notes.filter((n) => !hidden.has(n.id) && !placed.has(n.id));
  visibleNotes.forEach((n, idx) => {
    out[n.id] = { x: col1X + (idx % 4) * 290, y: cursorY + Math.floor(idx / 4) * 210 };
    placed.add(n.id);
  });

  return out;
}

export type { BoardStroke };
