export type EntityKind = 'EMAIL' | 'USERNAME' | 'DOMAIN' | 'IP' | 'PHONE' | 'CRYPTO_WALLET' | 'SOCIAL_PROFILE' | 'COMPANY' | 'PERSON' | 'ASN' | 'HASH' | 'URL';
export type Severity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type ProviderStatus = 'OK' | 'NOT_FOUND' | 'ERROR' | 'RATE_LIMITED' | 'DISABLED';

export interface ApiErrorShape { error: { code: string; message: string; details?: unknown[]; correlationId?: string } }
export interface Investigation {
  id: string; title: string; description?: string; status: 'OPEN' | 'IN_PROGRESS' | 'CLOSED' | 'ARCHIVED'; tags: string[];
  owner: { id: string; displayName: string }; counts: { entities: number; findings: number; evidence: number; alerts: number }; createdAt: string; updatedAt: string;
}
export interface Entity { id: string; kind: EntityKind; value: string; normalized: string; riskScore: number; lastEnrichedAt?: string }
export interface CaseEntity { id: string; investigationId: string; entity: Entity; notes?: string; tags: string[]; status: 'ACTIVE' | 'ARCHIVED' | 'EXCLUDED'; addedAt: string }
export interface Finding { id: string; entityId: string; source: string; sourceUrl?: string; type: string; severity: Severity; score: number; title: string; description: string; confidence: number; observedAt: string; fetchedAt: string }
export interface Relation { id: string; source: string; target: string; relation: string; confidence: number; sourceName: string; entity?: Entity }
export interface ProviderResult { id: string; provider: string; status: ProviderStatus; data?: unknown; error?: string; durationMs: number; fetchedAt: string }
export interface EntityDossier { entity: Entity; findings: Finding[]; results: ProviderResult[]; relations: Relation[]; notes?: string }
export interface Provider {
  name: string;
  displayName: string;
  description?: string;
  supports: EntityKind[];
  enabled: boolean;
  requiresApiKey?: boolean;
  supportsApiKey?: boolean;
  freeTier?: string;
  homepage?: string;
  status?: string;
  maskedKey?: string | null;
  keySource?: 'ui' | 'env' | null;
}
export interface Evidence { id: string; title: string; kind: 'file' | 'note' | 'link'; mimeType?: string; sizeBytes?: number; sha256?: string; createdAt: string; uploader?: { displayName: string }; analysis?: FileAnalysis }
export interface FileAnalysis { status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'UNSUPPORTED'; detectedMime?: string; sha256?: string; sha1?: string; md5?: string; metadata?: Record<string, unknown>; warnings?: string[]; analyzedAt?: string }
export interface ActivityLog { id: string; action: string; targetType?: string; targetId?: string; actor?: { displayName: string }; createdAt: string; metadata?: Record<string, unknown> }
export interface TimelineEvent { id: string; occurredAt: string; kind: string; title: string; summary?: string; actor?: { displayName: string }; source?: string; entityId?: string; evidenceId?: string; severity?: Severity; metadata?: Record<string, unknown> }
export interface AuthTokens { accessToken: string; refreshToken: string; accessTtl: number; refreshTtl: number }
export interface Paginated<T> { items: T[]; nextCursor: string | null; total: number }
export interface GraphNode {
  id: string;
  label: string;
  kind: EntityKind;
  riskScore?: number;
  notes?: string;
  results?: ProviderResult[];
  findings?: Array<{ id: string; source: string; severity: Severity; title: string; description: string; score: number }>;
}
export interface GraphEdge { id?: string; source: string; target: string; relation: string; confidence?: number; sourceName?: string }
export interface BoardNote { id: string; title: string; body: string; x: number; y: number; color?: string }
export interface BoardMapCard { id: string; label: string; lat: number; lon: number; x: number; y: number; sourceNodeId?: string }
export interface BoardStroke { id: string; color: string; width: number; points: Array<[number, number]> }
export interface BoardCluster { id: string; name: string; color: string; cardIds: string[] }
export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  role: string;
  twoFactorEnabled: boolean;
  createdAt: string;
  lastLoginAt: string;
  stats: { boards: number; entities: number; relations: number };
}
export interface ActiveSession {
  id: string;
  ip?: string | null;
  userAgent?: string | null;
  createdAt: string;
  expiresAt: string;
}
export interface FileIntelReport {
  filename: string;
  sizeBytes: number;
  mimeType: string;
  format: 'JPEG' | 'PNG' | 'PDF' | 'OFFICE_XML' | 'UNKNOWN';
  sha256: string;
  md5: string;
  metadata: Record<string, string | number>;
  gps?: { lat: number; lng: number; altitude?: number };
  entityId: string;
}
export interface BoardSavedSnapshot {
  id: string;
  name: string;
  createdAt: string;
  nodeCount: number;
  edgeCount: number;
  state: {
    positions: Record<string, { x: number; y: number }>;
    notes: BoardNote[];
    maps: BoardMapCard[];
    manualEdges: GraphEdge[];
    hiddenIds: string[];
    cardColors: Record<string, string>;
    cardConfidence: Record<string, number>;
    clusters: BoardCluster[];
    strokes: BoardStroke[];
  };
}
export interface InvestigationGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  positions?: Record<string, { x: number; y: number }>;
  notes?: BoardNote[];
  maps?: BoardMapCard[];
  manualEdges?: GraphEdge[];
  hiddenIds?: string[];
  cardColors?: Record<string, string>;
  cardConfidence?: Record<string, number>;
  clusters?: BoardCluster[];
  strokes?: BoardStroke[];
  snapshots?: BoardSavedSnapshot[];
  zoom?: number;
  pan?: { x: number; y: number };
}

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? '/api/v1';

