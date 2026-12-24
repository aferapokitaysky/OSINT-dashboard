'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Pointer,
  Move,
  Type,
  Map as MapIcon,
  StickyNote,
  MapPin,
  Sparkles,
  Link2,
  ExternalLink,
  Copy,
  Check,
  Maximize2,
  ZoomIn,
  ZoomOut,
  Search,
  Clock,
  FileUp,
  RefreshCw,
  LayoutGrid,
  LayoutPanelLeft,
  Trash2,
  X,
  Globe,
  Server,
  Mail,
  Hash,
  User,
  Phone,
  Wallet,
  Link as LinkIcon,
  Loader2,
  Download,
  Pencil,
  Undo2,
  Redo2,
  ClipboardPaste,
  Layers,
  Eraser,
  CopyPlus,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  Signal,
  Boxes,
  Database,
  FileText,
  Zap,
  GitBranch,
  History,
  Compass,
  Network,
  Box,
  FileDown,
  Focus,
  ClipboardList,
} from 'lucide-react';
import { Whiteboard3DModal } from './whiteboard-3d';
import { GeoMapCard } from './geo-map-card';
import { GlobalGeoMapModal } from './global-geo-map';
import { CaseBriefingModal } from './case-briefing';
import { buildMarkdownReport, buildPrintableHtmlReport, buildStix21Bundle } from './whiteboard-export';
import {
  api,
  detectEntityKind,
  type BoardCluster,
  type BoardMapCard,
  type BoardNote,
  type BoardSavedSnapshot,
  type BoardStroke,
  type EntityKind,
  type Evidence,
  type GraphEdge,
  type Investigation,
  type InvestigationGraph,
  type Provider,
  type ProviderResult,
  type TimelineEvent,
} from '@/lib/api';
import { CaseTimeline } from '@/components/dashboard/case-timeline';
import { GlassSelect } from '@/components/ui/primitives';
import {
  CARD_DIMS,
  addUniqueEdge,
  bestAnchors,
  bezierPath,
  buildOsintQueries,
  computeAutoLayout,
  computeClusterLayout,
  computeDegreeCentrality,
  computeRadialLayout,
  computeTidyLayout,
  draftBezierFromHandle,
  extractCoords,
  extractIocsFromText,
  findFreeSpot,
  findShortestPath,
  flattenEntries,
  hitTestCard,
  rectsIntersect,
  resolvePositionsWithoutOverlap,
  strokeToSvgPath,
  type CardGeometry,
  type ExtractedIoc,
  type HandleSide,
} from './whiteboard-geometry';

interface Props {
  investigation: Investigation;
  graph: InvestigationGraph;
  evidence: Evidence[];
  timeline: TimelineEvent[];
  timelineLoading: boolean;
  timelineError: Error | null;
  providers?: Provider[];
  onRefresh: () => void;
}

type ToolMode = 'select' | 'pan' | 'connect' | 'draw';

interface BoardSnapshot {
  positions: Record<string, { x: number; y: number }>;
  notes: BoardNote[];
  maps: BoardMapCard[];
  manualEdges: GraphEdge[];
  hiddenIds: string[];
  cardColors: Record<string, string>;
  cardConfidence: Record<string, number>;
  clusters: BoardCluster[];
  strokes: BoardStroke[];
}

interface ContextMenuState {
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  targetType: 'canvas' | 'card' | 'edge';
  targetId?: string;
}

interface DragConnectState {
  sourceId: string;
  side: HandleSide;
  worldX: number;
  worldY: number;
  hoverTargetId: string | null;
}

interface DropSpawnMenu {
  sourceId: string;
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
}

const ENTITY_KINDS: EntityKind[] = [
  'IP', 'DOMAIN', 'EMAIL', 'URL', 'USERNAME', 'PHONE', 'HASH', 'CRYPTO_WALLET', 'ASN', 'COMPANY', 'PERSON', 'SOCIAL_PROFILE',
];

const ACCENT_COLORS: Array<{ id: string; label: string; dot: string; border: string }> = [
  { id: 'none', label: 'Без цвета', dot: '#71717a', border: '' },
  { id: 'blue', label: 'Синий', dot: '#5b8def', border: 'border-t-2 border-t-[#5b8def]' },
  { id: 'emerald', label: 'Изумруд', dot: '#34d399', border: 'border-t-2 border-t-emerald-400' },
  { id: 'amber', label: 'Янтарный', dot: '#fbbf24', border: 'border-t-2 border-t-amber-400' },
  { id: 'rose', label: 'Красный', dot: '#fb7185', border: 'border-t-2 border-t-rose-400' },
  { id: 'violet', label: 'Фиолетовый', dot: '#a78bfa', border: 'border-t-2 border-t-violet-400' },
];

const PEN_COLORS = ['#5b8def', '#fb7185', '#fbbf24', '#34d399', '#e4e4e7'];

const CLUSTER_COLORS = ['#eab308', '#f97316', '#ef4444', '#ec4899', '#6c8cd5', '#3b82f6', '#14b8a6', '#22c55e', '#f4f4f5'];

const CONFIDENCE_LEVELS = [
  { value: 100, label: 'Подтверждено (100%)', color: 'text-emerald-400' },
  { value: 80, label: 'Высокая (80%)', color: 'text-[#98aee2]' },
  { value: 50, label: 'Средняя (50%)', color: 'text-amber-400' },
  { value: 25, label: 'Низкая (25%)', color: 'text-rose-400' },
];

function kindIcon(kind: EntityKind) {
  switch (kind) {
    case 'IP': case 'ASN': return Server;
    case 'DOMAIN': return Globe;
    case 'EMAIL': return Mail;
    case 'HASH': return Hash;
    case 'PHONE': return Phone;
    case 'CRYPTO_WALLET': return Wallet;
    case 'URL': return LinkIcon;
    default: return User;
  }
}