function token() { return typeof window === 'undefined' ? null : localStorage.getItem('osint.access-token'); }
function isJwtExpiringSoon(jwt: string, skewSec = 60): boolean {
  try {
    const parts = jwt.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
    return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now() + skewSec * 1000;
  } catch {
    return false;
  }
}
let refreshInFlight: Promise<string | null> | null = null;

const DEMO_CASES_KEY = 'fieldwork.demo.cases';
function demoCases(): Record<string, unknown>[] {
  if (typeof window === 'undefined') return [];
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(DEMO_CASES_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object' && typeof entry.id === 'string' && typeof entry.title === 'string') : [];
  } catch { return []; }
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public correlationId?: string) { super(message); }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  return requestOnce<T>(path, init, true);
}

async function requestOnce<T>(path: string, init: RequestInit, canRefresh: boolean): Promise<T> {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === '1') {
    const route = path.split('?')[0];
    const demoCase = { id: 'demo-case', title: 'Public website review', description: 'Example case for reviewing the workspace layout.', status: 'IN_PROGRESS', tags: ['demo'], owner: { id: 'demo', displayName: 'Demo workspace' }, counts: { entities: 0, findings: 0, evidence: 0, alerts: 0 }, entities: [], createdAt: '2026-01-10T10:00:00Z', updatedAt: '2026-01-10T10:00:00Z' };
    const cases = [...demoCases(), demoCase];
    if (route === '/investigations' && init.method === 'POST') {
      const body = JSON.parse(String(init.body ?? '{}')) as { title?: string; description?: string; tags?: string[] };
      if (!body.title?.trim()) throw new ApiError(400, 'INVALID_TITLE', 'Enter a case title.');
      const now = new Date().toISOString();
      const created = { ...demoCase, id: crypto.randomUUID(), title: body.title.trim(), description: body.description?.trim(), tags: body.tags ?? [], status: 'OPEN', createdAt: now, updatedAt: now };
      localStorage.setItem(DEMO_CASES_KEY, JSON.stringify([created, ...demoCases()]));
      return created as T;
    }
    if (init.method && init.method !== 'GET') throw new ApiError(403, 'DEMO_READ_ONLY', 'This action is unavailable in the local demo.');
    if (route === '/investigations') return cases as T;
    const caseMatch = route.match(/^\/investigations\/([^/]+)(?:\/(evidence|timeline|graph))?$/);
    if (caseMatch) {
      const current = cases.find(entry => entry.id === caseMatch[1]);
      if (!current) throw new ApiError(404, 'DEMO_NOT_FOUND', 'Case not found.');
      if (caseMatch[2] === 'graph') return { nodes: [], edges: [] } as T;
      if (caseMatch[2]) return { items: [], nextCursor: null, total: 0 } as T;
      return current as T;
    }
    if (route === '/entities' || route === '/providers') return [] as T;
    if (route === '/activity' || route === '/investigations/demo-case/evidence' || route === '/investigations/demo-case/timeline') return { items: [], nextCursor: null, total: 0 } as T;
    if (route === '/investigations/demo-case/graph') return { nodes: [], edges: [] } as T;
    throw new ApiError(404, 'DEMO_NOT_FOUND', 'This record is unavailable in the local demo.');
  }
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  let accessToken = token();
  if (accessToken && canRefresh && !path.startsWith('/auth/') && isJwtExpiringSoon(accessToken)) {
    const refreshed = await refreshAccessToken();
    if (refreshed) accessToken = refreshed;
  }
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${BASE_URL}${path}`, { ...init, headers });
  if (response.status === 401 && canRefresh && !path.startsWith('/auth/')) {
    const refreshed = await refreshAccessToken();
    if (refreshed) return requestOnce<T>(path, init, false);
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as ApiErrorShape | null;
    throw new ApiError(response.status, payload?.error?.code ?? `HTTP_${response.status}`, payload?.error?.message ?? 'Request failed. Please try again.', payload?.error?.correlationId);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function refreshAccessToken(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = localStorage.getItem('osint.refresh-token');
      if (!refreshToken) return null;
      const response = await fetch(`${BASE_URL}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ refreshToken }) });
      if (!response.ok) { localStorage.removeItem('osint.access-token'); localStorage.removeItem('osint.refresh-token'); window.dispatchEvent(new Event('osint:session-ended')); return null; }
      const payload = await response.json() as AuthTokens;
      localStorage.setItem('osint.access-token', payload.accessToken);
      localStorage.setItem('osint.refresh-token', payload.refreshToken);
      return payload.accessToken;
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

// The deployed P0 API returns Prisma-shaped envelopes; this adapter normalizes them until P1 DTOs land.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;
const page = <T>(items: T[]): Paginated<T> => ({ items, nextCursor: null, total: items.length });
function mapPage<T>(raw: Raw[] | Paginated<Raw>, map: (item: Raw) => T): Paginated<T> {
  return Array.isArray(raw) ? page(raw.map(map)) : { ...raw, items: raw.items.map(map) };
}
function entity(raw: Raw): Entity { return { id: raw.id, kind: raw.kind, value: raw.value, normalized: raw.normalized ?? raw.value.toLowerCase(), riskScore: raw.findings?.reduce?.((sum: number, finding: Raw) => sum + (finding.score ?? 0), 0) ?? 0, lastEnrichedAt: raw.results?.[0]?.fetchedAt }; }
function investigation(raw: Raw): Investigation { return { id: raw.id, title: raw.title, description: raw.description ?? undefined, status: raw.status, tags: raw.tags ?? [], owner: raw.owner ?? { id: raw.ownerId, displayName: 'Investigation owner' }, counts: raw.counts ?? { entities: raw._count?.entities ?? raw.entities?.length ?? 0, findings: raw._count?.findings ?? 0, evidence: raw._count?.evidence ?? raw.evidence?.length ?? 0, alerts: raw._count?.alerts ?? raw.alerts?.length ?? 0 }, createdAt: raw.createdAt, updatedAt: raw.updatedAt }; }
function dossier(raw: Raw): EntityDossier { const source = entity(raw); return { entity: source, notes: raw.notes ?? undefined, findings: (raw.findings ?? []).map((finding: Raw) => ({ ...finding, entityId: finding.entityId ?? source.id, confidence: finding.confidence ?? 1, observedAt: finding.observedAt ?? finding.createdAt, fetchedAt: finding.fetchedAt ?? finding.createdAt })), results: raw.results ?? [], relations: [...(raw.outRelations ?? []).map((relation: Raw) => ({ id: relation.id, source: relation.fromId, target: relation.toId, relation: relation.relation, confidence: relation.confidence, sourceName: relation.source, entity: relation.to ? entity(relation.to) : undefined })), ...(raw.inRelations ?? []).map((relation: Raw) => ({ id: relation.id, source: relation.fromId, target: relation.toId, relation: relation.relation, confidence: relation.confidence, sourceName: relation.source, entity: relation.from ? entity(relation.from) : undefined }))] }; }