export function OsintWhiteboard({
  investigation,
  graph,
  evidence,
  timeline,
  timelineLoading,
  timelineError,
  providers = [],
  onRefresh,
}: Props) {
  const queryClient = useQueryClient();
  const containerRef = useRef<HTMLDivElement>(null);

  // Viewport transform
  const [zoom, setZoom] = useState<number>(() => (typeof graph.zoom === 'number' && graph.zoom >= 0.25 && graph.zoom <= 2.2 ? graph.zoom : 1));
  const [pan, setPan] = useState<{ x: number; y: number }>(() => (graph.pan && typeof graph.pan.x === 'number' ? graph.pan : { x: 140, y: 110 }));

  // Persistent board overlay state
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>(() => graph.positions ?? {});
  const [notes, setNotes] = useState<BoardNote[]>(() => graph.notes ?? []);
  const [maps, setMaps] = useState<BoardMapCard[]>(() => graph.maps ?? []);
  const [manualEdges, setManualEdges] = useState<GraphEdge[]>(() => graph.manualEdges ?? []);
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => graph.hiddenIds ?? []);
  const [cardColors, setCardColors] = useState<Record<string, string>>(() => graph.cardColors ?? {});
  const [cardConfidence, setCardConfidence] = useState<Record<string, number>>(() => graph.cardConfidence ?? {});
  const [clusters, setClusters] = useState<BoardCluster[]>(() => graph.clusters ?? []);
  const [strokes, setStrokes] = useState<BoardStroke[]>(() => graph.strokes ?? []);
  const [ctxConfidenceOpen, setCtxConfidenceOpen] = useState(false);
  const [ctxClusterOpen, setCtxClusterOpen] = useState(false);
  const [ctxQueriesOpen, setCtxQueriesOpen] = useState(false);
  const [clusterNameDraft, setClusterNameDraft] = useState('Кластер 1');
  const [clusterColorDraft, setClusterColorDraft] = useState(CLUSTER_COLORS[0]);
  const [iocModalOpen, setIocModalOpen] = useState(false);
  const [iocRawText, setIocRawText] = useState('');
  const [iocBusy, setIocBusy] = useState(false);
  const fileIntelInputRef = useRef<HTMLInputElement>(null);
  const [fileIntelTargetPos, setFileIntelTargetPos] = useState<{ x: number; y: number } | null>(null);
  const [fileDragOver, setFileDragOver] = useState(false);

  // Analytics, Snapshots & Correlations
  const [savedSnapshots, setSavedSnapshots] = useState<BoardSavedSnapshot[]>(() => graph.snapshots ?? []);
  const [snapshotsModalOpen, setSnapshotsModalOpen] = useState(false);
  const [snapshotNameDraft, setSnapshotNameDraft] = useState('');
  const [hubMode, setHubMode] = useState(false);
  const [highlightedPath, setHighlightedPath] = useState<{ nodeIds: string[]; edgeIds: string[] } | null>(null);
  const [pivotBusyId, setPivotBusyId] = useState<string | null>(null);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [view3DOpen, setView3DOpen] = useState(false);
  const [globalMapOpen, setGlobalMapOpen] = useState(false);
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [kindFilter, setKindFilter] = useState<'ALL' | 'IP' | 'DOMAIN' | 'USERNAME' | 'CRYPTO_WALLET' | 'EMAIL' | 'RISK'>('ALL');
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [livePeers, setLivePeers] = useState(1);
  const bcRef = useRef<{ ch: BroadcastChannel; peerId: string } | null>(null);

  // Realtime cross-tab / collaborator sync via BroadcastChannel
  useEffect(() => {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(`osint-board-${investigation.id}`);
    const peerId = crypto.randomUUID();
    bcRef.current = { ch, peerId };
    const peers = new Set<string>([peerId]);
    ch.postMessage({ type: 'join', peerId });
    ch.onmessage = (ev) => {
      const msg = ev.data as { type?: string; peerId?: string };
      if (!msg?.peerId || msg.peerId === peerId) return;
      if (msg.type === 'join') {
        peers.add(msg.peerId);
        setLivePeers(peers.size);
        ch.postMessage({ type: 'ack', peerId });
      } else if (msg.type === 'ack') {
        peers.add(msg.peerId);
        setLivePeers(peers.size);
      } else if (msg.type === 'leave') {
        peers.delete(msg.peerId);
        setLivePeers(Math.max(1, peers.size));
      } else if (msg.type === 'updated') {
        onRefresh();
      }
    };
    return () => {
      bcRef.current = null;
      ch.postMessage({ type: 'leave', peerId });
      ch.close();
    };
  }, [investigation.id, onRefresh]);

  const correlationsQuery = useQuery({
    queryKey: ['correlations', investigation.id],
    queryFn: () => api.correlations(investigation.id),
    staleTime: 60_000,
  });
  const correlationsMap = correlationsQuery.data?.correlations ?? {};

  // Undo / Redo stacks
  const [past, setPast] = useState<BoardSnapshot[]>([]);
  const [future, setFuture] = useState<BoardSnapshot[]>([]);

  // Interaction state
  const [tool, setTool] = useState<ToolMode>('select');
  const [spacePressed, setSpacePressed] = useState(false);
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);
  const [dragConnect, setDragConnect] = useState<DragConnectState | null>(null);
  const [dropSpawnMenu, setDropSpawnMenu] = useState<DropSpawnMenu | null>(null);
  const [mouseWorld, setMouseWorld] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [activeStroke, setActiveStroke] = useState<BoardStroke | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [enrichingIds, setEnrichingIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [notifications, setNotifications] = useState<Array<{ id: string; text: string; tone: 'info' | 'loading' | 'success' | 'error' }>>([]);
  const [isMoving, setIsMoving] = useState<boolean>(false);
  const [rawJsonCards, setRawJsonCards] = useState<Record<string, boolean>>({});
  const [showMinimap, setShowMinimap] = useState<boolean>(true);
  const [editingTitle, setEditingTitle] = useState<boolean>(false);
  const [titleDraft, setTitleDraft] = useState<string>(investigation.title);
  const [editingEdgeLabel, setEditingEdgeLabel] = useState<string>('');

  // Modals & drawers
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addTargetPos, setAddTargetPos] = useState<{ x: number; y: number } | null>(null);
  const [connectNewFromId, setConnectNewFromId] = useState<string | null>(null);
  const [newValue, setNewValue] = useState('');
  const [newKind, setNewKind] = useState<EntityKind>('DOMAIN');
  const [drawerTab, setDrawerTab] = useState<'none' | 'evidence' | 'timeline'>('none');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  // Dragging refs
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; button: number; moved: boolean } | null>(null);
  const groupDragRef = useRef<{
    startX: number;
    startY: number;
    origins: Record<string, { x: number; y: number }>;
    moved: boolean;
  } | null>(null);
  const marqueeRef = useRef<{ startX: number; startY: number; additive: boolean; baseSelection: string[] } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const primarySelectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const effectiveTool: ToolMode = spacePressed ? 'pan' : tool;

  const pushNotification = useCallback(
    (text: string, tone: 'info' | 'loading' | 'success' | 'error' = 'info', durationMs = 3200): string => {
      const id = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setNotifications((prev) => [...prev.slice(-3), { id, text, tone }]);
      if (tone !== 'loading' && durationMs > 0) {
        setTimeout(() => {
          setNotifications((prev) => prev.filter((n) => n.id !== id));
        }, durationMs);
      }
      return id;
    },
    [],
  );

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const showToast = useCallback(
    (msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
      pushNotification(msg, tone, 3000);
    },
    [pushNotification],
  );

  const currentSnapshot = useCallback((): BoardSnapshot => ({
    positions,
    notes,
    maps,
    manualEdges,
    hiddenIds,
    cardColors,
    cardConfidence,
    clusters,
    strokes,
  }), [positions, notes, maps, manualEdges, hiddenIds, cardColors, cardConfidence, clusters, strokes]);

  const pushHistory = useCallback(() => {
    setPast((prev) => [...prev.slice(-39), currentSnapshot()]);
    setFuture([]);
  }, [currentSnapshot]);

  const scheduleSave = useCallback(
    (next: Partial<BoardSnapshot> & { snapshots?: BoardSavedSnapshot[]; zoom?: number; pan?: { x: number; y: number } }) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      setSaveStatus('saving');
      saveTimerRef.current = setTimeout(async () => {
        try {
          await api.saveGraph(investigation.id, {
            positions: next.positions ?? positions,
            notes: next.notes ?? notes,
            maps: next.maps ?? maps,
            manualEdges: next.manualEdges ?? manualEdges,
            hiddenIds: next.hiddenIds ?? hiddenIds,
            cardColors: next.cardColors ?? cardColors,
            cardConfidence: next.cardConfidence ?? cardConfidence,
            clusters: next.clusters ?? clusters,
            strokes: next.strokes ?? strokes,
            snapshots: next.snapshots ?? savedSnapshots,
            zoom: next.zoom ?? zoom,
            pan: next.pan ?? pan,
          });
          bcRef.current?.ch.postMessage({ type: 'updated', peerId: bcRef.current.peerId });
          setSaveStatus('saved');
        } catch {
          setSaveStatus('idle');
        }
      }, 650);
    },
    [investigation.id, positions, notes, maps, manualEdges, hiddenIds, cardColors, cardConfidence, clusters, strokes, savedSnapshots, zoom, pan],
  );

  const saveImmediately = useCallback(
    async (next: Partial<BoardSnapshot> & { snapshots?: BoardSavedSnapshot[]; zoom?: number; pan?: { x: number; y: number } }) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      setSaveStatus('saving');
      try {
        await api.saveGraph(investigation.id, {
          positions: next.positions ?? positions,
          notes: next.notes ?? notes,
          maps: next.maps ?? maps,
          manualEdges: next.manualEdges ?? manualEdges,
          hiddenIds: next.hiddenIds ?? hiddenIds,
          cardColors: next.cardColors ?? cardColors,
          cardConfidence: next.cardConfidence ?? cardConfidence,
          clusters: next.clusters ?? clusters,
          strokes: next.strokes ?? strokes,
          snapshots: next.snapshots ?? savedSnapshots,
          zoom: next.zoom ?? zoom,
          pan: next.pan ?? pan,
        });
        bcRef.current?.ch.postMessage({ type: 'updated', peerId: bcRef.current.peerId });
        setSaveStatus('saved');
      } catch {
        setSaveStatus('idle');
      }
    },
    [investigation.id, positions, notes, maps, manualEdges, hiddenIds, cardColors, cardConfidence, clusters, strokes, savedSnapshots, zoom, pan],
  );

  const applySnapshot = useCallback((snap: BoardSnapshot) => {
    setPositions(snap.positions);
    setNotes(snap.notes);
    setMaps(snap.maps);
    setManualEdges(snap.manualEdges);
    setHiddenIds(snap.hiddenIds);
    setCardColors(snap.cardColors);
    setCardConfidence(snap.cardConfidence ?? {});
    setClusters(snap.clusters ?? []);
    setStrokes(snap.strokes);
    scheduleSave(snap);
  }, [scheduleSave]);

  const undo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setFuture((f) => [currentSnapshot(), ...f.slice(0, 39)]);
    setPast((p) => p.slice(0, -1));
    applySnapshot(prev);
    showToast('Отменено');
  }, [past, currentSnapshot, applySnapshot, showToast]);

  const redo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setPast((p) => [...p.slice(-39), currentSnapshot()]);
    setFuture((f) => f.slice(1));
    applySnapshot(next);
    showToast('Повторено');
  }, [future, currentSnapshot, applySnapshot, showToast]);

  // Derived provider result cards + auto-extracted map cards
  const { resultCards, autoMaps } = useMemo(() => {
    const rCards: Array<{ id: string; entityId: string; entityValue: string; result: ProviderResult }> = [];
    const aMaps: BoardMapCard[] = [];
    for (const node of graph.nodes) {
      if (hiddenIds.includes(node.id)) continue;
      for (const res of node.results ?? []) {
        const rid = `res-${res.id}`;
        if (hiddenIds.includes(rid)) continue;
        rCards.push({ id: rid, entityId: node.id, entityValue: node.label, result: res });
        const coords = extractCoords(res.data);
        if (coords) {
          const mid = `map-${res.id}`;
          if (!hiddenIds.includes(mid)) {
            aMaps.push({ id: mid, label: coords.label || node.label, lat: coords.lat, lon: coords.lon, x: 0, y: 0, sourceNodeId: rid });
          }
        }
      }
    }
    return { resultCards: rCards, autoMaps: aMaps };
  }, [graph.nodes, hiddenIds]);

  const allMaps = useMemo(() => [...autoMaps, ...maps.filter((m) => !hiddenIds.includes(m.id))], [autoMaps, maps, hiddenIds]);

  // Collision-free layout resolver: preserves user-placed/tidied cards & places new blocks cleanly
  const resolvedPositions = useMemo(() => {
    return resolvePositionsWithoutOverlap({
      savedPositions: positions,
      nodes: graph.nodes,
      edges: graph.edges,
      resultCards,
      allMaps,
      notes,
      hiddenIds,
    });
  }, [positions, graph.nodes, graph.edges, hiddenIds, resultCards, allMaps, notes]);

  // Geometry map for Bezier anchors, hit-testing & marquee (exact CARD_DIMS matching DOM heights)
  const geometries = useMemo(() => {
    const map: Record<string, CardGeometry> = {};
    for (const n of graph.nodes) {
      if (hiddenIds.includes(n.id)) continue;
      const p = resolvedPositions[n.id] ?? { x: 100, y: 100 };
      map[n.id] = { id: n.id, x: p.x, y: p.y, w: CARD_DIMS.entity.w, h: CARD_DIMS.entity.h };
    }
    for (const r of resultCards) {
      const p = resolvedPositions[r.id] ?? { x: 440, y: 100 };
      map[r.id] = { id: r.id, x: p.x, y: p.y, w: CARD_DIMS.result.w, h: CARD_DIMS.result.h };
    }
    for (const m of allMaps) {
      const p = resolvedPositions[m.id] ?? { x: 820, y: 160 };
      map[m.id] = { id: m.id, x: p.x, y: p.y, w: CARD_DIMS.map.w, h: CARD_DIMS.map.h };
    }
    for (const n of notes) {
      const p = resolvedPositions[n.id] ?? { x: n.x, y: n.y };
      map[n.id] = { id: n.id, x: p.x, y: p.y, w: CARD_DIMS.note.w, h: CARD_DIMS.note.h };
    }
    return map;
  }, [graph.nodes, hiddenIds, resultCards, allMaps, notes, resolvedPositions]);

  // All edges
  const allEdges = useMemo(() => {
    const list: Array<{ id: string; source: string; target: string; label?: string; manual?: boolean }> = [];
    for (const e of graph.edges) {
      if (geometries[e.source] && geometries[e.target]) {
        list.push({ id: e.id || `${e.source}-${e.target}`, source: e.source, target: e.target, label: e.relation.replaceAll('_', ' ') });
      }
    }
    for (const r of resultCards) {
      if (geometries[r.entityId] && geometries[r.id]) {
        list.push({ id: `edge-${r.id}`, source: r.entityId, target: r.id });
      }
    }
    for (const m of allMaps) {
      if (m.sourceNodeId && geometries[m.sourceNodeId] && geometries[m.id]) {
        list.push({ id: `edge-${m.id}`, source: m.sourceNodeId, target: m.id });
      }
    }
    for (const e of manualEdges) {
      if (geometries[e.source] && geometries[e.target]) {
        list.push({ id: e.id || `m-${e.source}-${e.target}`, source: e.source, target: e.target, label: e.relation, manual: true });
      }
    }
    return list;
  }, [graph.edges, resultCards, allMaps, manualEdges, geometries]);

  // Mutations
  const addEntityMut = useMutation({
    mutationFn: async (override?: { value: string; kind: EntityKind; pos?: { x: number; y: number }; fromId?: string | null }) => {
      const trimmed = (override?.value ?? newValue).trim();
      const kind = override?.kind ?? newKind;
      if (!trimmed) throw new Error('Введите значение индикатора');
      const created = await api.addEntity(investigation.id, { kind, value: trimmed });
      return {
        created,
        pos: override?.pos ?? addTargetPos,
        fromId: override?.fromId !== undefined ? override.fromId : connectNewFromId,
      };
    },
    onSuccess: ({ created, pos, fromId }) => {
      pushHistory();
      const rect = containerRef.current?.getBoundingClientRect();
      const fromGeom = fromId ? geometries[fromId] : undefined;
      const desiredX = pos
        ? pos.x - 122
        : fromGeom
          ? fromGeom.x + fromGeom.w + 90
          : rect
            ? (rect.width / 2 - pan.x) / zoom - 122
            : 260;
      const desiredY = pos
        ? pos.y - 32
        : fromGeom
          ? fromGeom.y
          : rect
            ? (rect.height / 2 - pan.y) / zoom - 32
            : 200;
      const spot = pos
        ? { x: desiredX, y: desiredY }
        : findFreeSpot({ x: desiredX, y: desiredY }, CARD_DIMS.entity.w, CARD_DIMS.entity.h, Object.values(geometries), 36, 6, 'vertical');

      const nextPos = { ...resolvedPositions, [created.entity.id]: spot };
      const nextEdges = fromId ? addUniqueEdge(manualEdges, fromId, created.entity.id, 'linked') : manualEdges;
      setPositions(nextPos);
      setManualEdges(nextEdges);
      setSelectedIds([created.entity.id]);
      scheduleSave({ positions: nextPos, manualEdges: nextEdges });
      pushNotification(`Добавлена карточка ${created.entity.kind}: ${created.entity.value}`, 'success', 2800);
      setNewValue('');
      setAddTargetPos(null);
      setConnectNewFromId(null);
      setAddModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['graph', investigation.id] });
      queryClient.invalidateQueries({ queryKey: ['case-entities', investigation.id] });
      queryClient.invalidateQueries({ queryKey: ['timeline', investigation.id] });
    },
  });

  const uploadMut = useMutation({
    mutationFn: (file: File) => api.uploadEvidence(investigation.id, file),
    onSuccess: () => {
      setUploadFile(null);
      queryClient.invalidateQueries({ queryKey: ['evidence', investigation.id] });
      queryClient.invalidateQueries({ queryKey: ['timeline', investigation.id] });
      showToast('Файл загружен и отправлен на анализ');
    },
  });

  const pluralRu = (n: number, one: string, few: string, many: string) => {
    const abs = Math.abs(n) % 100;
    const mod10 = abs % 10;
    if (abs > 10 && abs < 20) return many;
    if (mod10 === 1) return one;
    if (mod10 >= 2 && mod10 <= 4) return few;
    return many;
  };

  const triggerEnrich = useCallback(async (entityIds: string[], specificProviders?: string[]) => {
    const valid = entityIds.filter((id) => graph.nodes.some((n) => n.id === id));
    if (valid.length === 0) return;
    setEnrichingIds((prev) => {
      const next = { ...prev };
      valid.forEach((id) => { next[id] = true; });
      return next;
    });

    // Snapshot counts before enrichment to report exact delta
    const beforeResMap = new Map<string, string>();
    for (const n of graph.nodes) {
      for (const r of n.results ?? []) {
        beforeResMap.set(r.id, r.fetchedAt ?? '');
      }
    }
    const beforeNodeIds = new Set(graph.nodes.map((n) => n.id));
    const beforeEdgeCount = graph.edges.length;

    const label = specificProviders?.length ? specificProviders.join(', ') : `все провайдеры (${valid.length})`;
    const loadingId = pushNotification(`Проверка: ${label}…`, 'loading', 0);
    try {
      const jobs = await Promise.all(
        valid.map((id) => api.enrich(id, specificProviders).catch(() => null)),
      );
      const jobIds = jobs.map((j) => j?.jobId).filter((v): v is string => Boolean(v));

      // Poll real BullMQ job completion up to 28s
      const pending = new Set(jobIds);
      let anyFailed = false;
      for (let attempt = 0; attempt < 30 && pending.size > 0; attempt++) {
        await new Promise((r) => setTimeout(r, 900));
        await Promise.all(
          Array.from(pending).map(async (jid) => {
            try {
              const st = await api.enrichmentStatus(jid);
              if (st.state === 'completed') pending.delete(jid);
              else if (st.state === 'failed') {
                pending.delete(jid);
                anyFailed = true;
              }
            } catch {
              pending.delete(jid);
            }
          }),
        );
      }

      // Fetch fresh graph to compute exact discovered records, fields, nodes & edges
      let fresh: InvestigationGraph | null = null;
      try {
        fresh = await api.graph(investigation.id);
        queryClient.setQueryData(['graph', investigation.id], fresh);
      } catch {
        // fallback to standard invalidation
      }
      onRefresh();
      dismissNotification(loadingId);

      if (fresh) {
        const touchedResults: ProviderResult[] = [];
        for (const n of fresh.nodes) {
          for (const r of n.results ?? []) {
            const prevTs = beforeResMap.get(r.id);
            if (prevTs === undefined || (r.fetchedAt && r.fetchedAt !== prevTs)) {
              touchedResults.push(r);
            }
          }
        }
        const okResults = touchedResults.filter((r) => {
          if (r.status !== 'OK') return false;
          const d = (r.data ?? {}) as Record<string, unknown>;
          if (d.found === false || d.foundCount === 0 || d.totalFound === 0 || d.listedCount === 0) return false;
          return flattenEntries(d).length > 0;
        });
        const totalFields = okResults.reduce((sum, r) => sum + flattenEntries(r.data).length, 0);
        const newNodesCount = fresh.nodes.filter((n) => !beforeNodeIds.has(n.id)).length;
        const newEdgesCount = Math.max(0, fresh.edges.length - beforeEdgeCount);

        if (okResults.length === 0 && newNodesCount === 0) {
          pushNotification(
            anyFailed
              ? `«${label}»: завершено с ошибками, данных не найдено (0)`
              : `«${label}»: ничего не найдено (0 записей)`,
            anyFailed ? 'error' : 'info',
            4500,
          );
        } else {
          const parts: string[] = [];
          if (okResults.length > 0) {
            parts.push(`найдено ${okResults.length} ${pluralRu(okResults.length, 'запись', 'записи', 'записей')} (${totalFields} ${pluralRu(totalFields, 'поле', 'поля', 'полей')})`);
          }
          if (newNodesCount > 0) {
            parts.push(`+${newNodesCount} ${pluralRu(newNodesCount, 'карточка', 'карточки', 'карточек')}`);
          }
          if (newEdgesCount > 0) {
            parts.push(`+${newEdgesCount} ${pluralRu(newEdgesCount, 'связь', 'связи', 'связей')}`);
          }
          pushNotification(
            `«${label}»: ${parts.join(', ')}`,
            anyFailed ? 'info' : 'success',
            4800,
          );
        }
      } else {
        pushNotification(
          anyFailed
            ? `Проверка (${label}) завершена с предупреждениями`
            : `Готово: ${label} — результаты обновлены на доске`,
          anyFailed ? 'error' : 'success',
          3800,
        );
      }
    } catch {
      dismissNotification(loadingId);
      pushNotification(`Ошибка запуска проверки (${label})`, 'error', 4000);
    } finally {
      setEnrichingIds((prev) => {
        const next = { ...prev };
        valid.forEach((id) => { next[id] = false; });
        return next;
      });
    }
  }, [graph.nodes, graph.edges.length, investigation.id, queryClient, onRefresh, pushNotification, dismissNotification]);

  const setConfidenceForCards = useCallback((ids: string[], level: number) => {
    if (ids.length === 0) return;
    pushHistory();
    const next = { ...cardConfidence };
    for (const id of ids) next[id] = level;
    setCardConfidence(next);
    void saveImmediately({ cardConfidence: next });
    showToast(`Уверенность: ${level}%`);
  }, [pushHistory, cardConfidence, saveImmediately, showToast]);

  const createCluster = useCallback((ids: string[], name: string, color: string) => {
    if (ids.length === 0) return;
    pushHistory();
    const cluster: BoardCluster = {
      id: `cl-${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim() || `Кластер ${clusters.length + 1}`,
      color,
      cardIds: Array.from(new Set(ids)),
    };
    const next = [...clusters, cluster];
    setClusters(next);
    void saveImmediately({ clusters: next });
    showToast(`Создан кластер «${cluster.name}»`);
  }, [pushHistory, clusters, saveImmediately, showToast]);

  const removeCluster = useCallback((clusterId: string) => {
    pushHistory();
    const next = clusters.filter((c) => c.id !== clusterId);
    setClusters(next);
    void saveImmediately({ clusters: next });
  }, [pushHistory, clusters, saveImmediately]);

  const addNoteCard = useCallback((nearId?: string, atPos?: { x: number; y: number }) => {
    pushHistory();
    const id = `note-${crypto.randomUUID().slice(0, 8)}`;
    const nearGeom = nearId ? geometries[nearId] : undefined;
    const rect = containerRef.current?.getBoundingClientRect();
    const desiredX = atPos ? atPos.x - 128 : nearGeom ? nearGeom.x + nearGeom.w + 90 : rect ? (rect.width / 2 - pan.x) / zoom - 128 : 320;
    const desiredY = atPos ? atPos.y - 30 : nearGeom ? nearGeom.y - 10 : rect ? (rect.height / 2 - pan.y) / zoom - 74 : 220;
    const { x, y } = atPos
      ? { x: desiredX, y: desiredY }
      : findFreeSpot({ x: desiredX, y: desiredY }, CARD_DIMS.note.w, CARD_DIMS.note.h, Object.values(geometries), 36, 4, 'vertical');
    const note: BoardNote = { id, title: 'Заметка', body: '', x, y };
    const nextNotes = [...notes, note];
    const nextPos = { ...resolvedPositions, [id]: { x, y } };
    const nextEdges = nearId ? addUniqueEdge(manualEdges, nearId, id, 'note') : manualEdges;
    setNotes(nextNotes);
    setPositions(nextPos);
    setManualEdges(nextEdges);
    setSelectedIds([id]);
    scheduleSave({ notes: nextNotes, positions: nextPos, manualEdges: nextEdges });
  }, [pushHistory, geometries, resolvedPositions, pan, zoom, notes, manualEdges, scheduleSave]);

  const addMapCard = useCallback((nearId?: string, atPos?: { x: number; y: number }) => {
    pushHistory();
    const id = `umap-${crypto.randomUUID().slice(0, 8)}`;
    const nearGeom = nearId ? geometries[nearId] : undefined;
    const rect = containerRef.current?.getBoundingClientRect();
    const desiredX = atPos ? atPos.x - 150 : nearGeom ? nearGeom.x + nearGeom.w + 90 : rect ? (rect.width / 2 - pan.x) / zoom - 150 : 420;
    const desiredY = atPos ? atPos.y - 40 : nearGeom ? nearGeom.y : rect ? (rect.height / 2 - pan.y) / zoom - 91 : 260;
    const { x, y } = atPos
      ? { x: desiredX, y: desiredY }
      : findFreeSpot({ x: desiredX, y: desiredY }, CARD_DIMS.map.w, CARD_DIMS.map.h, Object.values(geometries), 38, 4, 'vertical');
    const mapCard: BoardMapCard = { id, label: 'Amsterdam, Netherlands', lat: 52.3676, lon: 4.9041, x, y, sourceNodeId: nearId };
    const nextMaps = [...maps, mapCard];
    const nextPos = { ...resolvedPositions, [id]: { x, y } };
    setMaps(nextMaps);
    setPositions(nextPos);
    setSelectedIds([id]);
    scheduleSave({ maps: nextMaps, positions: nextPos });
  }, [pushHistory, geometries, resolvedPositions, pan, zoom, maps, scheduleSave]);

  const setColorForCards = useCallback((ids: string[], colorId: string) => {
    if (ids.length === 0) return;
    pushHistory();
    const nextColors = { ...cardColors };
    for (const id of ids) {
      if (colorId === 'none') delete nextColors[id];
      else nextColors[id] = colorId;
    }
    setCardColors(nextColors);
    scheduleSave({ cardColors: nextColors });
  }, [pushHistory, cardColors, scheduleSave]);

  const removeCards = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    pushHistory();
    const idSet = new Set(ids);
    const nextNotes = notes.filter((n) => !idSet.has(n.id));
    const nextMaps = maps.filter((m) => !idSet.has(m.id));
    const nextEdges = manualEdges.filter((e) => !idSet.has(e.source) && !idSet.has(e.target));
    const entityIdsToDetach = ids.filter((id) => graph.nodes.some((n) => n.id === id));
    const toHide = ids.filter((id) => !id.startsWith('note-') && !id.startsWith('umap-'));
    const nextHidden = Array.from(new Set([...hiddenIds, ...toHide]));
    setNotes(nextNotes);
    setMaps(nextMaps);
    setManualEdges(nextEdges);
    setHiddenIds(nextHidden);
    setSelectedIds([]);
    void saveImmediately({ notes: nextNotes, maps: nextMaps, manualEdges: nextEdges, hiddenIds: nextHidden });
    if (entityIdsToDetach.length > 0) {
      void Promise.all(entityIdsToDetach.map((eid) => api.detachEntity(investigation.id, eid).catch(() => null))).then(() => {
        queryClient.invalidateQueries({ queryKey: ['graph', investigation.id] });
        queryClient.invalidateQueries({ queryKey: ['investigations'] });
      });
    }
  }, [pushHistory, notes, maps, manualEdges, hiddenIds, graph.nodes, saveImmediately, investigation.id, queryClient]);

  const removeManualEdge = useCallback((edgeId: string) => {
    pushHistory();
    const nextEdges = manualEdges.filter((e) => (e.id || `m-${e.source}-${e.target}`) !== edgeId);
    setManualEdges(nextEdges);
    setSelectedEdgeId(null);
    scheduleSave({ manualEdges: nextEdges });
  }, [pushHistory, manualEdges, scheduleSave]);

  const duplicateSelectedNotes = useCallback(() => {
    const targetNotes = notes.filter((n) => selectedSet.has(n.id));
    if (targetNotes.length === 0) return;
    pushHistory();
    const createdNotes: BoardNote[] = [];
    const nextPos = { ...resolvedPositions };
    for (const n of targetNotes) {
      const id = `note-${crypto.randomUUID().slice(0, 8)}`;
      const cur = resolvedPositions[n.id] ?? { x: n.x, y: n.y };
      createdNotes.push({ ...n, id, x: cur.x + 36, y: cur.y + 36 });
      nextPos[id] = { x: cur.x + 36, y: cur.y + 36 };
    }
    const nextNotes = [...notes, ...createdNotes];
    setNotes(nextNotes);
    setPositions(nextPos);
    setSelectedIds(createdNotes.map((n) => n.id));
    scheduleSave({ notes: nextNotes, positions: nextPos });
    showToast('Дублировано');
  }, [notes, selectedSet, pushHistory, resolvedPositions, scheduleSave, showToast]);

  const pasteFromClipboard = useCallback(async (atPos?: { x: number; y: number }) => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return;
      const detected = detectEntityKind(text);
      if (detected) {
        addEntityMut.mutate({ value: text, kind: detected, pos: atPos, fromId: primarySelectedId });
        showToast(`Вставлен ${detected}: ${text}`);
      } else {
        pushHistory();
        const id = `note-${crypto.randomUUID().slice(0, 8)}`;
        const rect = containerRef.current?.getBoundingClientRect();
        const x = atPos ? atPos.x : rect ? (rect.width / 2 - pan.x) / zoom - 128 : 300;
        const y = atPos ? atPos.y : rect ? (rect.height / 2 - pan.y) / zoom - 74 : 200;
        const note: BoardNote = { id, title: 'Из буфера', body: text, x, y };
        const nextNotes = [...notes, note];
        const nextPos = { ...resolvedPositions, [id]: { x, y } };
        setNotes(nextNotes);
        setPositions(nextPos);
        setSelectedIds([id]);
        scheduleSave({ notes: nextNotes, positions: nextPos });
        showToast('Вставлена заметка из буфера');
      }
    } catch {
      showToast('Нет доступа к буферу обмена');
    }
  }, [addEntityMut, primarySelectedId, pushHistory, pan, zoom, notes, resolvedPositions, scheduleSave, showToast]);

  const alignSelectedGrid = useCallback(() => {
    if (selectedIds.length < 2) return;
    pushHistory();
    const cards = selectedIds.map((id) => geometries[id]).filter(Boolean);
    const startX = Math.min(...cards.map((c) => c.x));
    const startY = Math.min(...cards.map((c) => c.y));
    const cols = Math.ceil(Math.sqrt(cards.length));
    const nextPos = { ...resolvedPositions };
    cards.forEach((c, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      nextPos[c.id] = { x: startX + col * (CARD_DIMS.result.w + 52), y: startY + row * (CARD_DIMS.result.h + 40) };
    });
    setPositions(nextPos);
    scheduleSave({ positions: nextPos });
    showToast('Выровнено по сетке');
  }, [selectedIds, geometries, pushHistory, resolvedPositions, scheduleSave, showToast]);

  const autoLayout = useCallback(() => {
    pushHistory();
    const nextPos = computeAutoLayout({
      nodes: graph.nodes,
      edges: graph.edges,
      resultCards,
      allMaps,
      notes,
      hiddenIds,
    });
    setPositions(nextPos);
    setPan({ x: 80, y: 60 });
    setZoom(0.92);
    scheduleSave({ positions: nextPos, pan: { x: 80, y: 60 }, zoom: 0.92 });
    showToast('Доска выровнена');
  }, [pushHistory, graph.nodes, graph.edges, hiddenIds, resultCards, allMaps, notes, scheduleSave, showToast]);

  const fitToView = useCallback((onlySelected = false) => {
    const cards = onlySelected && selectedIds.length > 0
      ? selectedIds.map((id) => geometries[id]).filter(Boolean)
      : Object.values(geometries);
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || cards.length === 0) {
      setZoom(1);
      setPan({ x: 140, y: 110 });
      return;
    }
    const minX = Math.min(...cards.map((c) => c.x));
    const minY = Math.min(...cards.map((c) => c.y));
    const maxX = Math.max(...cards.map((c) => c.x + c.w));
    const maxY = Math.max(...cards.map((c) => c.y + c.h));
    const w = Math.max(300, maxX - minX + 180);
    const h = Math.max(240, maxY - minY + 180);
    const nextZoom = Math.max(0.35, Math.min(1.15, Math.min(rect.width / w, rect.height / h)));
    const nextPan = {
      x: rect.width / 2 - ((minX + maxX) / 2) * nextZoom,
      y: rect.height / 2 - ((minY + maxY) / 2) * nextZoom,
    };
    setZoom(nextZoom);
    setPan(nextPan);
    scheduleSave({ zoom: nextZoom, pan: nextPan });
  }, [geometries, selectedIds, scheduleSave]);

  function copyText(id: string, text: string) {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    showToast('Скопировано');
    setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1400);
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify({ investigation, graph, notes, maps: allMaps, manualEdges, strokes }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `osint-board-${investigation.id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportSvg() {
    const cards = Object.values(geometries);
    if (cards.length === 0) return;
    const minX = Math.min(...cards.map((c) => c.x)) - 60;
    const minY = Math.min(...cards.map((c) => c.y)) - 60;
    const maxX = Math.max(...cards.map((c) => c.x + c.w)) + 60;
    const maxY = Math.max(...cards.map((c) => c.y + c.h)) + 60;
    const w = Math.max(400, maxX - minX);
    const h = Math.max(300, maxY - minY);
    const edgePaths = allEdges
      .map((edge) => {
        const a = geometries[edge.source];
        const b = geometries[edge.target];
        if (!a || !b) return '';
        const { x1, y1, x2, y2, axis } = bestAnchors(a, b);
        return `<path d="${bezierPath(x1, y1, x2, y2, axis)}" fill="none" stroke="#98aee2" stroke-opacity="0.55" stroke-width="1.6"/>`;
      })
      .join('');
    const cardRects = cards
      .map((c) => {
        const node = graph.nodes.find((n) => n.id === c.id);
        const label = (node?.label ?? notes.find((n) => n.id === c.id)?.title ?? c.id).replace(/[<>&"]/g, '');
        return `<g><rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="12" fill="#18181b" stroke="rgba(255,255,255,0.16)"/><text x="${c.x + 14}" y="${c.y + 36}" fill="#ececef" font-family="monospace" font-size="13">${label.slice(0, 28)}</text></g>`;
      })
      .join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${w} ${h}" width="${w}" height="${h}"><rect x="${minX}" y="${minY}" width="${w}" height="${h}" fill="#141416"/>${edgePaths}${cardRects}</svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `osint-board-${investigation.id.slice(0, 8)}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('SVG экспортирован');
  }

  async function saveBoardTitle() {
    const trimmed = titleDraft.trim();
    setEditingTitle(false);
    if (!trimmed || trimmed === investigation.title) return;
    try {
      await api.updateInvestigation(investigation.id, { title: trimmed });
      queryClient.invalidateQueries({ queryKey: ['investigation', investigation.id] });
      queryClient.invalidateQueries({ queryKey: ['investigations'] });
      showToast('Название доски обновлено');
    } catch {
      setTitleDraft(investigation.title);
    }
  }

  function updateManualEdgeLabel(edgeId: string, label: string) {
    pushHistory();
    const next = manualEdges.map((e) => ((e.id || `m-${e.source}-${e.target}`) === edgeId ? { ...e, relation: label.trim() || 'linked' } : e));
    setManualEdges(next);
    void saveImmediately({ manualEdges: next });
    setSelectedEdgeId(null);
    showToast('Подпись связи обновлена');
  }

  // Native non-passive wheel listener to prevent browser warning on zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    function handleWheel(e: WheelEvent) {
      if ((e.target as HTMLElement | null)?.closest('.wb-scroll')) return;
      e.preventDefault();
      const rect = el!.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.09 : 0.92;
      setZoom((prevZoom) => {
        const nextZoom = Math.max(0.25, Math.min(2.2, prevZoom * factor));
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        setPan((prevPan) => ({
          x: mx - ((mx - prevPan.x) / prevZoom) * nextZoom,
          y: my - ((my - prevPan.y) / prevZoom) * nextZoom,
        }));
        return nextZoom;
      });
    }
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);
  // Global keyboard shortcuts
  useEffect(() => {
    function isTyping(target: EventTarget | null): boolean {
      const el = target as HTMLElement | null;
      return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable));
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.code === 'Space' && !isTyping(e.target)) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }
      if (e.key === 'Escape') {
        setContextMenu(null);
        setDropSpawnMenu(null);
        setDragConnect(null);
        setConnectingFrom(null);
        setAddModalOpen(false);
        setSearchOpen(false);
        setIocModalOpen(false);
        setSnapshotsModalOpen(false);
        setExportModalOpen(false);
        setView3DOpen(false);
        setGlobalMapOpen(false);
        setBriefingOpen(false);
        setLayoutMenuOpen(false);
        setHighlightedPath(null);
        setSelectedIds([]);
        setSelectedEdgeId(null);
        setTool('select');
        return;
      }
      if (isTyping(e.target)) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); setSelectedIds(Object.keys(geometries)); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelectedNotes(); return; }
      if (mod && e.key.toLowerCase() === 'c' && selectedIds.length > 0) {
        const labels = selectedIds
          .map((id) => graph.nodes.find((n) => n.id === id)?.label ?? notes.find((n) => n.id === id)?.body)
          .filter(Boolean);
        if (labels.length > 0) {
          void navigator.clipboard?.writeText(labels.join('\n'));
          showToast(`Скопировано (${labels.length})`);
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') { e.preventDefault(); void pasteFromClipboard(); return; }
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen((v) => !v); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0) { e.preventDefault(); removeCards(selectedIds); }
        else if (selectedEdgeId) { e.preventDefault(); removeManualEdge(selectedEdgeId); }
        return;
      }
      if (e.key.toLowerCase() === 'v') setTool('select');
      else if (e.key.toLowerCase() === 'h') setTool('pan');
      else if (e.key.toLowerCase() === 'c') setTool('connect');
      else if (e.key.toLowerCase() === 'p') setTool('draw');
      else if (e.key.toLowerCase() === 'n') addNoteCard(primarySelectedId ?? undefined);
      else if (e.key.toLowerCase() === 'm') setShowMinimap((v) => !v);
      else if (e.key.toLowerCase() === 'f') fitToView(selectedIds.length > 0);
      else if (e.key === '=' || e.key === '+') setZoom((z) => Math.min(2.2, z * 1.15));
      else if (e.key === '-') setZoom((z) => Math.max(0.25, z * 0.85));
      else if (e.key === '0') { setZoom(1); setPan({ x: 140, y: 110 }); }
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.code === 'Space') setSpacePressed(false);
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [undo, redo, geometries, duplicateSelectedNotes, selectedIds, selectedEdgeId, primarySelectedId, graph.nodes, notes, pasteFromClipboard, removeCards, removeManualEdge, addNoteCard, fitToView, showToast]);

  const screenToWorld = useCallback((clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: (clientX - rect.left - pan.x) / zoom, y: (clientY - rect.top - pan.y) / zoom };
  }, [pan, zoom]);

  // Canvas pointer handlers
  function onCanvasPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    setContextMenu(null);
    setDropSpawnMenu(null);

    if (e.button === 1 || e.button === 2 || (e.button === 0 && effectiveTool === 'pan')) {
      if (e.button === 1) e.preventDefault();
      panDragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y, button: e.button, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (e.target !== e.currentTarget) return;

    const world = screenToWorld(e.clientX, e.clientY);

    if (e.button === 0 && effectiveTool === 'draw') {
      const stroke: BoardStroke = { id: `str-${Date.now()}`, color: penColor, width: 2.5, points: [[world.x, world.y]] };
      setActiveStroke(stroke);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (e.button === 0) {
      setConnectingFrom(null);
      setSelectedEdgeId(null);
      const additive = e.shiftKey;
      if (!additive) setSelectedIds([]);
      marqueeRef.current = { startX: world.x, startY: world.y, additive, baseSelection: additive ? selectedIds : [] };
      setMarquee({ x1: world.x, y1: world.y, x2: world.x, y2: world.y });
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  }

  function onCanvasPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const world = screenToWorld(e.clientX, e.clientY);
    setMouseWorld(world);

    if (dragConnect) {
      const hit = hitTestCard(geometries, world.x, world.y, dragConnect.sourceId);
      setDragConnect((prev) => (prev ? { ...prev, worldX: world.x, worldY: world.y, hoverTargetId: hit } : null));
      return;
    }

    if (panDragRef.current) {
      const dx = e.clientX - panDragRef.current.startX;
      const dy = e.clientY - panDragRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        panDragRef.current.moved = true;
        if (!isMoving) setIsMoving(true);
      }
      setPan({ x: panDragRef.current.origX + dx, y: panDragRef.current.origY + dy });
      return;
    }

    if (activeStroke) {
      setActiveStroke((prev) => (prev ? { ...prev, points: [...prev.points, [world.x, world.y]] } : null));
      return;
    }

    if (marqueeRef.current) {
      const { startX, startY, additive, baseSelection } = marqueeRef.current;
      const x1 = Math.min(startX, world.x);
      const y1 = Math.min(startY, world.y);
      const x2 = Math.max(startX, world.x);
      const y2 = Math.max(startY, world.y);
      setMarquee({ x1, y1, x2, y2 });
      const hits = Object.values(geometries)
        .filter((g) => rectsIntersect(x1, y1, x2, y2, g.x, g.y, g.x + g.w, g.y + g.h))
        .map((g) => g.id);
      setSelectedIds(additive ? Array.from(new Set([...baseSelection, ...hits])) : hits);
      return;
    }

    if (groupDragRef.current) {
      const { startX, startY, origins } = groupDragRef.current;
      const dx = (e.clientX - startX) / zoom;
      const dy = (e.clientY - startY) / zoom;
      if (Math.hypot(dx, dy) > 2) {
        groupDragRef.current.moved = true;
        if (!isMoving) setIsMoving(true);
      }
      setPositions((prev) => {
        const next = { ...prev };
        for (const [id, orig] of Object.entries(origins)) {
          next[id] = { x: orig.x + dx, y: orig.y + dy };
        }
        return next;
      });
    }
  }

  function onCanvasPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (isMoving) setIsMoving(false);
    if (dragConnect) {
      const { sourceId, hoverTargetId, worldX, worldY } = dragConnect;
      setDragConnect(null);
      if (hoverTargetId) {
        const nextEdges = addUniqueEdge(manualEdges, sourceId, hoverTargetId, 'linked');
        if (nextEdges.length === manualEdges.length) {
          showToast('Связь уже существует');
        } else {
          pushHistory();
          setManualEdges(nextEdges);
          void saveImmediately({ manualEdges: nextEdges });
          showToast('Карточки связаны');
        }
      } else {
        // Released on empty canvas -> open drop-spawn menu to create a new connected card right here!
        setDropSpawnMenu({
          sourceId,
          screenX: Math.min(e.clientX, window.innerWidth - 220),
          screenY: Math.min(e.clientY, window.innerHeight - 170),
          worldX,
          worldY,
        });
      }
      return;
    }

    if (panDragRef.current) {
      const wasMoved = panDragRef.current.moved;
      panDragRef.current = null;
      if (wasMoved) scheduleSave({ pan });
    }
    if (activeStroke) {
      const finished = activeStroke;
      setActiveStroke(null);
      if (finished.points.length >= 2) {
        pushHistory();
        const nextStrokes = [...strokes, finished];
        setStrokes(nextStrokes);
        void saveImmediately({ strokes: nextStrokes });
      }
    }
    if (marqueeRef.current) {
      marqueeRef.current = null;
      setMarquee(null);
    }
    if (groupDragRef.current) {
      const wasMoved = groupDragRef.current.moved;
      groupDragRef.current = null;
      if (wasMoved) scheduleSave({ positions });
    }
  }

  function onCanvasContextMenu(e: React.MouseEvent<HTMLDivElement>) {
    e.preventDefault();
    if (panDragRef.current?.moved) return;
    const world = screenToWorld(e.clientX, e.clientY);
    setDropSpawnMenu(null);
    setContextMenu({
      screenX: Math.min(e.clientX, window.innerWidth - 230),
      screenY: Math.min(e.clientY, window.innerHeight - 310),
      worldX: world.x,
      worldY: world.y,
      targetType: 'canvas',
    });
  }

  function onCanvasDoubleClick(e: React.MouseEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    const world = screenToWorld(e.clientX, e.clientY);
    setAddTargetPos(world);
    setConnectNewFromId(null);
    setAddModalOpen(true);
  }

  function startCardDrag(e: React.PointerEvent, id: string) {
    if (e.button === 2) return;
    if (effectiveTool === 'pan' || effectiveTool === 'draw') return;
    e.stopPropagation();
    setContextMenu(null);
    setDropSpawnMenu(null);
    setSelectedEdgeId(null);

    if (connectingFrom && connectingFrom !== id) {
      const nextEdges = addUniqueEdge(manualEdges, connectingFrom, id, 'linked');
      setConnectingFrom(null);
      setTool('select');
      if (nextEdges.length === manualEdges.length) {
        showToast('Связь уже существует');
      } else {
        pushHistory();
        setManualEdges(nextEdges);
        void saveImmediately({ manualEdges: nextEdges });
        showToast('Карточки связаны');
      }
      return;
    }

    if (effectiveTool === 'connect') {
      setConnectingFrom(id);
      setSelectedIds([id]);
      return;
    }

    let nextSelection: string[];
    if (e.shiftKey) {
      nextSelection = selectedSet.has(id) ? selectedIds.filter((s) => s !== id) : [...selectedIds, id];
      setSelectedIds(nextSelection);
      return;
    } else if (selectedSet.has(id)) {
      nextSelection = selectedIds;
    } else {
      nextSelection = [id];
      setSelectedIds(nextSelection);
    }

    pushHistory();
    const origins: Record<string, { x: number; y: number }> = {};
    for (const sid of nextSelection) {
      origins[sid] = resolvedPositions[sid] ?? { x: 100, y: 100 };
    }
    groupDragRef.current = { startX: e.clientX, startY: e.clientY, origins, moved: false };
  }

  function onCardContextMenu(e: React.MouseEvent, id: string) {
    e.preventDefault();
    e.stopPropagation();
    setDropSpawnMenu(null);
    setCtxConfidenceOpen(false);
    setCtxClusterOpen(false);
    setCtxQueriesOpen(false);
    setClusterNameDraft(`Кластер ${clusters.length + 1}`);
    if (!selectedSet.has(id)) setSelectedIds([id]);
    const world = screenToWorld(e.clientX, e.clientY);
    setContextMenu({
      screenX: Math.min(e.clientX, window.innerWidth - 280),
      screenY: Math.min(e.clientY, window.innerHeight - 480),
      worldX: world.x,
      worldY: world.y,
      targetType: 'card',
      targetId: id,
    });
  }

  function startHandleDrag(e: React.PointerEvent, id: string, side: HandleSide) {
    e.stopPropagation();
    e.preventDefault();
    setContextMenu(null);
    setDropSpawnMenu(null);
    setSelectedIds([id]);
    const world = screenToWorld(e.clientX, e.clientY);
    setDragConnect({ sourceId: id, side, worldX: world.x, worldY: world.y, hoverTargetId: null });
    containerRef.current?.setPointerCapture(e.pointerId);
  }

  async function handleFileIntelUpload(file: File, pos?: { x: number; y: number }) {
    if (file.size > 10 * 1024 * 1024) {
      showToast('Файл больше 10 МБ — выберите файл поменьше.');
      return;
    }
    const loadingId = pushNotification(`Анализ файла: ${file.name}…`, 'loading', 0);
    try {
      const report = await api.analyzeFileMetadata(investigation.id, file);
      const rawPos = pos ?? { x: Math.round((-pan.x + 360) / zoom), y: Math.round((-pan.y + 220) / zoom) };
      const basePos = pos ? rawPos : findFreeSpot(rawPos, CARD_DIMS.note.w, CARD_DIMS.note.h, Object.values(geometries), 36, 4, 'vertical');
      const noteId = `file-${Date.now()}`;
      const metaLines = Object.entries(report.metadata).map(([k, v]) => `${k}: ${v}`);
      const isImage = report.format === 'JPEG' || report.format === 'PNG';
      const bodyLines = [
        `Формат: ${report.format} · ${(report.sizeBytes / 1024).toFixed(1)} КБ`,
        `SHA-256: ${report.sha256}`,
        `MD5: ${report.md5}`,
        ...(metaLines.length ? ['', ...metaLines] : ['', 'EXIF/документ-метаданные не обнаружены']),
        ...(isImage
          ? [
            '',
            'Reverse Image Search Launchpad:',
            '• Google Lens: https://lens.google.com/',
            '• Yandex Images: https://yandex.ru/images/',
            '• TinEye: https://tineye.com/',
            '• Bing Visual: https://www.bing.com/visualsearch',
          ]
          : []),
      ];
      const newNote: BoardNote = {
        id: noteId,
        title: `Файл: ${report.filename}`,
        body: bodyLines.join('\n'),
        x: basePos.x,
        y: basePos.y,
        color: report.gps ? 'emerald' : 'slate',
      };
      pushHistory();
      const nextNotes = [...notes, newNote];
      const nextPositions = { ...positions, [noteId]: basePos };
      let nextMaps = maps;
      let nextEdges = manualEdges;

      if (report.gps) {
        const mapId = `map-exif-${Date.now()}`;
        const mapPos = { x: basePos.x + 320, y: basePos.y };
        nextMaps = [...maps, { id: mapId, label: `${report.filename} (GPS EXIF)`, lat: report.gps.lat, lon: report.gps.lng, x: mapPos.x, y: mapPos.y }];
        nextPositions[mapId] = mapPos;
        nextEdges = addUniqueEdge(manualEdges, noteId, mapId, 'gps_exif');
      }

      setNotes(nextNotes);
      setMaps(nextMaps);
      setManualEdges(nextEdges);
      setPositions(nextPositions);
      setSelectedIds([noteId]);
      void saveImmediately({ notes: nextNotes, maps: nextMaps, manualEdges: nextEdges, positions: nextPositions });
      onRefresh();
      dismissNotification(loadingId);
      if (report.gps) {
        pushNotification(
          `Файл «${report.filename}»: найдено ${metaLines.length} метаданных + GPS (${report.gps.lat.toFixed(4)}, ${report.gps.lng.toFixed(4)})`,
          'success',
          4500,
        );
      } else if (metaLines.length > 0) {
        pushNotification(
          `Файл «${report.filename}»: найдено ${metaLines.length} ${pluralRu(metaLines.length, 'поле', 'поля', 'полей')} метаданных`,
          'success',
          4000,
        );
      } else {
        pushNotification(`Файл «${report.filename}»: EXIF/метаданные не найдены (0), добавлены хеши`, 'info', 4000);
      }
    } catch (err) {
      dismissNotification(loadingId);
      pushNotification(`Ошибка анализа файла: ${(err as Error).message}`, 'error', 4000);
    }
  }

  async function runPivot(entityId: string) {
    setPivotBusyId(entityId);
    const beforeResCount = graph.nodes.reduce((s, n) => s + (n.results?.length ?? 0), 0);
    const beforeNodeCount = graph.nodes.length;
    const loadingId = pushNotification('Pivot Playbook: глубокий скан узла и связей…', 'loading', 0);
    try {
      const res = await api.runPivotPlaybook(investigation.id, entityId);
      await new Promise((r) => setTimeout(r, 3200));
      let fresh: InvestigationGraph | null = null;
      try {
        fresh = await api.graph(investigation.id);
        queryClient.setQueryData(['graph', investigation.id], fresh);
      } catch {
        // fallback
      }
      onRefresh();
      dismissNotification(loadingId);
      if (fresh) {
        const addedRes = Math.max(0, fresh.nodes.reduce((s, n) => s + (n.results?.length ?? 0), 0) - beforeResCount);
        const addedNodes = Math.max(0, fresh.nodes.length - beforeNodeCount);
        if (addedRes === 0 && addedNodes === 0) {
          pushNotification(`Pivot Playbook (${res.queuedCount} узлов): новых записей пока не найдено (0)`, 'info', 4200);
        } else {
          pushNotification(
            `Pivot Playbook: найдено +${addedRes} ${pluralRu(addedRes, 'запись', 'записи', 'записей')}, +${addedNodes} ${pluralRu(addedNodes, 'карточка', 'карточки', 'карточек')}`,
            'success',
            4500,
          );
        }
      } else {
        pushNotification(`Pivot Playbook: запущено обогащение для ${res.queuedCount} узлов`, 'success', 3800);
      }
      setTimeout(() => onRefresh(), 3500);
    } catch (err) {
      dismissNotification(loadingId);
      pushNotification(`Ошибка Pivot: ${(err as Error).message}`, 'error', 4000);
    } finally {
      setPivotBusyId(null);
    }
  }

  const centrality = useMemo(() => {
    const visibleIds = Object.keys(geometries);
    return computeDegreeCentrality(visibleIds, allEdges);
  }, [geometries, allEdges]);

  // 1-hop neighborhood set for Focus Mode (dims unrelated cards when a card is selected)
  const focusedNeighborhood = useMemo(() => {
    if (!focusMode || selectedIds.length === 0) return null;
    const set = new Set<string>(selectedIds);
    for (const e of allEdges) {
      if (selectedSet.has(e.source)) set.add(e.target);
      if (selectedSet.has(e.target)) set.add(e.source);
    }
    return set;
  }, [focusMode, selectedIds, selectedSet, allEdges]);

  const nodeMatchesKindFilter = useCallback(
    (node: { kind: EntityKind; riskScore?: number; findings?: unknown[] }) => {
      if (kindFilter === 'ALL') return true;
      if (kindFilter === 'RISK') return (node.riskScore ?? 0) > 0 || (node.findings?.length ?? 0) > 0;
      return node.kind === kindFilter;
    },
    [kindFilter],
  );

  const visibleEntityNodes = useMemo(
    () => graph.nodes.filter((n) => !hiddenIds.includes(n.id)),
    [graph.nodes, hiddenIds],
  );

  const filterCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: visibleEntityNodes.length,
      DOMAIN: 0,
      IP: 0,
      USERNAME: 0,
      CRYPTO_WALLET: 0,
      EMAIL: 0,
      RISK: 0,
    };
    for (const n of visibleEntityNodes) {
      if (n.kind in counts) counts[n.kind] += 1;
      if ((n.riskScore ?? 0) > 0 || (n.findings?.length ?? 0) > 0) counts.RISK += 1;
    }
    return counts;
  }, [visibleEntityNodes]);

  const matchingEntityIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const n of visibleEntityNodes) {
      if (nodeMatchesKindFilter(n)) set.add(n.id);
    }
    return set;
  }, [visibleEntityNodes, nodeMatchesKindFilter]);

  const isCardDimmed = useCallback(
    (id: string) => {
      if (focusedNeighborhood && !focusedNeighborhood.has(id)) return true;
      if (kindFilter === 'ALL') return false;
      if (matchingEntityIdSet.has(id)) return false;
      // Keep result cards bright if their parent entity matches the active filter
      const rc = resultCards.find((r) => r.id === id);
      if (rc) return !matchingEntityIdSet.has(rc.entityId);
      // Keep auto-map cards bright if their source entity or source result matches
      const mp = allMaps.find((m) => m.id === id);
      if (mp?.sourceNodeId) {
        if (matchingEntityIdSet.has(mp.sourceNodeId)) return false;
        const srcRc = resultCards.find((r) => r.id === mp.sourceNodeId);
        if (srcRc && matchingEntityIdSet.has(srcRc.entityId)) return false;
      }
      return true;
    },
    [focusedNeighborhood, kindFilter, matchingEntityIdSet, resultCards, allMaps],
  );

  function runShortestPathBetweenSelected() {
    if (selectedIds.length !== 2) return;
    const path = findShortestPath(allEdges, selectedIds[0], selectedIds[1]);
    if (!path) {
      setHighlightedPath(null);
      showToast('Путь между выбранными карточками не найден');
      return;
    }
    setHighlightedPath(path);
    showToast(`Кратчайший путь: ${path.edgeIds.length} переходов`);
  }

  function tidyBoard() {
    pushHistory();
    const nextPos = computeTidyLayout({
      nodes: graph.nodes,
      edges: graph.edges,
      resultCards,
      allMaps,
      notes,
      hiddenIds,
    });
    setPositions(nextPos);
    void saveImmediately({ positions: nextPos });
    setTimeout(() => fitToView(false), 60);
    const total = Object.keys(nextPos).length;
    pushNotification(`Доска приведена в порядок: расставлено ${total} ${pluralRu(total, 'карточка', 'карточки', 'карточек')}`, 'success', 3000);
  }

  function applyLayoutMode(mode: 'hierarchy' | 'radial' | 'cluster' | 'tidy') {
    if (mode === 'tidy') {
      tidyBoard();
      setLayoutMenuOpen(false);
      return;
    }
    pushHistory();
    const visibleIds = Object.keys(geometries);
    const allEdges = [...graph.edges, ...manualEdges];
    let nextPos: Record<string, { x: number; y: number }>;
    if (mode === 'radial') {
      nextPos = computeRadialLayout(visibleIds, allEdges, primarySelectedId ?? undefined);
      showToast('Радиальная раскладка применена');
    } else if (mode === 'cluster') {
      nextPos = computeClusterLayout(visibleIds, clusters);
      showToast('Раскладка по кластерам применена');
    } else {
      autoLayout();
      setLayoutMenuOpen(false);
      return;
    }
    setPositions((prev) => ({ ...prev, ...nextPos }));
    void saveImmediately({ positions: { ...positions, ...nextPos } });
    setLayoutMenuOpen(false);
  }

  function createNamedSnapshot() {
    const label = snapshotNameDraft.trim() || `Снимок #${savedSnapshots.length + 1}`;
    const snap: BoardSavedSnapshot = {
      id: `snap-${Date.now()}`,
      name: label,
      createdAt: new Date().toISOString(),
      nodeCount: Object.keys(geometries).length,
      edgeCount: graph.edges.length + manualEdges.length,
      state: { positions, notes, maps, manualEdges, hiddenIds, cardColors, cardConfidence, clusters, strokes },
    };
    const next = [snap, ...savedSnapshots].slice(0, 20);
    setSavedSnapshots(next);
    setSnapshotNameDraft('');
    void saveImmediately({ snapshots: next });
    showToast(`Снимок «${label}» сохранён`);
  }

  function restoreNamedSnapshot(snap: BoardSavedSnapshot) {
    pushHistory();
    applySnapshot(snap.state);
    setSnapshotsModalOpen(false);
    showToast(`Восстановлен снимок «${snap.name}»`);
  }

  function renderHandles(id: string) {
    return (
      <>
        <button onPointerDown={(e) => startHandleDrag(e, id, 'top')} title="Потяните, чтобы создать стрелку или новый блок" className="wb-anchor left-1/2 -translate-x-1/2" style={{ top: 'calc(var(--wb-anchor-off) * -1)' }} />
        <button onPointerDown={(e) => startHandleDrag(e, id, 'bottom')} title="Потяните, чтобы создать стрелку или новый блок" className="wb-anchor left-1/2 -translate-x-1/2" style={{ bottom: 'calc(var(--wb-anchor-off) * -1)' }} />
        <button onPointerDown={(e) => startHandleDrag(e, id, 'left')} title="Потяните, чтобы создать стрелку или новый блок" className="wb-anchor top-1/2 -translate-y-1/2" style={{ left: 'calc(var(--wb-anchor-off) * -1)' }} />
        <button onPointerDown={(e) => startHandleDrag(e, id, 'right')} title="Потяните, чтобы создать стрелку или новый блок" className="wb-anchor top-1/2 -translate-y-1/2" style={{ right: 'calc(var(--wb-anchor-off) * -1)' }} />
      </>
    );
  }

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return graph.nodes.filter((n) => n.label.toLowerCase().includes(q) || n.kind.toLowerCase().includes(q));
  }, [graph.nodes, searchQuery]);

  function focusCard(id: string) {
    const geom = geometries[id];
    const rect = containerRef.current?.getBoundingClientRect();
    if (!geom || !rect) return;
    const nextZoom = Math.max(zoom, 1);
    setZoom(nextZoom);
    setPan({ x: rect.width / 2 - (geom.x + geom.w / 2) * nextZoom, y: rect.height / 2 - (geom.y + geom.h / 2) * nextZoom });
    setSelectedIds([id]);
    setSearchOpen(false);
  }

  const accentBorder = (id: string) => ACCENT_COLORS.find((c) => c.id === cardColors[id])?.border ?? '';
  const selectedEntityNodes = useMemo(() => graph.nodes.filter((n) => selectedSet.has(n.id)), [graph.nodes, selectedSet]);
  const isDropHover = (id: string) => dragConnect?.hoverTargetId === id;

  return (
    <div className="relative h-screen w-full overflow-hidden bg-[#0a0a0c] select-none">
      {/* Top Slim Board Header */}
      <header className="pointer-events-none fixed left-0 right-0 top-0 z-30 flex h-12 items-center justify-between px-4 lg:pl-[260px]">
        <div className="pointer-events-auto flex items-center gap-1.5">
          <div className="liquid-glass flex items-center gap-0.5 rounded-full p-1">
            <button onClick={undo} disabled={past.length === 0} title="Отменить (Ctrl+Z)" className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-30">
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button onClick={redo} disabled={future.length === 0} title="Повторить (Ctrl+Shift+Z)" className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-30">
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
          {hiddenIds.length > 0 && (
            <button
              onClick={() => { pushHistory(); setHiddenIds([]); scheduleSave({ hiddenIds: [] }); }}
              className="liquid-glass rounded-full px-2.5 py-1 text-[11px] text-zinc-300 transition hover:text-white"
            >
              Показать скрытые ({hiddenIds.length})
            </button>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/[0.07] bg-[#141418]/80 px-4 py-1.5 backdrop-blur-xl">
          <span className="text-[11px] text-zinc-500">Доска:</span>
          {editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => void saveBoardTitle()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void saveBoardTitle();
                if (e.key === 'Escape') { setTitleDraft(investigation.title); setEditingTitle(false); }
              }}
              className="w-44 rounded bg-[#202024] px-2 py-0.5 text-xs font-semibold text-white outline-none ring-1 ring-[#6c8cd5]"
            />
          ) : (
            <button
              type="button"
              onClick={() => { setTitleDraft(investigation.title); setEditingTitle(true); }}
              title="Нажмите, чтобы переименовать доску"
              className="max-w-[240px] truncate text-xs font-semibold text-white transition hover:text-[#98aee2]"
            >
              {investigation.title}
            </button>
          )}
          <span className="h-3 w-px bg-white/10" />
          <span className="font-mono text-[10px] text-zinc-400">{graph.nodes.length} сущн.</span>
          {saveStatus === 'saving' && <span className="text-[10px] text-amber-300">· сохранение…</span>}
          {saveStatus === 'saved' && <span className="text-[10px] text-emerald-400">· сохранено</span>}
        </div>

        <div className="pointer-events-auto flex items-center gap-1">
          <button
            onClick={() => setIocModalOpen(true)}
            title="Извлечь индикаторы (IOC) из сырого текста или лога"
            className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-white/[0.07] hover:text-white"
          >
            IOC парсер
          </button>
          <button onClick={exportSvg} title="Экспорт схемы в SVG" className="rounded-lg px-2 py-1.5 font-mono text-[10px] text-zinc-400 transition hover:bg-white/[0.07] hover:text-white">
            SVG
          </button>
          <button onClick={exportJson} title="Экспорт JSON" className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/[0.07] hover:text-white">
            <Download className="h-4 w-4" />
          </button>
          <button
            onClick={() => setDrawerTab((t) => (t === 'evidence' ? 'none' : 'evidence'))}
            title="Файлы и улики"
            className={`rounded-lg p-2 transition ${drawerTab === 'evidence' ? 'bg-[#5b8def]/20 text-[#98aee2]' : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'}`}
          >
            <FileUp className="h-4 w-4" />
          </button>
          <button
            onClick={() => setDrawerTab((t) => (t === 'timeline' ? 'none' : 'timeline'))}
            title="Таймлайн"
            className={`rounded-lg p-2 transition ${drawerTab === 'timeline' ? 'bg-[#5b8def]/20 text-[#98aee2]' : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'}`}
          >
            <Clock className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Multi-select floating bulk action bar */}
      {selectedIds.length > 1 && (
        <div className="fixed top-14 left-1/2 z-30 -translate-x-1/2 lg:ml-[110px]">
          <div className="liquid-glass-pill flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-zinc-200">
            <Layers className="h-3.5 w-3.5 text-[#5b8def]" />
            <span className="font-medium">Выделено: {selectedIds.length}</span>
            <span className="mx-1 h-3.5 w-px bg-white/10" />
            {selectedEntityNodes.length > 0 && (
              <button
                onClick={() => triggerEnrich(selectedEntityNodes.map((n) => n.id))}
                className="flex items-center gap-1 rounded-full bg-[#5b8def]/25 px-2.5 py-1 text-[11px] font-medium text-[#bacaee] transition hover:bg-[#5b8def]/40 hover:text-white"
              >
                <Sparkles className="h-3 w-3" /> Проверить ({selectedEntityNodes.length})
              </button>
            )}
            <button onClick={alignSelectedGrid} className="rounded-full px-2.5 py-1 text-[11px] text-zinc-300 transition hover:bg-white/10 hover:text-white">
              Выровнять
            </button>
            <div className="flex items-center gap-1 px-1">
              {ACCENT_COLORS.map((c) => (
                <button
                  key={c.id}
                  title={c.label}
                  onClick={() => setColorForCards(selectedIds, c.id)}
                  className="h-3.5 w-3.5 rounded-full border border-white/25 transition hover:scale-125"
                  style={{ backgroundColor: c.dot }}
                />
              ))}
            </div>
            <button onClick={() => removeCards(selectedIds)} title="Скрыть / удалить (Del)" className="rounded-full p-1 text-zinc-400 transition hover:bg-red-500/20 hover:text-red-300">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Hidden file input for EXIF / PDF / Office OSINT */}
      <input
        ref={fileIntelInputRef}
        type="file"
        className="hidden"
        accept=".jpg,.jpeg,.png,.pdf,.docx,.xlsx,.pptx,image/jpeg,image/png,application/pdf"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFileIntelUpload(file, fileIntelTargetPos ?? undefined);
          e.target.value = '';
        }}
      />

      {/* Infinite Dot-Grid Canvas */}
      <div
        ref={containerRef}
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onCanvasPointerMove}
        onPointerUp={onCanvasPointerUp}
        onPointerCancel={onCanvasPointerUp}
        onContextMenu={onCanvasContextMenu}
        onDoubleClick={onCanvasDoubleClick}
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            if (!fileDragOver) setFileDragOver(true);
          }
        }}
        onDragLeave={() => setFileDragOver(false)}
        onDrop={(e) => {
          const file = e.dataTransfer?.files?.[0];
          setFileDragOver(false);
          if (file) {
            e.preventDefault();
            const world = screenToWorld(e.clientX, e.clientY);
            void handleFileIntelUpload(file, world);
          }
        }}
        className={`relative h-full w-full ${fileDragOver ? 'ring-2 ring-inset ring-[#6c8cd5]' : ''} ${isMoving ? 'wb-moving' : ''} ${effectiveTool === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : effectiveTool === 'connect' || connectingFrom || dragConnect || effectiveTool === 'draw'
              ? 'cursor-crosshair'
              : 'cursor-default'
          }`}
        style={{
          backgroundColor: '#141416',
          backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.09) 1px, transparent 1px)',
          backgroundSize: `${24 * zoom}px ${24 * zoom}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        {/* World-space container */}
        <div
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
          className="pointer-events-none absolute left-0 top-0 h-0 w-0"
        >
          {/* SVG Layer: Edges + Freehand Drawings + Marquee */}
          <svg className="pointer-events-none overflow-visible" style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1 }}>
            <defs>
              <marker id="wb-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="rgba(220,224,235,0.6)" />
              </marker>
              <marker id="wb-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#5b8def" />
              </marker>
              <marker id="wb-arrow-path" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#fbbf24" />
              </marker>
            </defs>

            {/* Freehand strokes */}
            {strokes.map((s) => (
              <path key={s.id} d={strokeToSvgPath(s.points)} fill="none" stroke={s.color} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />
            ))}
            {activeStroke && (
              <path d={strokeToSvgPath(activeStroke.points)} fill="none" stroke={activeStroke.color} strokeWidth={activeStroke.width} strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />
            )}

            {/* Bezier edges */}
            {allEdges.map((edge) => {
              const a = geometries[edge.source];
              const b = geometries[edge.target];
              if (!a || !b) return null;
              const { x1, y1, x2, y2, axis } = bestAnchors(a, b);
              const d = bezierPath(x1, y1, x2, y2, axis);
              const isPathEdge = Boolean(highlightedPath?.edgeIds.includes(edge.id));
              const isHighlighted = isPathEdge || selectedSet.has(edge.source) || selectedSet.has(edge.target) || selectedEdgeId === edge.id;
              const midX = (x1 + x2) / 2;
              const midY = (y1 + y2) / 2;
              return (
                <g key={edge.id}>
                  {edge.manual && (
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                      className="pointer-events-auto cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                        setEditingEdgeLabel(edge.label || 'linked');
                        setSelectedIds([]);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                        setContextMenu({
                          screenX: Math.min(e.clientX, window.innerWidth - 200),
                          screenY: Math.min(e.clientY, window.innerHeight - 120),
                          worldX: midX,
                          worldY: midY,
                          targetType: 'edge',
                          targetId: edge.id,
                        });
                      }}
                    />
                  )}
                  <path
                    d={d}
                    fill="none"
                    opacity={isCardDimmed(edge.source) && isCardDimmed(edge.target) ? 0.12 : isCardDimmed(edge.source) || isCardDimmed(edge.target) ? 0.28 : 1}
                    stroke={isPathEdge ? '#fbbf24' : isHighlighted ? '#5b8def' : 'rgba(220, 224, 235, 0.34)'}
                    strokeWidth={isPathEdge ? 2.6 : isHighlighted ? 2.1 : 1.45}
                    strokeDasharray={edge.manual ? '5 4' : undefined}
                    markerEnd={isPathEdge ? 'url(#wb-arrow-path)' : isHighlighted ? 'url(#wb-arrow-active)' : 'url(#wb-arrow)'}
                  />
                  {edge.label && (
                    <g transform={`translate(${midX}, ${midY})`}>
                      <rect
                        x={-(edge.label.length * 3.3 + 8)}
                        y={-10}
                        width={edge.label.length * 6.6 + 16}
                        height={18}
                        rx={6}
                        fill="#121216"
                        stroke={isHighlighted ? 'rgba(91,141,239,0.55)' : 'rgba(255,255,255,0.08)'}
                        strokeWidth={1}
                      />
                      <text
                        x={0}
                        y={2.5}
                        textAnchor="middle"
                        fill={isHighlighted ? '#bacaee' : 'rgba(180, 188, 208, 0.78)'}
                        fontSize="10"
                        fontFamily="ui-monospace, monospace"
                      >
                        {edge.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Live drag-from-handle Bezier arrow */}
            {dragConnect && geometries[dragConnect.sourceId] && (
              <path
                d={draftBezierFromHandle(
                  geometries[dragConnect.sourceId],
                  dragConnect.side,
                  dragConnect.worldX,
                  dragConnect.worldY,
                )}
                fill="none"
                stroke="#5b8def"
                strokeWidth="2.2"
                strokeDasharray="6 4"
                markerEnd="url(#wb-arrow-active)"
              />
            )}

            {/* Click-to-connect mode draft line */}
            {connectingFrom && !dragConnect && geometries[connectingFrom] && (
              <path
                d={bezierPath(
                  geometries[connectingFrom].x + geometries[connectingFrom].w,
                  geometries[connectingFrom].y + geometries[connectingFrom].h / 2,
                  mouseWorld.x,
                  mouseWorld.y,
                  'horizontal',
                )}
                fill="none"
                stroke="#5b8def"
                strokeWidth="2"
                strokeDasharray="6 4"
                markerEnd="url(#wb-arrow-active)"
              />
            )}

            {/* LMB Marquee selection box */}
            {marquee && (
              <rect
                x={marquee.x1}
                y={marquee.y1}
                width={Math.max(1, marquee.x2 - marquee.x1)}
                height={Math.max(1, marquee.y2 - marquee.y1)}
                fill="rgba(91, 141, 239, 0.14)"
                stroke="#5b8def"
                strokeWidth={1.2 / zoom}
                rx={4 / zoom}
              />
            )}
          </svg>

          {/* 0. Cluster Frames (drawn behind cards) */}
          {clusters.map((cluster) => {
            const members = cluster.cardIds.map((cid) => geometries[cid]).filter(Boolean);
            if (members.length === 0) return null;
            const pad = 26;
            const x = Math.min(...members.map((m) => m.x)) - pad;
            const y = Math.min(...members.map((m) => m.y)) - pad - 18;
            const maxX = Math.max(...members.map((m) => m.x + m.w)) + pad;
            const maxY = Math.max(...members.map((m) => m.y + m.h)) + pad;
            return (
              <div
                key={cluster.id}
                style={{
                  left: x,
                  top: y,
                  width: maxX - x,
                  height: maxY - y,
                  borderColor: `${cluster.color}66`,
                  backgroundColor: `${cluster.color}12`,
                }}
                className="pointer-events-none absolute rounded-2xl border border-dashed z-0"
              >
                <div
                  className="pointer-events-auto absolute -top-3.5 left-3 flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold text-white shadow"
                  style={{ backgroundColor: '#1c1c20', borderColor: `${cluster.color}88` }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: cluster.color }} />
                  <span>{cluster.name}</span>
                  <button
                    type="button"
                    onClick={() => removeCluster(cluster.id)}
                    title="Удалить кластер"
                    className="ml-0.5 text-zinc-400 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}

          {/* 1. Entity Cards */}
          {graph.nodes
            .filter((n) => !hiddenIds.includes(n.id))
            .map((node) => {
              const pos = resolvedPositions[node.id] ?? { x: 100, y: 100 };
              const selected = selectedSet.has(node.id);
              const showSingleToolbar = primarySelectedId === node.id;
              const Icon = kindIcon(node.kind);
              const isEnriching = Boolean(enrichingIds[node.id]);
              const isPivotBusy = pivotBusyId === node.id;
              const isPathNode = Boolean(highlightedPath?.nodeIds.includes(node.id));
              const isHub = hubMode && centrality.hubs.includes(node.id);
              const deg = centrality.degrees[node.id] ?? 0;
              const crossCases = correlationsMap[node.id] ?? [];

              return (
                <div
                  key={node.id}
                  onPointerDown={(e) => startCardDrag(e, node.id)}
                  onContextMenu={(e) => onCardContextMenu(e, node.id)}
                  style={{ left: pos.x, top: pos.y, width: 244 }}
                  className={`pointer-events-auto absolute rounded-xl px-3.5 py-2.5 cursor-move transition-opacity duration-200 ${isCardDimmed(node.id) ? 'opacity-20' : 'opacity-100'} ${accentBorder(node.id)} ${isPathNode
                      ? 'wb-card text-zinc-100 ring-2 ring-amber-400 shadow-[0_0_24px_rgba(251,191,36,0.3)] z-20'
                      : isHub
                        ? 'wb-card text-zinc-100 ring-2 ring-[#6c8cd5] shadow-[0_0_20px_rgba(108,140,213,0.3)] z-20'
                        : selected
                          ? 'bg-[#f4f5f8] text-[#111216] wb-card-selected z-20'
                          : isDropHover(node.id)
                            ? 'wb-card text-zinc-100 ring-2 ring-[#5b8def] z-20'
                            : 'wb-card text-zinc-100 z-10'
                    }`}
                >
                  {/* Floating Liquid Glass Contextual Pill Toolbar */}
                  {showSingleToolbar && (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      className="liquid-glass-pill absolute left-1/2 -translate-x-1/2 flex items-center gap-0.5 rounded-full px-2 py-1 text-zinc-200 whitespace-nowrap z-30"
                      style={{ top: -52 }}
                    >
                      <button
                        onClick={() => triggerEnrich([node.id])}
                        disabled={isEnriching}
                        title="Проверить через OSINT-провайдеры"
                        className="flex items-center gap-1.5 rounded-full bg-[#5b8def]/25 px-2.5 py-1 text-[11px] font-medium text-[#bacaee] transition hover:bg-[#5b8def]/40 hover:text-white"
                      >
                        {isEnriching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                        <span>Проверить</span>
                      </button>
                      <button
                        onClick={() => void runPivot(node.id)}
                        disabled={isPivotBusy}
                        title="Pivot Playbook: глубокий авто-скан узла и соседей"
                        className="flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-amber-300 transition hover:bg-amber-400/20"
                      >
                        {isPivotBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                        <span>Pivot</span>
                      </button>
                      <span className="mx-0.5 h-3.5 w-px bg-white/10" />
                      <button
                        onClick={() => { setConnectNewFromId(node.id); setAddTargetPos(null); setAddModalOpen(true); }}
                        title="Создать связанный индикатор"
                        className="rounded-full p-1.5 transition hover:bg-white/10 hover:text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => addNoteCard(node.id)} title="Добавить связанную заметку" className="rounded-full p-1.5 transition hover:bg-white/10 hover:text-white">
                        <StickyNote className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => setConnectingFrom(node.id)} title="Связать" className="rounded-full p-1.5 transition hover:bg-white/10 hover:text-white">
                        <Link2 className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => copyText(node.id, node.label)} title="Копировать" className="rounded-full p-1.5 transition hover:bg-white/10 hover:text-white">
                        {copiedId === node.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                      <Link href={`/entities/${node.id}`} title="Открыть досье" className="rounded-full p-1.5 transition hover:bg-white/10 hover:text-white">
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                      <button onClick={() => removeCards([node.id])} title="Скрыть с доски" className="rounded-full p-1.5 text-zinc-400 transition hover:bg-red-500/20 hover:text-red-300">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {selected && renderHandles(node.id)}

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Icon className={`h-3.5 w-3.5 ${selected ? 'text-[#3b66c4]' : 'text-[#98aee2]'}`} />
                      <span className={`font-mono text-[10px] font-semibold uppercase tracking-wider ${selected ? 'text-zinc-600' : 'text-zinc-400'}`}>
                        {node.kind}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {hubMode && deg > 0 && (
                        <span title={`Степень связности: ${deg}`} className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${isHub ? 'bg-[#6c8cd5]/30 text-[#bacaee]' : 'bg-white/10 text-zinc-400'}`}>
                          deg {deg}
                        </span>
                      )}
                      {crossCases.length > 0 && (
                        <Link
                          href={`/investigations/${crossCases[0].id}`}
                          onPointerDown={(e) => e.stopPropagation()}
                          title={`Пересечение в других досках: ${crossCases.map((c) => c.title).join(', ')}`}
                          className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300 hover:bg-amber-500/35"
                        >
                          +{crossCases.length} кейс
                        </Link>
                      )}
                      {isEnriching && <Loader2 className="h-3 w-3 animate-spin text-[#5b8def]" />}
                      {cardConfidence[node.id] !== undefined && (
                        <span
                          title={`Степень уверенности: ${cardConfidence[node.id]}%`}
                          className="rounded bg-[#6c8cd5]/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#98aee2]"
                        >
                          {cardConfidence[node.id]}%
                        </span>
                      )}
                      {(node.riskScore ?? 0) > 0 && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-300">
                          {node.riskScore?.toFixed(0)}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className={`mt-1 truncate font-mono text-[13px] font-semibold ${selected ? 'text-[#111216]' : 'text-white'}`} title={node.label}>
                    {node.label}
                  </p>
                </div>
              );
            })}

          {/* 2. Scrollable Dark Provider Result Cards (matching screenshot: SUCCESS, Structured/Raw JSON tabs, field count) */}
          {resultCards.map((rc) => {
            const pos = resolvedPositions[rc.id] ?? { x: 400, y: 100 };
            const selected = selectedSet.has(rc.id);
            const rows = flattenEntries(rc.result.data);
            const showRaw = Boolean(rawJsonCards[rc.id]);
            return (
              <div
                key={rc.id}
                onPointerDown={(e) => startCardDrag(e, rc.id)}
                onContextMenu={(e) => onCardContextMenu(e, rc.id)}
                style={{ left: pos.x, top: pos.y, width: 320 }}
                className={`pointer-events-auto absolute rounded-xl wb-card transition-opacity duration-200 ${isCardDimmed(rc.id) ? 'opacity-15' : 'opacity-100'} ${accentBorder(rc.id)} ${selected ? 'wb-card-selected z-20' : isDropHover(rc.id) ? 'ring-2 ring-[#6c8cd5] z-20' : 'z-10'
                  }`}
              >
                {selected && renderHandles(rc.id)}
                <div className="border-b border-white/[0.07] px-3 pt-2.5 pb-2 cursor-move">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11.5px] font-semibold text-zinc-100">{rc.result.provider}</span>
                    <div className="flex items-center gap-2">
                      <span className={`font-mono text-[9.5px] font-semibold uppercase tracking-wider ${rc.result.status === 'OK'
                          ? 'text-emerald-400'
                          : rc.result.status === 'ERROR'
                            ? 'text-rose-400'
                            : 'text-zinc-500'
                        }`}>
                        {rc.result.status === 'OK' ? 'SUCCESS' : rc.result.status}
                      </span>
                      <button onPointerDown={(e) => e.stopPropagation()} onClick={() => removeCards([rc.id])} className="rounded p-0.5 text-zinc-500 transition hover:bg-white/10 hover:text-zinc-200">
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-zinc-500 font-mono">
                    <span className="truncate">Target: {rc.entityValue} · {rc.result.durationMs}ms</span>
                  </div>
                  <div className="mt-2 flex items-center gap-3 text-[10px]" onPointerDown={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setRawJsonCards((p) => ({ ...p, [rc.id]: false }))}
                      className={`pb-0.5 transition ${!showRaw ? 'border-b border-zinc-200 text-zinc-100 font-medium' : 'text-zinc-500 hover:text-zinc-300'}`}
                    >
                      Structured
                    </button>
                    <button
                      type="button"
                      onClick={() => setRawJsonCards((p) => ({ ...p, [rc.id]: true }))}
                      className={`pb-0.5 transition ${showRaw ? 'border-b border-zinc-200 text-zinc-100 font-medium' : 'text-zinc-500 hover:text-zinc-300'}`}
                    >
                      Raw JSON
                    </button>
                  </div>
                </div>
                <div onPointerDown={(e) => e.stopPropagation()} className="wb-scroll max-h-[155px] overflow-y-auto px-3 py-2 text-[11px] select-text cursor-text">
                  {(() => {
                    const rawData = rc.result.data as Record<string, unknown> | undefined;
                    const shot = typeof rawData?.screenshot_url === 'string'
                      ? rawData.screenshot_url
                      : typeof rawData?.urlscan_screenshot === 'string'
                        ? rawData.urlscan_screenshot
                        : null;
                    const avatar = typeof rawData?.avatar_url === 'string' ? rawData.avatar_url : null;
                    if ((!shot && !avatar) || showRaw) return null;
                    return (
                      <div className="mb-2 space-y-1.5">
                        {avatar && (
                          <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 p-1.5">
                            <img src={avatar} alt={rc.entityValue} className="h-9 w-9 rounded-full object-cover border border-white/15" loading="lazy" />
                            <div className="min-w-0">
                              <div className="truncate text-[11px] font-medium text-white">{rc.entityValue}</div>
                              <div className="truncate font-mono text-[9.5px] text-zinc-400">Найден аватар профиля</div>
                            </div>
                          </div>
                        )}
                        {shot && (
                          <a href={shot} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-white/10 bg-black/40">
                            <img src={shot} alt={rc.entityValue} className="h-24 w-full object-cover object-top" loading="lazy" />
                          </a>
                        )}
                      </div>
                    );
                  })()}
                  {rc.result.error ? (
                    <p className="text-rose-300/90 font-mono text-[10px]">{rc.result.error}</p>
                  ) : showRaw ? (
                    <pre className="whitespace-pre-wrap break-all font-mono text-[10px] text-zinc-300">
                      {JSON.stringify(rc.result.data ?? {}, null, 2)}
                    </pre>
                  ) : rows.length === 0 ? (
                    <p className="text-zinc-500">Нет структурированных данных</p>
                  ) : (
                    <dl className="space-y-1.5">
                      {rows.map(([k, v], i) => (
                        <div key={`${k}-${i}`} className="border-b border-white/[0.04] pb-1 last:border-0">
                          <dt className="truncate font-mono text-[9.5px] text-zinc-500" title={k}>{k}</dt>
                          <dd className="mt-0.5 break-all font-mono text-[10.5px] text-zinc-200">
                            {/^https?:\/\/\S+$/i.test(v) ? (
                              <a href={v} target="_blank" rel="noopener noreferrer" className="text-[#98aee2] underline decoration-[#6c8cd5]/50 hover:text-white">
                                {v}
                              </a>
                            ) : (
                              v
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
                <div className="border-t border-white/[0.05] px-3 py-1 text-[10px] text-zinc-500 font-mono">
                  {rows.length} полей
                </div>
              </div>
            );
          })}

          {/* 3. Dark Geo Map Cards (2D / 3D toggle) */}
          {allMaps.map((m) => {
            const pos = resolvedPositions[m.id] ?? { x: 760, y: 180 };
            const selected = selectedSet.has(m.id);
            const isManualMap = maps.some((mm) => mm.id === m.id);
            return (
              <div
                key={m.id}
                onPointerDown={(e) => startCardDrag(e, m.id)}
                onContextMenu={(e) => onCardContextMenu(e, m.id)}
                style={{ left: pos.x, top: pos.y, width: 300 }}
                className={`pointer-events-auto absolute rounded-xl wb-card transition-opacity duration-200 ${isCardDimmed(m.id) ? 'opacity-15' : 'opacity-100'} ${accentBorder(m.id)} ${selected ? 'wb-card-selected z-20' : isDropHover(m.id) ? 'ring-2 ring-[#5b8def] z-20' : 'z-10'
                  }`}
              >
                {selected && renderHandles(m.id)}
                <GeoMapCard
                  map={m}
                  onCopyCoords={(text) => {
                    void navigator.clipboard?.writeText(text);
                    showToast(`Координаты скопированы: ${text}`);
                  }}
                  onUpdateLabel={
                    isManualMap
                      ? (nextLabel) => {
                        const nextMaps = maps.map((mm) => (mm.id === m.id ? { ...mm, label: nextLabel } : mm));
                        setMaps(nextMaps);
                        void saveImmediately({ maps: nextMaps });
                      }
                      : undefined
                  }
                  onRemove={() => removeCards([m.id])}
                />
              </div>
            );
          })}

          {/* 4. Editable Note Cards */}
          {notes.map((note) => {
            const pos = resolvedPositions[note.id] ?? { x: note.x, y: note.y };
            const selected = selectedSet.has(note.id);
            return (
              <div
                key={note.id}
                onPointerDown={(e) => startCardDrag(e, note.id)}
                onContextMenu={(e) => onCardContextMenu(e, note.id)}
                style={{ left: pos.x, top: pos.y, width: 256 }}
                className={`pointer-events-auto absolute rounded-xl wb-card transition-opacity duration-200 ${isCardDimmed(note.id) ? 'opacity-15' : 'opacity-100'} ${accentBorder(note.id)} ${selected ? 'wb-card-selected z-20' : isDropHover(note.id) ? 'ring-2 ring-[#5b8def] z-20' : 'z-10'
                  }`}
              >
                {selected && renderHandles(note.id)}
                <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-1.5 cursor-move">
                  <input
                    value={note.title}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const next = notes.map((n) => (n.id === note.id ? { ...n, title: e.target.value } : n));
                      setNotes(next);
                      scheduleSave({ notes: next });
                    }}
                    className="w-full bg-transparent text-xs font-semibold text-zinc-200 outline-none"
                  />
                  <button onPointerDown={(e) => e.stopPropagation()} onClick={() => removeCards([note.id])} className="rounded p-0.5 text-zinc-500 hover:bg-white/10 hover:text-white">
                    <X className="h-3 w-3" />
                  </button>
                </div>
                <textarea
                  value={note.body}
                  placeholder="Введите заметку расследования…"
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const next = notes.map((n) => (n.id === note.id ? { ...n, body: e.target.value } : n));
                    setNotes(next);
                    scheduleSave({ notes: next });
                  }}
                  rows={4}
                  className="wb-scroll w-full resize-none bg-transparent px-3 py-2 text-xs leading-relaxed text-zinc-300 outline-none placeholder:text-zinc-600 select-text"
                />
              </div>
            );
          })}
        </div>

        {/* Empty canvas prompt */}
        {graph.nodes.length === 0 && notes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="pointer-events-auto liquid-glass max-w-sm rounded-2xl p-6 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#5b8def]/15 text-[#98aee2]">
                <Sparkles className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-white">Пустая OSINT-доска</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                Двойной клик или ПКМ по доске — добавить индикатор или заметку. Потяните синюю точку на карточке — сразу создастся связанный блок.
              </p>
              <button
                onClick={() => { setConnectNewFromId(null); setAddTargetPos(null); setAddModalOpen(true); }}
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#5b8def] px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-[#5b8def]/25 transition hover:bg-[#6d9af5]"
              >
                <Plus className="h-4 w-4" /> Добавить индикатор
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Drop-Spawn Menu (appears when dragging a handle arrow onto empty canvas!) */}
      {dropSpawnMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: dropSpawnMenu.screenX, top: dropSpawnMenu.screenY }}
          className="liquid-glass-pill wb-radial-in fixed z-50 w-52 rounded-xl p-1.5 text-xs text-zinc-200"
        >
          <p className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
            Создать связанный блок
          </p>
          <button
            onClick={() => {
              setConnectNewFromId(dropSpawnMenu.sourceId);
              setAddTargetPos({ x: dropSpawnMenu.worldX, y: dropSpawnMenu.worldY });
              setDropSpawnMenu(null);
              setAddModalOpen(true);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 transition hover:bg-[#5b8def]/20 hover:text-white"
          >
            <Plus className="h-3.5 w-3.5 text-[#5b8def]" /> Новый индикатор
          </button>
          <button
            onClick={() => {
              addNoteCard(dropSpawnMenu.sourceId, { x: dropSpawnMenu.worldX, y: dropSpawnMenu.worldY });
              setDropSpawnMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 transition hover:bg-white/10"
          >
            <StickyNote className="h-3.5 w-3.5 text-zinc-400" /> Новая заметка
          </button>
          <button
            onClick={() => {
              addMapCard(dropSpawnMenu.sourceId, { x: dropSpawnMenu.worldX, y: dropSpawnMenu.worldY });
              setDropSpawnMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 transition hover:bg-white/10"
          >
            <MapPin className="h-3.5 w-3.5 text-zinc-400" /> Новая карта
          </button>
        </div>
      )}

      {/* RMB Liquid Glass Context Menu */}
      {contextMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: contextMenu.screenX, top: contextMenu.screenY }}
          className="liquid-glass-pill wb-select-pop fixed z-50 min-w-[230px] rounded-xl p-1.5 text-xs text-zinc-200"
        >
          {contextMenu.targetType === 'canvas' && (
            <>
              <button
                onClick={() => { setConnectNewFromId(null); setAddTargetPos({ x: contextMenu.worldX, y: contextMenu.worldY }); setAddModalOpen(true); setContextMenu(null); }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 transition hover:bg-white/10"
              >
                <span className="flex items-center gap-2"><Plus className="h-3.5 w-3.5 text-[#5b8def]" /> Добавить индикатор</span>
                <span className="text-[10px] text-zinc-500">2×ЛКМ</span>
              </button>
              <button
                onClick={() => { addNoteCard(undefined, { x: contextMenu.worldX, y: contextMenu.worldY }); setContextMenu(null); }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 transition hover:bg-white/10"
              >
                <span className="flex items-center gap-2"><StickyNote className="h-3.5 w-3.5 text-zinc-400" /> Новая заметка</span>
                <span className="text-[10px] text-zinc-500">N</span>
              </button>
              <button
                onClick={() => { addMapCard(undefined, { x: contextMenu.worldX, y: contextMenu.worldY }); setContextMenu(null); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 transition hover:bg-white/10"
              >
                <MapPin className="h-3.5 w-3.5 text-zinc-400" /> Добавить карту
              </button>
              <button
                onClick={() => { setIocModalOpen(true); setContextMenu(null); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 transition hover:bg-white/10"
              >
                <Database className="h-3.5 w-3.5 text-zinc-400" /> Извлечь IOC из текста…
              </button>
              <button
                onClick={() => { setFileIntelTargetPos({ x: contextMenu.worldX, y: contextMenu.worldY }); setContextMenu(null); fileIntelInputRef.current?.click(); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 transition hover:bg-white/10"
              >
                <FileText className="h-3.5 w-3.5 text-zinc-400" /> Метаданные файла (EXIF/PDF)…
              </button>
              <button
                onClick={() => { void pasteFromClipboard({ x: contextMenu.worldX, y: contextMenu.worldY }); setContextMenu(null); }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 transition hover:bg-white/10"
              >
                <span className="flex items-center gap-2"><ClipboardPaste className="h-3.5 w-3.5 text-zinc-400" /> Вставить из буфера</span>
                <span className="text-[10px] text-zinc-500">Ctrl+V</span>
              </button>
              <div className="my-1 h-px bg-white/10" />
              <button
                onClick={() => { setSelectedIds(Object.keys(geometries)); setContextMenu(null); }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 transition hover:bg-white/10"
              >
                <span className="flex items-center gap-2"><Layers className="h-3.5 w-3.5 text-zinc-400" /> Выделить всё</span>
                <span className="text-[10px] text-zinc-500">Ctrl+A</span>
              </button>
              <button
                onClick={() => { autoLayout(); setContextMenu(null); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 transition hover:bg-white/10"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-zinc-400" /> Авто-выравнивание
              </button>
              <button
                onClick={() => { fitToView(false); setContextMenu(null); }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 transition hover:bg-white/10"
              >
                <span className="flex items-center gap-2"><Maximize2 className="h-3.5 w-3.5 text-zinc-400" /> Поместить в экран</span>
                <span className="text-[10px] text-zinc-500">F</span>
              </button>
            </>
          )}

          {contextMenu.targetType === 'card' && contextMenu.targetId && (() => {
            const targetNode = graph.nodes.find((n) => n.id === contextMenu.targetId);
            const targetIds = selectedIds.length > 0 ? selectedIds : [contextMenu.targetId!];
            const compatibleProviders = targetNode
              ? providers.filter((p) => p.supports.includes(targetNode.kind))
              : [];
            return (
              <div className="w-[248px]">
                {selectedEntityNodes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => { void triggerEnrich(selectedEntityNodes.map((n) => n.id)); setContextMenu(null); }}
                    className="flex w-full items-center gap-2 rounded-lg bg-[#6c8cd5] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#7d9ce0]"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Проверить {selectedEntityNodes.length > 1 ? `(${selectedEntityNodes.length})` : ''}
                  </button>
                )}

                <div className="mt-1 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => { addNoteCard(contextMenu.targetId); setContextMenu(null); }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 transition hover:bg-[#27272c]"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-zinc-400" /> Комментарий на холсте
                  </button>
                  <button
                    type="button"
                    onClick={() => { setConnectNewFromId(contextMenu.targetId!); setAddTargetPos(null); setAddModalOpen(true); setContextMenu(null); }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 transition hover:bg-[#27272c]"
                  >
                    <Plus className="h-3.5 w-3.5 text-zinc-400" /> Создать связанный блок
                  </button>
                  <button
                    type="button"
                    onClick={() => { setConnectingFrom(contextMenu.targetId!); setContextMenu(null); }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 transition hover:bg-[#27272c]"
                  >
                    <Link2 className="h-3.5 w-3.5 text-zinc-400" /> Связать с карточкой…
                  </button>
                </div>

                <div className="my-1.5 h-px bg-white/[0.08]" />

                {/* Степень уверенности */}
                <button
                  type="button"
                  onClick={() => setCtxConfidenceOpen((v) => !v)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 transition hover:bg-[#27272c]"
                >
                  <span className="flex items-center gap-2.5">
                    <Signal className="h-3.5 w-3.5 text-zinc-400" /> Степень уверенности
                  </span>
                  <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition-transform ${ctxConfidenceOpen ? 'rotate-180' : ''}`} />
                </button>
                {ctxConfidenceOpen && (
                  <div className="mb-1.5 mt-1 space-y-0.5 rounded-lg bg-[#141416] p-1">
                    {CONFIDENCE_LEVELS.map((lvl) => (
                      <button
                        key={lvl.value}
                        type="button"
                        onClick={() => { setConfidenceForCards(targetIds, lvl.value); setContextMenu(null); }}
                        className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-[11px] transition hover:bg-[#27272c] ${lvl.color}`}
                      >
                        <span>{lvl.label}</span>
                        {cardConfidence[contextMenu.targetId!] === lvl.value && <Check className="h-3 w-3" />}
                      </button>
                    ))}
                  </div>
                )}

                {/* Сделать кластер */}
                <button
                  type="button"
                  onClick={() => setCtxClusterOpen((v) => !v)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 transition hover:bg-[#27272c]"
                >
                  <span className="flex items-center gap-2.5">
                    <Boxes className="h-3.5 w-3.5 text-zinc-400" /> Сделать кластер
                  </span>
                  <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition-transform ${ctxClusterOpen ? 'rotate-180' : ''}`} />
                </button>
                {ctxClusterOpen && (
                  <div className="mb-1.5 mt-1.5 space-y-2.5 rounded-xl border border-white/[0.08] bg-[#141416] p-2.5">
                    <input
                      value={clusterNameDraft}
                      onChange={(e) => setClusterNameDraft(e.target.value)}
                      placeholder="Кластер 1"
                      className="w-full rounded-lg border border-[#6c8cd5]/60 bg-[#1c1c20] px-2.5 py-1.5 text-xs text-white outline-none"
                    />
                    <div className="flex items-center justify-between gap-1">
                      {CLUSTER_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setClusterColorDraft(c)}
                          className={`h-5 w-5 rounded-full transition ${clusterColorDraft === c ? 'ring-2 ring-white ring-offset-1 ring-offset-[#141416] scale-110' : 'opacity-85 hover:opacity-100'}`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        createCluster(targetIds, clusterNameDraft, clusterColorDraft);
                        setContextMenu(null);
                      }}
                      className="w-full rounded-lg bg-[#6c8cd5] py-1.5 text-xs font-semibold text-white transition hover:bg-[#7d9ce0]"
                    >
                      Создать кластер
                    </button>
                  </div>
                )}

                {/* Найти по этим данным — targeted per-provider menu */}
                {targetNode && compatibleProviders.length > 0 && (
                  <>
                    <div className="my-1.5 h-px bg-white/[0.08]" />
                    <p className="px-2.5 py-1 text-[10.5px] text-zinc-500">
                      Найти по этим данным — {targetNode.kind}
                    </p>
                    <div className="space-y-0.5">
                      {compatibleProviders.map((prov) => (
                        <button
                          key={prov.name}
                          type="button"
                          disabled={!prov.enabled}
                          onClick={() => {
                            void triggerEnrich([targetNode.id], [prov.name]);
                            setContextMenu(null);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition hover:bg-[#27272c] disabled:opacity-45"
                        >
                          <span className="flex min-w-0 items-center gap-1.5 truncate text-zinc-200">
                            <ChevronRight className="h-3 w-3 shrink-0 text-zinc-500" />
                            <span className="truncate">{prov.displayName}</span>
                          </span>
                          {!prov.enabled && (
                            <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] text-amber-300">
                              нужен ключ
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {/* OSINT-запросы (Query Builder) */}
                {targetNode && (
                  <>
                    <div className="my-1.5 h-px bg-white/[0.08]" />
                    <button
                      type="button"
                      onClick={() => setCtxQueriesOpen((v) => !v)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 transition hover:bg-[#27272c]"
                    >
                      <span className="flex items-center gap-2.5">
                        <Search className="h-3.5 w-3.5 text-zinc-400" /> OSINT-запросы
                      </span>
                      <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition-transform ${ctxQueriesOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {ctxQueriesOpen && (
                      <div className="wb-scroll mb-1.5 mt-1 max-h-44 overflow-y-auto space-y-0.5 rounded-lg bg-[#141416] p-1">
                        {buildOsintQueries(targetNode.kind, targetNode.label).map((q) => (
                          <a
                            key={q.label}
                            href={q.url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => setContextMenu(null)}
                            className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[11px] text-zinc-300 transition hover:bg-[#27272c] hover:text-white"
                          >
                            <span className="truncate">{q.label}</span>
                            <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500" />
                          </a>
                        ))}
                      </div>
                    )}
                  </>
                )}

                <div className="my-1.5 h-px bg-white/[0.08]" />

                <div className="flex items-center justify-between gap-1 px-1">
                  {targetNode && (
                    <Link
                      href={`/entities/${targetNode.id}`}
                      onClick={() => setContextMenu(null)}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] text-zinc-300 transition hover:bg-[#27272c] hover:text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Досье
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => { removeCards(targetIds); setContextMenu(null); }}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] text-rose-300 transition hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Удалить
                  </button>
                </div>
              </div>
            );
          })()}

          {contextMenu.targetType === 'edge' && contextMenu.targetId && (
            <button
              onClick={() => { removeManualEdge(contextMenu.targetId!); setContextMenu(null); }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-red-300 transition hover:bg-red-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" /> Удалить связь
            </button>
          )}
        </div>
      )}

      {/* Right Floating Liquid Glass Mini-Toolbar */}
      <div className="fixed right-4 top-20 z-30 flex flex-col gap-2">
        <div className="liquid-glass-pill flex flex-col items-center gap-1 rounded-2xl p-1.5">
          <button onClick={() => fitToView(false)} title="Поместить всё в экран (F)" className="rounded-xl p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white">
            <Maximize2 className="h-4 w-4" />
          </button>
          <button onClick={() => setSearchOpen((v) => !v)} title="Поиск по доске (Ctrl+K)" className={`rounded-xl p-2 transition ${searchOpen ? 'bg-[#5b8def]/25 text-white' : 'text-zinc-400 hover:bg-white/10 hover:text-white'}`}>
            <Search className="h-4 w-4" />
          </button>
          <button onClick={() => setDrawerTab((t) => (t === 'timeline' ? 'none' : 'timeline'))} title="История / Таймлайн" className={`rounded-xl p-2 transition ${drawerTab === 'timeline' ? 'bg-[#5b8def]/25 text-white' : 'text-zinc-400 hover:bg-white/10 hover:text-white'}`}>
            <Clock className="h-4 w-4" />
          </button>
          <button onClick={() => setHubMode((v) => !v)} title="Аналитика: подсветка хабов (центральность)" className={`rounded-xl p-2 transition ${hubMode ? 'bg-[#5b8def]/25 text-white' : 'text-zinc-400 hover:bg-white/10 hover:text-white'}`}>
            <Network className="h-4 w-4" />
          </button>
          <button onClick={() => setFocusMode((v) => !v)} title="Режим фокуса (приглушать несвязанные карточки при выборе)" className={`rounded-xl p-2 transition ${focusMode ? 'bg-[#5b8def]/25 text-white' : 'text-zinc-400 hover:bg-white/10 hover:text-white'}`}>
            <Focus className="h-4 w-4" />
          </button>
          <button onClick={() => setBriefingOpen(true)} title="Сводка расследования и следующие шаги" className="rounded-xl p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white">
            <ClipboardList className="h-4 w-4" />
          </button>
          <button onClick={tidyBoard} title="Привести в порядок (выстроить все блоки последовательно)" className="rounded-xl p-2 text-[#98aee2] transition hover:bg-[#5b8def]/20 hover:text-white">
            <LayoutGrid className="h-4 w-4" />
          </button>
          <div className="relative">
            <button onClick={() => setLayoutMenuOpen((v) => !v)} title="Режимы раскладки графа" className={`rounded-xl p-2 transition ${layoutMenuOpen ? 'bg-[#5b8def]/25 text-white' : 'text-zinc-400 hover:bg-white/10 hover:text-white'}`}>
              <Compass className="h-4 w-4" />
            </button>
            {layoutMenuOpen && (
              <div className="liquid-glass-pill absolute right-12 top-0 z-40 w-48 rounded-xl p-1.5 text-xs text-zinc-200">
                <button onClick={() => applyLayoutMode('tidy')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-[#98aee2] hover:bg-white/10">Привести в порядок</button>
                <button onClick={() => applyLayoutMode('hierarchy')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10">Иерархия (дерево)</button>
                <button onClick={() => applyLayoutMode('radial')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10">Радиальная</button>
                <button onClick={() => applyLayoutMode('cluster')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/10">По кластерам</button>
              </div>
            )}
          </div>
          <button onClick={() => setGlobalMapOpen(true)} title={`Общая гео-карта расследования (${allMaps.length})`} className="relative rounded-xl p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white">
            <MapIcon className="h-4 w-4" />
            {allMaps.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#6c8cd5] px-1 font-mono text-[9px] font-bold text-white">
                {allMaps.length}
              </span>
            )}
          </button>
          <button onClick={() => setSnapshotsModalOpen((v) => !v)} title="Снимки / Версии доски" className={`rounded-xl p-2 transition ${snapshotsModalOpen ? 'bg-[#5b8def]/25 text-white' : 'text-zinc-400 hover:bg-white/10 hover:text-white'}`}>
            <History className="h-4 w-4" />
          </button>
          <button onClick={() => setView3DOpen(true)} title="3D Граф связей" className="rounded-xl p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white">
            <Box className="h-4 w-4" />
          </button>
          <button onClick={() => setExportModalOpen(true)} title="Экспорт отчёта (Markdown / PDF / STIX 2.1)" className="rounded-xl p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white">
            <FileDown className="h-4 w-4" />
          </button>
        </div>
        {livePeers > 1 && (
          <div title="Активных вкладок / участников на доске" className="liquid-glass-pill flex items-center justify-center gap-1 rounded-full px-2 py-1 font-mono text-[10px] text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            {livePeers}
          </div>
        )}

        {/* Shortest path pill when 2 cards selected or path active */}
        {(selectedIds.length === 2 || highlightedPath) && (
          <div className="liquid-glass-pill flex flex-col items-center gap-1 rounded-2xl p-1.5">
            {selectedIds.length === 2 && (
              <button onClick={runShortestPathBetweenSelected} title="Найти кратчайший путь между 2 выделенными карточками" className="rounded-xl p-2 text-amber-300 transition hover:bg-amber-400/20">
                <GitBranch className="h-4 w-4" />
              </button>
            )}
            {highlightedPath && (
              <button onClick={() => setHighlightedPath(null)} title="Сбросить подсветку пути" className="rounded-xl p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        <div className="liquid-glass-pill flex flex-col items-center gap-1 rounded-2xl p-1.5">
          <button onClick={() => setZoom((z) => Math.min(2.2, z * 1.15))} title="Приблизить (+)" className="rounded-xl p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white">
            <ZoomIn className="h-4 w-4" />
          </button>
          <button onClick={() => setZoom(1)} title="Сбросить масштаб (0)" className="font-mono text-[10px] text-zinc-400 hover:text-white">
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={() => setZoom((z) => Math.max(0.25, z * 0.85))} title="Отдалить (-)" className="rounded-xl p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white">
            <ZoomOut className="h-4 w-4" />
          </button>
          <button onClick={onRefresh} title="Обновить данные доски" className="rounded-xl p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Draw pen options pill */}
      {effectiveTool === 'draw' && (
        <div className="fixed bottom-20 left-1/2 z-30 -translate-x-1/2 lg:ml-[110px]">
          <div className="liquid-glass-pill flex items-center gap-2 rounded-full px-3 py-1.5">
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setPenColor(c)}
                className={`h-4 w-4 rounded-full transition ${penColor === c ? 'scale-125 ring-2 ring-white' : 'opacity-70 hover:opacity-100'}`}
                style={{ backgroundColor: c }}
              />
            ))}
            {strokes.length > 0 && (
              <>
                <span className="h-3.5 w-px bg-white/15" />
                <button
                  onClick={() => { pushHistory(); setStrokes([]); void saveImmediately({ strokes: [] }); showToast('Рисунки очищены'); }}
                  title="Очистить рисунки"
                  className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10 hover:text-white"
                >
                  <Eraser className="h-3.5 w-3.5" /> Очистить
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Bottom Centered Dock (exact icon set & order from reference screenshot) */}
      <div className="fixed bottom-5 left-1/2 z-30 -translate-x-1/2 lg:ml-[110px]">
        <div className="liquid-glass-pill flex items-center gap-1 rounded-full p-1.5">
          <button
            onClick={() => { setConnectNewFromId(primarySelectedId); setAddTargetPos(null); setAddModalOpen(true); }}
            title={primarySelectedId ? 'Добавить карточку и связать с выделенным блоком' : 'Добавить карточку (IP, домен, email...)'}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#2b3140] text-[#98aee2] transition hover:bg-[#353d50] hover:text-[#b6c6ea]"
          >
            <LayoutPanelLeft className="h-[17px] w-[17px]" strokeWidth={1.75} />
          </button>

          <span className="mx-0.5 h-5 w-px bg-white/10" />

          <button
            onClick={() => { setTool('select'); setConnectingFrom(null); }}
            title="Выбор и выделение рамкой (V)"
            className={`flex h-9 w-9 items-center justify-center rounded-full transition ${effectiveTool === 'select'
                ? 'bg-[#2b3140] text-[#98aee2]'
                : 'text-zinc-400 hover:bg-[#27272c] hover:text-zinc-200'
              }`}
          >
            <Pointer className="h-[17px] w-[17px]" strokeWidth={1.75} />
          </button>

          <button
            onClick={() => { setTool('pan'); setConnectingFrom(null); }}
            title="Перемещение полотна (H или Space)"
            className={`flex h-9 w-9 items-center justify-center rounded-full transition ${effectiveTool === 'pan'
                ? 'bg-[#2b3140] text-[#98aee2]'
                : 'text-zinc-400 hover:bg-[#27272c] hover:text-zinc-200'
              }`}
          >
            <Move className="h-[17px] w-[17px]" strokeWidth={1.75} />
          </button>

          <button
            onClick={() => addNoteCard(primarySelectedId ?? undefined)}
            title="Добавить текст / заметку (N)"
            className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 transition hover:bg-[#27272c] hover:text-zinc-200"
          >
            <Type className="h-[17px] w-[17px]" strokeWidth={1.75} />
          </button>

          <button
            onClick={() => setTool((t) => (t === 'connect' ? 'select' : 'connect'))}
            title="Соединить карточки стрелкой (C)"
            className={`flex h-9 w-9 items-center justify-center rounded-full transition ${effectiveTool === 'connect' || connectingFrom
                ? 'bg-[#2b3140] text-[#98aee2]'
                : 'text-zinc-400 hover:bg-[#27272c] hover:text-zinc-200'
              }`}
          >
            <Link2 className="h-[17px] w-[17px]" strokeWidth={1.75} />
          </button>

          <button
            onClick={() => setTool((t) => (t === 'draw' ? 'select' : 'draw'))}
            title="Рисование маркером (P)"
            className={`flex h-9 w-9 items-center justify-center rounded-full transition ${effectiveTool === 'draw'
                ? 'bg-[#2b3140] text-[#98aee2]'
                : 'text-zinc-400 hover:bg-[#27272c] hover:text-zinc-200'
              }`}
          >
            <Pencil className="h-[17px] w-[17px]" strokeWidth={1.75} />
          </button>

          <button
            onClick={() => addMapCard(primarySelectedId ?? undefined)}
            title="Добавить карту геолокации"
            className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 transition hover:bg-[#27272c] hover:text-zinc-200"
          >
            <MapIcon className="h-[17px] w-[17px]" strokeWidth={1.75} />
          </button>

          <span className="mx-0.5 h-5 w-px bg-white/10" />

          <button
            onClick={autoLayout}
            title="Авто-выравнивание доски"
            className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 transition hover:bg-[#27272c] hover:text-zinc-200"
          >
            <Sparkles className="h-[17px] w-[17px]" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Selected Manual Edge inline editor */}
      {selectedEdgeId && (
        <div className="fixed top-14 left-1/2 z-40 -translate-x-1/2 lg:ml-[110px]">
          <div className="liquid-glass-pill wb-select-pop flex items-center gap-2 rounded-full px-3 py-1.5 text-xs">
            <span className="text-zinc-400">Связь:</span>
            <input
              autoFocus
              value={editingEdgeLabel}
              onChange={(e) => setEditingEdgeLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') updateManualEdgeLabel(selectedEdgeId, editingEdgeLabel);
                if (e.key === 'Escape') setSelectedEdgeId(null);
              }}
              className="w-32 rounded-md bg-[#111113] px-2 py-0.5 font-mono text-xs text-white outline-none ring-1 ring-white/15 focus:ring-[#6c8cd5]"
            />
            <button
              type="button"
              onClick={() => updateManualEdgeLabel(selectedEdgeId, editingEdgeLabel)}
              className="rounded-full bg-[#6c8cd5] px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-[#7d9ce0]"
            >
              ОК
            </button>
            <button
              type="button"
              onClick={() => removeManualEdge(selectedEdgeId)}
              title="Удалить связь"
              className="rounded-full p-1 text-rose-400 hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Interactive Minimap (bottom-right, toggle with M) */}
      {showMinimap && Object.keys(geometries).length > 0 && (() => {
        const cards = Object.values(geometries);
        const minX = Math.min(...cards.map((c) => c.x)) - 120;
        const minY = Math.min(...cards.map((c) => c.y)) - 120;
        const maxX = Math.max(...cards.map((c) => c.x + c.w)) + 120;
        const maxY = Math.max(...cards.map((c) => c.y + c.h)) + 120;
        const bw = Math.max(600, maxX - minX);
        const bh = Math.max(400, maxY - minY);
        const mw = 176;
        const mh = 112;
        const scale = Math.min(mw / bw, mh / bh);
        const rect = containerRef.current?.getBoundingClientRect();
        const vx = rect ? (-pan.x / zoom - minX) * scale : 0;
        const vy = rect ? (-pan.y / zoom - minY) * scale : 0;
        const vw = rect ? (rect.width / zoom) * scale : 60;
        const vh = rect ? (rect.height / zoom) * scale : 40;
        return (
          <div
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const wx = (e.clientX - r.left) / scale + minX;
              const wy = (e.clientY - r.top) / scale + minY;
              const cr = containerRef.current?.getBoundingClientRect();
              if (cr) setPan({ x: cr.width / 2 - wx * zoom, y: cr.height / 2 - wy * zoom });
            }}
            title="Миникарта (клик — перейти, M — скрыть)"
            className="liquid-glass-pill fixed bottom-5 right-4 z-30 hidden cursor-pointer overflow-hidden rounded-xl p-1 sm:block"
            style={{ width: mw + 8, height: mh + 8 }}
          >
            <svg width={mw} height={mh} className="block rounded-lg bg-[#111113]/80">
              {cards.map((c) => (
                <rect
                  key={c.id}
                  x={(c.x - minX) * scale}
                  y={(c.y - minY) * scale}
                  width={Math.max(4, c.w * scale)}
                  height={Math.max(3, c.h * scale)}
                  rx={1.5}
                  fill={selectedSet.has(c.id) ? '#6c8cd5' : c.id.startsWith('res-') ? '#3f3f46' : '#71717a'}
                />
              ))}
              <rect
                x={vx}
                y={vy}
                width={Math.max(12, vw)}
                height={Math.max(8, vh)}
                fill="rgba(108, 140, 213, 0.12)"
                stroke="#6c8cd5"
                strokeWidth={1}
                rx={2}
              />
            </svg>
          </div>
        );
      })()}

      {/* Top-Left Compact Filter & Focus Bar */}
      <div className="fixed left-4 top-20 z-30 hidden lg:left-[256px] md:flex items-center gap-1 liquid-glass-pill rounded-full px-2 py-1 text-[11px]">
        {(
          [
            ['ALL', 'Все'],
            ['DOMAIN', 'Домены'],
            ['IP', 'IP'],
            ['USERNAME', 'Ники'],
            ['CRYPTO_WALLET', 'Крипто'],
            ['EMAIL', 'Email'],
            ['RISK', 'Риски'],
          ] as const
        ).map(([key, label]) => {
          const count = filterCounts[key] ?? 0;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setKindFilter(key);
                if (key !== 'ALL') {
                  pushNotification(
                    count > 0
                      ? `Фильтр «${label}»: найдено ${count} ${pluralRu(count, 'карточка', 'карточки', 'карточек')}`
                      : `Фильтр «${label}»: ничего не найдено (0)`,
                    count > 0 ? 'info' : 'error',
                    2400,
                  );
                }
              }}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 transition ${
                kindFilter === key ? 'bg-[#6c8cd5] text-white font-medium' : 'text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
              }`}
            >
              <span>{label}</span>
              {count > 0 && (
                <span className={`font-mono text-[9.5px] ${kindFilter === key ? 'text-white/90' : 'text-zinc-500'}`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Top-Center Push Notifications Stack */}
      {notifications.length > 0 && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-50 flex -translate-x-1/2 flex-col items-center gap-2">
          {notifications.map((n) => (
            <div
              key={n.id}
              className="pointer-events-auto liquid-glass-pill animate-fade-up flex items-center gap-2.5 rounded-full border border-white/10 px-3.5 py-2 text-xs text-zinc-100 shadow-[0_12px_32px_rgba(0,0,0,0.65)]"
            >
              {n.tone === 'loading' && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#6c8cd5]" />}
              {n.tone === 'success' && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
              {n.tone === 'error' && <X className="h-3.5 w-3.5 shrink-0 text-rose-400" />}
              {n.tone === 'info' && <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#98aee2]" />}
              <span className="max-w-xs truncate sm:max-w-md">{n.text}</span>
              <button
                type="button"
                onClick={() => dismissNotification(n.id)}
                className="ml-0.5 text-zinc-500 transition hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Command Palette & Quick Search (Ctrl+K) */}
      {searchOpen && (
        <div className="liquid-glass-pill fixed right-16 top-20 z-40 w-80 rounded-2xl p-3">
          <div className="flex items-center gap-2 border-b border-white/10 pb-2">
            <Search className="h-3.5 w-3.5 text-zinc-400" />
            <input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск карточек или команд (Ctrl+K)…"
              className="w-full bg-transparent text-xs text-white outline-none placeholder:text-zinc-500"
            />
            <button onClick={() => setSearchOpen(false)} className="text-zinc-500 hover:text-white"><X className="h-3.5 w-3.5" /></button>
          </div>
          {!searchQuery.trim() && (
            <div className="mt-2 space-y-0.5 border-b border-white/10 pb-2">
              <div className="px-2 pb-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">Быстрые команды</div>
              <button onClick={() => { setSearchOpen(false); setIocModalOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><Database className="h-3.5 w-3.5 text-[#6c8cd5]" /> Извлечь IOC из текста</button>
              <button onClick={() => { setSearchOpen(false); fileIntelInputRef.current?.click(); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><FileText className="h-3.5 w-3.5 text-[#6c8cd5]" /> Метаданные файла (EXIF/PDF)</button>
              <button onClick={() => { setSearchOpen(false); applyLayoutMode('radial'); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><Compass className="h-3.5 w-3.5 text-[#6c8cd5]" /> Радиальная раскладка</button>
              <button onClick={() => { setSearchOpen(false); setHubMode((v) => !v); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><Network className="h-3.5 w-3.5 text-[#6c8cd5]" /> Подсветка хабов центральности</button>
              <button onClick={() => { setSearchOpen(false); setSnapshotsModalOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><History className="h-3.5 w-3.5 text-[#6c8cd5]" /> Снимки / Версии доски</button>
              <button onClick={() => { setSearchOpen(false); tidyBoard(); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><LayoutGrid className="h-3.5 w-3.5 text-[#6c8cd5]" /> Привести в порядок</button>
              <button onClick={() => { setSearchOpen(false); setBriefingOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><ClipboardList className="h-3.5 w-3.5 text-[#6c8cd5]" /> Сводка расследования</button>
              <button onClick={() => { setSearchOpen(false); setFocusMode((v) => !v); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><Focus className="h-3.5 w-3.5 text-[#6c8cd5]" /> Режим фокуса ({focusMode ? 'ВКЛ' : 'ВЫКЛ'})</button>
              <button onClick={() => { setSearchOpen(false); setGlobalMapOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><MapIcon className="h-3.5 w-3.5 text-[#6c8cd5]" /> Общая гео-карта ({allMaps.length})</button>
              <button onClick={() => { setSearchOpen(false); setView3DOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><Box className="h-3.5 w-3.5 text-[#6c8cd5]" /> 3D Граф связей</button>
              <button onClick={() => { setSearchOpen(false); setExportModalOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"><FileDown className="h-3.5 w-3.5 text-[#6c8cd5]" /> Экспорт отчёта (MD / PDF / STIX)</button>
            </div>
          )}
          <div className="mt-2 max-h-52 overflow-y-auto wb-scroll space-y-1">
            {searchMatches.map((m) => (
              <button
                key={m.id}
                onClick={() => focusCard(m.id)}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs text-zinc-200 transition hover:bg-white/10"
              >
                <span className="truncate font-mono">{m.label}</span>
                <span className="ml-2 font-mono text-[10px] text-zinc-500">{m.kind}</span>
              </button>
            ))}
            {searchQuery && searchMatches.length === 0 && <p className="px-2 py-1 text-xs text-zinc-500">Ничего не найдено</p>}
          </div>
        </div>
      )}

      {/* IOC Text Extractor Modal */}
      {iocModalOpen && (() => {
        const extracted: ExtractedIoc[] = extractIocsFromText(iocRawText);
        async function spawnAll() {
          if (extracted.length === 0) return;
          setIocBusy(true);
          try {
            const nextPos = { ...resolvedPositions };
            const rect = containerRef.current?.getBoundingClientRect();
            const baseX = rect ? (rect.width / 2 - pan.x) / zoom - 260 : 200;
            const baseY = rect ? (rect.height / 2 - pan.y) / zoom - 120 : 160;
            for (let i = 0; i < extracted.length; i++) {
              const item = extracted[i];
              const created = await api.addEntity(investigation.id, { kind: item.kind, value: item.value }).catch(() => null);
              if (created) {
                nextPos[created.entity.id] = { x: baseX + (i % 3) * 280, y: baseY + Math.floor(i / 3) * 95 };
              }
            }
            setPositions(nextPos);
            void saveImmediately({ positions: nextPos });
            queryClient.invalidateQueries({ queryKey: ['graph', investigation.id] });
            queryClient.invalidateQueries({ queryKey: ['investigations'] });
            setIocRawText('');
            setIocModalOpen(false);
            showToast(`Добавлено индикаторов: ${extracted.length}`);
          } finally {
            setIocBusy(false);
          }
        }
        return (
          <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm" onClick={() => setIocModalOpen(false)}>
            <div className="liquid-glass-pill animate-scale-up w-full max-w-lg rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">IOC-экстрактор из текста</h2>
                <button onClick={() => setIocModalOpen(false)} className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Вставьте любой текст, отчёт или лог — автоматически выделим IP, домены, URL, email, хэши и BTC/ETH/TRON кошельки.
              </p>
              <textarea
                autoFocus
                rows={6}
                value={iocRawText}
                onChange={(e) => setIocRawText(e.target.value)}
                placeholder="Вставьте текст с индикаторами…"
                className="field wb-scroll mt-3 font-mono text-xs"
              />
              <div className="mt-3 max-h-36 overflow-y-auto wb-scroll rounded-xl border border-white/[0.07] bg-[#141416] p-2.5">
                {extracted.length === 0 ? (
                  <p className="text-xs text-zinc-500">Индикаторы пока не найдены</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {extracted.map((item) => (
                      <span key={`${item.kind}-${item.value}`} className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#202024] px-2 py-0.5 font-mono text-[10.5px] text-zinc-200">
                        <span className="text-[#98aee2]">{item.kind}</span>
                        <span className="max-w-[180px] truncate">{item.value}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button onClick={() => setIocModalOpen(false)} className="rounded-lg px-3.5 py-2 text-xs text-zinc-400 hover:bg-white/10 hover:text-white">
                  Отмена
                </button>
                <button
                  disabled={extracted.length === 0 || iocBusy}
                  onClick={() => void spawnAll()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6c8cd5] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#7d9ce0] disabled:opacity-45"
                >
                  {iocBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  Добавить на доску ({extracted.length})
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Quick Add Indicator Modal */}
      {addModalOpen && (
        <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={() => setAddModalOpen(false)}>
          <div className="liquid-glass-pill animate-scale-up w-full max-w-md rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                {connectNewFromId ? 'Добавить связанный индикатор' : 'Добавить индикатор на доску'}
              </h2>
              <button onClick={() => setAddModalOpen(false)} className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="field-label">Значение (IP, домен, email, URL, хэш…)</label>
                <input
                  autoFocus
                  value={newValue}
                  onChange={(e) => {
                    setNewValue(e.target.value);
                    const detected = detectEntityKind(e.target.value);
                    if (detected) setNewKind(detected);
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && newValue.trim()) addEntityMut.mutate(undefined); }}
                  placeholder="например, 92.119.112.22 или example.com"
                  className="field mt-1.5 font-mono"
                />
              </div>
              <div>
                <label className="field-label">Тип сущности</label>
                <GlassSelect
                  value={newKind}
                  onChange={(v) => setNewKind(v as EntityKind)}
                  options={ENTITY_KINDS.map((k) => ({ value: k, label: k }))}
                  className="mt-1.5"
                />
              </div>
              {connectNewFromId && (
                <label className="flex items-center gap-2 text-xs text-[#bacaee] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(connectNewFromId)}
                    onChange={(e) => { if (!e.target.checked) setConnectNewFromId(null); }}
                    className="rounded border-white/20 accent-[#5b8def]"
                  />
                  Провести стрелку от выделенного блока к новому
                </label>
              )}
              {addEntityMut.isError && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {addEntityMut.error instanceof Error ? addEntityMut.error.message : 'Ошибка добавления'}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button onClick={() => setAddModalOpen(false)} className="rounded-lg px-3.5 py-2 text-xs text-zinc-400 hover:bg-white/10 hover:text-white">
                  Отмена
                </button>
                <button
                  disabled={!newValue.trim() || addEntityMut.isPending}
                  onClick={() => addEntityMut.mutate(undefined)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#5b8def] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#6c9bf5] disabled:opacity-50"
                >
                  {addEntityMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  Добавить
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slide-over Drawer for Evidence & Timeline */}
      {drawerTab !== 'none' && (
        <aside className="liquid-glass-pill fixed right-4 top-16 bottom-20 z-40 flex w-[380px] max-w-[92vw] flex-col overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setDrawerTab('evidence')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${drawerTab === 'evidence' ? 'bg-white/12 text-white' : 'text-zinc-400 hover:text-white'}`}
              >
                Улики ({evidence.length})
              </button>
              <button
                onClick={() => setDrawerTab('timeline')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${drawerTab === 'timeline' ? 'bg-white/12 text-white' : 'text-zinc-400 hover:text-white'}`}
              >
                Таймлайн ({timeline.length})
              </button>
            </div>
            <button onClick={() => setDrawerTab('none')} className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="wb-scroll flex-1 overflow-y-auto p-4">
            {drawerTab === 'evidence' ? (
              <div className="space-y-4">
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-5 text-center transition hover:border-[#5b8def]/60 hover:bg-[#5b8def]/5">
                  <FileUp className="h-5 w-5 text-[#98aee2]" />
                  <span className="mt-2 text-xs font-medium text-zinc-200">Загрузить файл (PDF, фото, документ)</span>
                  <span className="mt-0.5 text-[11px] text-zinc-500">Автоматический расчёт SHA-256 и EXIF/метаданных</span>
                  <input type="file" className="sr-only" onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)} />
                </label>

                {uploadFile && (
                  <div className="flex items-center justify-between rounded-xl border border-[#5b8def]/40 bg-[#5b8def]/10 p-3">
                    <span className="truncate text-xs text-white">{uploadFile.name}</span>
                    <button disabled={uploadMut.isPending} onClick={() => uploadMut.mutate(uploadFile)} className="rounded-lg bg-[#5b8def] px-3 py-1 text-xs font-semibold text-white">
                      {uploadMut.isPending ? 'Анализ…' : 'Загрузить'}
                    </button>
                  </div>
                )}

                <div className="space-y-2.5">
                  {evidence.map((ev) => (
                    <article key={ev.id} className="rounded-xl border border-white/[0.08] bg-black/25 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-xs font-medium text-zinc-100">{ev.title}</p>
                        <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300">
                          {ev.analysis?.status || 'QUEUED'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-500">{ev.analysis?.detectedMime || ev.mimeType}</p>
                      {(ev.analysis?.sha256 || ev.sha256) && (
                        <p className="mt-2 truncate font-mono text-[10px] text-[#98aee2]">
                          SHA-256: {ev.analysis?.sha256 || ev.sha256}
                        </p>
                      )}
                    </article>
                  ))}
                  {evidence.length === 0 && <p className="text-xs text-zinc-500">Улик пока нет.</p>}
                </div>
              </div>
            ) : (
              <CaseTimeline events={timeline} loading={timelineLoading} error={timelineError} />
            )}
          </div>
        </aside>
      )}

      {/* Board Snapshots / Versions Modal */}
      {snapshotsModalOpen && (
        <div onClick={() => setSnapshotsModalOpen(false)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div onClick={(e) => e.stopPropagation()} className="liquid-glass-pill w-full max-w-md rounded-2xl p-5 text-zinc-200">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#6c8cd5]" />
                <h3 className="text-sm font-semibold text-white">Снимки / Версии доски</h3>
              </div>
              <button onClick={() => setSnapshotsModalOpen(false)} className="text-zinc-400 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="mt-3 flex gap-2">
              <input
                value={snapshotNameDraft}
                onChange={(e) => setSnapshotNameDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') createNamedSnapshot(); }}
                placeholder="Название контрольной точки…"
                className="flex-1 rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-white outline-none focus:border-[#6c8cd5]"
              />
              <button
                onClick={createNamedSnapshot}
                className="rounded-xl bg-[#6c8cd5] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#5c7cc5]"
              >
                Сохранить
              </button>
            </div>
            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto wb-scroll">
              {savedSnapshots.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">Снимков пока нет. Сохраните текущее состояние доски, чтобы вернуться к нему позже.</p>
              ) : (
                savedSnapshots.map((snap) => (
                  <div key={snap.id} className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#18181b] px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-white">{snap.name}</div>
                      <div className="mt-0.5 font-mono text-[10px] text-zinc-500">
                        {new Date(snap.createdAt).toLocaleString('ru-RU')} · {snap.nodeCount} карточ. · {snap.edgeCount} связей
                      </div>
                    </div>
                    <div className="ml-2 flex items-center gap-1">
                      <button
                        onClick={() => restoreNamedSnapshot(snap)}
                        className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-[#6c8cd5] hover:text-white"
                      >
                        Откатить
                      </button>
                      <button
                        onClick={() => {
                          const next = savedSnapshots.filter((s) => s.id !== snap.id);
                          setSavedSnapshots(next);
                          void saveImmediately({ snapshots: next });
                        }}
                        className="rounded-lg p-1 text-zinc-500 hover:bg-red-500/20 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {/* Case Auto-Summary / Briefing Modal */}
      {briefingOpen && (
        <CaseBriefingModal
          investigation={investigation}
          nodes={graph.nodes.filter((n) => !hiddenIds.includes(n.id))}
          edgesCount={allEdges.length}
          maps={allMaps}
          clusters={clusters}
          hubs={centrality.hubs.map((id) => ({
            id,
            label: graph.nodes.find((n) => n.id === id)?.label ?? id,
            degree: centrality.degrees[id] ?? 0,
          }))}
          correlationsCount={Object.keys(correlationsMap).length}
          onFocusCard={(id) => focusCard(id)}
          onClose={() => setBriefingOpen(false)}
        />
      )}

      {/* Global Geo Map Modal (2D/3D + Distance & Travel Time Calculator) */}
      {globalMapOpen && (
        <GlobalGeoMapModal
          maps={allMaps}
          onFocusCard={(id) => focusCard(id)}
          onClose={() => setGlobalMapOpen(false)}
        />
      )}

      {/* 3D Interactive Physics Graph Modal (includes entities, OSINT results, maps & notes with full inspector details) */}
      {view3DOpen && (
        <Whiteboard3DModal
          nodes={[
            ...graph.nodes
              .filter((n) => !hiddenIds.includes(n.id))
              .map((n) => {
                const details: Array<[string, string]> = [
                  ['Тип индикатора', n.kind],
                  ['Значение', n.label],
                  ['Результатов OSINT', String(n.results?.length ?? 0)],
                  ['Находок / сигналов', String(n.findings?.length ?? 0)],
                ];
                if (cardConfidence[n.id] !== undefined) {
                  details.push(['Уверенность', `${cardConfidence[n.id]}%`]);
                }
                for (const f of (n.findings ?? []).slice(0, 6)) {
                  details.push([`${f.severity} · ${f.source}`, f.title || f.description]);
                }
                return {
                  id: n.id,
                  label: n.label,
                  kind: n.kind,
                  subtitle: (n.riskScore ?? 0) > 0 ? `Риск: ${n.riskScore?.toFixed(0)} · ${n.results?.length ?? 0} пров.` : `${n.results?.length ?? 0} результатов OSINT`,
                  details,
                  meta: { riskScore: n.riskScore },
                };
              }),
            ...resultCards.map((rc) => {
              const raw = (rc.result.data ?? {}) as Record<string, unknown>;
              const avatarUrl = typeof raw.avatar_url === 'string' ? raw.avatar_url : null;
              const screenshotUrl =
                typeof raw.screenshot_url === 'string'
                  ? raw.screenshot_url
                  : typeof raw.urlscan_screenshot === 'string'
                    ? raw.urlscan_screenshot
                    : null;
              const rows = flattenEntries(rc.result.data);
              return {
                id: rc.id,
                label: `${rc.result.provider}: ${rc.entityValue}`,
                kind: 'RESULT',
                subtitle: `${rc.result.status === 'OK' ? 'SUCCESS' : rc.result.status} · ${rc.result.durationMs}ms · ${rows.length} полей`,
                details: (rc.result.error ? [['Ошибка', rc.result.error]] : rows) as Array<[string, string]>,
                meta: {
                  status: rc.result.status,
                  durationMs: rc.result.durationMs,
                  avatarUrl,
                  screenshotUrl,
                  rawJson: rc.result.data,
                },
              };
            }),
            ...allMaps.map((m) => ({
              id: m.id,
              label: m.label,
              kind: 'GEO_MAP',
              subtitle: `${m.lat.toFixed(5)}, ${m.lon.toFixed(5)}`,
              details: [
                ['Локация', m.label],
                ['Широта (lat)', m.lat.toFixed(6)],
                ['Долгота (lon)', m.lon.toFixed(6)],
                ['OpenStreetMap', `https://www.openstreetmap.org/?mlat=${m.lat}&mlon=${m.lon}#map=14/${m.lat}/${m.lon}`],
              ] as Array<[string, string]>,
              meta: { lat: m.lat, lon: m.lon },
            })),
            ...notes.map((n) => ({
              id: n.id,
              label: n.title || 'Заметка',
              kind: 'NOTE',
              subtitle: n.body ? n.body.slice(0, 60) : 'Пустая заметка',
              details: [['Текст заметки', n.body || 'Пусто']] as Array<[string, string]>,
            })),
          ]}
          edges={allEdges.map((e) => ({ id: e.id, source: e.source, target: e.target, label: e.label }))}
          clusters={clusters}
          onFocusNode={(id) => focusCard(id)}
          onClose={() => setView3DOpen(false)}
        />
      )}

      {/* Investigation Report Export Modal (Markdown / PDF / STIX 2.1) */}
      {exportModalOpen && (
        <div onClick={() => setExportModalOpen(false)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div onClick={(e) => e.stopPropagation()} className="liquid-glass-pill w-full max-w-md rounded-2xl p-5 text-zinc-200">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <FileDown className="h-4 w-4 text-[#6c8cd5]" />
                <h3 className="text-sm font-semibold text-white">Экспорт отчёта расследования</h3>
              </div>
              <button onClick={() => setExportModalOpen(false)} className="text-zinc-400 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="mt-4 space-y-2">
              <button
                onClick={() => {
                  const md = buildMarkdownReport(investigation, graph, notes, clusters, manualEdges, cardConfidence);
                  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${investigation.title.replace(/[^\wа-яА-ЯёЁ-]+/g, '_')}_report.md`;
                  a.click();
                  URL.revokeObjectURL(url);
                  setExportModalOpen(false);
                  showToast('Markdown-отчёт скачан');
                }}
                className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-[#18181b] px-3.5 py-3 text-left transition hover:border-[#6c8cd5]/60 hover:bg-[#1e1e23]"
              >
                <div>
                  <div className="text-xs font-semibold text-white">Markdown Досье (.md)</div>
                  <div className="text-[11px] text-zinc-400">Таблица IOC, сигналы риска, связи, кластеры и заметки</div>
                </div>
                <Download className="h-4 w-4 text-[#6c8cd5]" />
              </button>

              <button
                onClick={() => {
                  const html = buildPrintableHtmlReport(investigation, graph, notes, clusters, manualEdges, cardConfidence);
                  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  window.open(url, '_blank', 'noopener,noreferrer');
                  setTimeout(() => URL.revokeObjectURL(url), 60_000);
                  setExportModalOpen(false);
                  showToast('Отчёт открыт в новой вкладке для печати в PDF');
                }}
                className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-[#18181b] px-3.5 py-3 text-left transition hover:border-[#6c8cd5]/60 hover:bg-[#1e1e23]"
              >
                <div>
                  <div className="text-xs font-semibold text-white">Отчёт для печати / PDF (.html)</div>
                  <div className="text-[11px] text-zinc-400">Готовый чистый макет с авто-печатью в PDF</div>
                </div>
                <ExternalLink className="h-4 w-4 text-[#6c8cd5]" />
              </button>

              <button
                onClick={() => {
                  const bundle = buildStix21Bundle(investigation, graph, manualEdges);
                  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/stix+json;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${investigation.title.replace(/[^\wа-яА-ЯёЁ-]+/g, '_')}_stix21.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                  setExportModalOpen(false);
                  showToast('STIX 2.1 бандл скачан');
                }}
                className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-[#18181b] px-3.5 py-3 text-left transition hover:border-[#6c8cd5]/60 hover:bg-[#1e1e23]"
              >
                <div>
                  <div className="text-xs font-semibold text-white">STIX 2.1 CTI Bundle (.json)</div>
                  <div className="text-[11px] text-zinc-400">Стандарт для импорта в MISP, OpenCTI и SIEM</div>
                </div>
                <Download className="h-4 w-4 text-[#6c8cd5]" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