export const api = {
  login: (body: { email: string; password: string; totpCode?: string }) => request<AuthTokens>('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  register: (body: { email: string; password: string; displayName: string }) => request<{ message: string }>('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  logout: (refreshToken: string) => request<void>('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }),
  me: () => request<UserProfile>('/auth/me'),
  updateProfile: (body: { displayName: string; currentPassword?: string }) =>
    request<{ id: string; displayName: string; email: string }>('/auth/profile', { method: 'PATCH', body: JSON.stringify(body) }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    request<{ message: string }>('/auth/change-password', { method: 'POST', body: JSON.stringify(body) }),
  generateSeedPhrase: () =>
    request<{ phrase: string[]; generatedAt: string }>('/auth/seed-phrase', { method: 'POST' }),
  sessions: () => request<{ items: ActiveSession[]; total: number }>('/auth/sessions'),
  revokeOtherSessions: (currentRefreshToken?: string) =>
    request<{ revokedCount: number }>('/auth/sessions/revoke-others', { method: 'POST', body: JSON.stringify({ currentRefreshToken }) }),
  investigations: async (params = '') => mapPage(await request<Raw[] | Paginated<Raw>>(`/investigations${params}`), investigation),
  investigation: async (id: string) => investigation(await request<Raw>(`/investigations/${id}`)),
  createInvestigation: async (body: { title: string; description?: string; tags?: string[] }) => investigation(await request<Raw>('/investigations', { method: 'POST', body: JSON.stringify(body) })),
  updateInvestigation: async (id: string, body: { title?: string; description?: string; tags?: string[]; status?: string }) => investigation(await request<Raw>(`/investigations/${id}`, { method: 'PATCH', body: JSON.stringify(body) })),
  deleteInvestigation: (id: string) => request<{ deleted: boolean; id: string }>(`/investigations/${id}`, { method: 'DELETE' }),
  caseEntities: async (id: string, params = ''): Promise<Paginated<CaseEntity>> => mapPage(await request<Raw[] | Paginated<Raw>>(`/investigations/${id}/entities${params}`), (raw: Raw): CaseEntity => ({ id: raw.id, investigationId: id, entity: entity(raw.entity ?? raw), notes: raw.notes ?? undefined, tags: raw.tags ?? [], status: raw.status ?? 'ACTIVE', addedAt: raw.addedAt ?? raw.createdAt })),
  addEntity: async (id: string, body: { kind: EntityKind; value: string; notes?: string }) => { const raw = await request<Raw>(`/investigations/${id}/entities`, { method: 'POST', body: JSON.stringify(body) }); return { id: raw.id, investigationId: id, entity: entity(raw.entity ?? raw), notes: raw.notes ?? undefined, tags: raw.tags ?? [], status: (raw.status ?? 'ACTIVE') as 'ACTIVE', addedAt: raw.addedAt ?? raw.createdAt }; },
  detachEntity: (investigationId: string, entityId: string) => request<{ detached: boolean }>(`/investigations/${investigationId}/entities/${entityId}`, { method: 'DELETE' }),
  entity: async (id: string) => dossier(await request<Raw>(`/entities/${id}`)),
  entities: async (params = '') => mapPage(await request<Raw[] | Paginated<Raw>>(`/entities${params}`), entity),
  enrich: (id: string, providers?: string[]) => request<{ jobId: string }>(`/entities/${id}/enrichments`, { method: 'POST', body: JSON.stringify(providers?.length ? { providers } : {}) }),
  enrichmentStatus: (jobId: string) => request<{ id: string; state: string; progress?: number; failedReason?: string }>(`/enrichments/${jobId}`),
  graph: (id: string) => request<InvestigationGraph>(`/investigations/${id}/graph`),
  saveGraph: (id: string, data: Record<string, unknown>) => request<unknown>(`/investigations/${id}/graph`, { method: 'POST', body: JSON.stringify(data) }),
  timeline: (id: string) => request<Paginated<TimelineEvent>>(`/investigations/${id}/timeline`),
  correlations: (id: string) => request<{ correlations: Record<string, Array<{ id: string; title: string }>> }>(`/investigations/${id}/correlations`),
  runPivotPlaybook: (investigationId: string, entityId: string) =>
    request<{ rootEntityId: string; queuedCount: number; entityIds: string[] }>(`/investigations/${investigationId}/pivot/${entityId}`, { method: 'POST' }),
  providers: () => request<Provider[]>('/providers'),
  setProviderKey: (name: string, apiKey: string) =>
    request<{ name: string; enabled: boolean; maskedKey: string | null; source: 'ui' | 'env' | null }>(
      `/providers/${encodeURIComponent(name)}/key`,
      { method: 'PUT', body: JSON.stringify({ apiKey }) },
    ),
  deleteProviderKey: (name: string) =>
    request<{ name: string; enabled: boolean; maskedKey: string | null; source: 'ui' | 'env' | null }>(
      `/providers/${encodeURIComponent(name)}/key`,
      { method: 'DELETE' },
    ),
  evidence: (investigationId: string) => request<Paginated<Evidence>>(`/investigations/${investigationId}/evidence`),
  uploadEvidence: (investigationId: string, file: File) => { const form = new FormData(); form.append('file', file); return request<Evidence>(`/investigations/${investigationId}/evidence/files`, { method: 'POST', body: form }); },
  analyzeFileMetadata: (investigationId: string, file: File) => { const form = new FormData(); form.append('file', file); return request<FileIntelReport>(`/investigations/${investigationId}/file-intel`, { method: 'POST', body: form }); },
  activity: (params = '') => request<Paginated<ActivityLog>>(`/activity${params}`),
  computedGraph: (id: string, params = '') => request<InvestigationGraph>(`/investigations/${id}/graph/computed${params}`),
};

export function detectEntityKind(value: string): EntityKind | null {
  const v = value.trim();
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(v) || v.includes(':')) return 'IP';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'EMAIL';
  if (/^https?:\/\//i.test(v)) return 'URL';
  if (/^(?:[a-f\d]{32}|[a-f\d]{40}|[a-f\d]{64})$/i.test(v)) return 'HASH';
  if (/^(?:bc1[a-zA-HJ-NP-Z0-9]{25,62}|0x[a-fA-F0-9]{40}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|T[1-9A-HJ-NP-Za-km-z]{33})$/.test(v)) return 'CRYPTO_WALLET';
  if (/^\+?[\d\s().-]{7,24}$/.test(v)) return 'PHONE';
  if (/^AS\d{1,10}$/i.test(v)) return 'ASN';
  if (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(v)) return 'DOMAIN';
  if (/^[\w.-]{2,64}$/.test(v)) return 'USERNAME';
  return null;
}
