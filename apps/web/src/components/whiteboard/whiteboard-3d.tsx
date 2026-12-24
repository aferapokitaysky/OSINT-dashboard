'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Globe,
  Maximize2,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  X,
  ExternalLink,
} from 'lucide-react';
import type { BoardCluster } from '@/lib/api';
import {
  computeFitCameraDistance,
  getConnectedClusterIds,
  initSimNodes3D,
  projectPoint3D,
  screenDeltaToWorld3D,
  step3DPhysics,
  type Camera3D,
  type Edge3DInput,
  type Node3DInput,
  type ProjectedNode3D,
  type SimNode3D,
} from './whiteboard-3d-physics';

export interface Graph3DSettings {
  alwaysShowLabels: boolean;
  autoRotate: boolean;
  rotationSpeed: number;
  centerGravity: number;
  repulsion: number;
  linkLength: number;
  linkCurvature: number;
  linkWidth: number;
  nodeSize: number;
  linkOpacity: number;
  nodeColor: string;
  linkColor: string;
  hoverColor: string;
  bgColor: string;
}

const DEFAULT_SETTINGS: Graph3DSettings = {
  alwaysShowLabels: true,
  autoRotate: true,
  rotationSpeed: 0.3,
  centerGravity: 0.08,
  repulsion: 45,
  linkLength: 50,
  linkCurvature: 0.15,
  linkWidth: 0.9,
  nodeSize: 1.5,
  linkOpacity: 0.35,
  nodeColor: '#d4d6dc',
  linkColor: '#646873',
  hoverColor: '#6c8cd5',
  bgColor: '#141416',
};

const STORAGE_KEY = '0xdash_graph3d_settings_v1';

function loadSettings(): Graph3DSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Graph3DSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(180,185,198,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

interface Props {
  nodes: Node3DInput[];
  edges: Edge3DInput[];
  clusters: BoardCluster[];
  onFocusNode: (nodeId: string) => void;
  onClose: () => void;
}

export function Whiteboard3DModal({ nodes, edges, clusters, onFocusNode, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [settings, setSettings] = useState<Graph3DSettings>(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hovered, setHovered] = useState<ProjectedNode3D | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const hoveredIdRef = useRef<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  // Mutable simulation & camera state (runs at 60 FPS without React re-renders)
  const simNodesRef = useRef<SimNode3D[]>([]);
  const alphaRef = useRef(1);
  const camRef = useRef<Camera3D>({ rx: 0.28, ry: 0.42, dist: 560, panX: 0, panY: 0 });
  const targetCamRef = useRef({ dist: 560, panX: 0, panY: 0 });
  const velRef = useRef({ vx: 0, vy: 0 });
  const keysRef = useRef<Set<string>>(new Set());
  const projectedRef = useRef<ProjectedNode3D[]>([]);

  const dragRef = useRef<{
    mode: 'none' | 'orbit' | 'pan' | 'node' | 'cluster';
    x: number;
    y: number;
    startX: number;
    startY: number;
    nodeId?: string;
    nodeScale?: number;
    clusterIds?: string[];
  }>({ mode: 'none', x: 0, y: 0, startX: 0, startY: 0 });

  // Persist settings
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
  }, [settings]);

  // Adjacency lookup for 1-hop hover highlight
  const neighborMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const n of nodes) map.set(n.id, new Set([n.id]));
    for (const e of edges) {
      map.get(e.source)?.add(e.target);
      map.get(e.target)?.add(e.source);
    }
    return map;
  }, [nodes, edges]);

  const clusterColorByCard = useMemo(() => {
    const map = new Map<string, string>();
    for (const cl of clusters) {
      for (const cid of cl.cardIds) map.set(cid, cl.color);
    }
    return map;
  }, [clusters]);

  // Initialize / re-sync 3D nodes when board graph changes
  useEffect(() => {
    const existing = new Map(simNodesRef.current.map((n) => [n.id, n]));
    const fresh = initSimNodes3D(nodes, edges).map((n) => {
      const prev = existing.get(n.id);
      return prev ? { ...n, x: prev.x, y: prev.y, z: prev.z, vx: prev.vx, vy: prev.vy, vz: prev.vz } : n;
    });
    simNodesRef.current = fresh;
    alphaRef.current = 1;
    const w = canvasRef.current?.clientWidth || window.innerWidth;
    const h = canvasRef.current?.clientHeight || window.innerHeight;
    const fit = computeFitCameraDistance(fresh, w, h);
    camRef.current.dist = fit;
    targetCamRef.current.dist = fit;
  }, [nodes, edges]);

  // Reheat physics smoothly when physics sliders change
  const updateSetting = useCallback(<K extends keyof Graph3DSettings>(key: K, val: Graph3DSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: val }));
    if (key === 'centerGravity' || key === 'repulsion' || key === 'linkLength') {
      alphaRef.current = Math.max(alphaRef.current, 0.75);
    }
  }, []);

  const fitView = useCallback(() => {
    const w = canvasRef.current?.clientWidth || window.innerWidth;
    const h = canvasRef.current?.clientHeight || window.innerHeight;
    targetCamRef.current.dist = computeFitCameraDistance(simNodesRef.current, w, h);
    targetCamRef.current.panX = 0;
    targetCamRef.current.panY = 0;
  }, []);

  const shufflePhysics = useCallback(() => {
    for (const n of simNodesRef.current) {
      if (n.pinned) continue;
      n.vx += (Math.random() - 0.5) * 18;
      n.vy += (Math.random() - 0.5) * 18;
      n.vz += (Math.random() - 0.5) * 18;
    }
    alphaRef.current = 1;
  }, []);

  // ESC closes settings first, then 3D modal; WASD / Arrows glide camera smoothly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        else onClose();
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        keysRef.current.add(e.key);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key);
    };
    const onBlur = () => {
      keysRef.current.clear();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [settingsOpen, onClose]);

  // Main 60 FPS Physics + 3D Canvas Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;

    const render = () => {
      const cfg = settingsRef.current;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === 0 || h === 0) {
        animId = requestAnimationFrame(render);
        return;
      }
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      // 1. Physics step (always keeps gentle spring life when dragging or settling)
      const simNodes = simNodesRef.current;
      const t = performance.now() * 0.001;
      if (alphaRef.current > 0.004) {
        step3DPhysics(simNodes, edges, alphaRef.current, {
          centerGravity: cfg.centerGravity,
          repulsion: cfg.repulsion,
          linkLength: cfg.linkLength,
        });
        if (dragRef.current.mode === 'node' || dragRef.current.mode === 'cluster') {
          alphaRef.current = Math.max(alphaRef.current, 0.48);
        } else {
          alphaRef.current *= 0.992;
        }
      }

      // 2. Smooth camera zoom, pan, keyboard glide & angular inertia + optional auto-rotate
      const cam = camRef.current;
      const keys = keysRef.current;
      if (keys.has('w') || keys.has('ArrowUp')) targetCamRef.current.panY += 9;
      if (keys.has('s') || keys.has('ArrowDown')) targetCamRef.current.panY -= 9;
      if (keys.has('a') || keys.has('ArrowLeft')) targetCamRef.current.panX += 9;
      if (keys.has('d') || keys.has('ArrowRight')) targetCamRef.current.panX -= 9;

      cam.dist += (targetCamRef.current.dist - cam.dist) * 0.14;
      cam.panX += (targetCamRef.current.panX - cam.panX) * 0.16;
      cam.panY += (targetCamRef.current.panY - cam.panY) * 0.16;

      if (dragRef.current.mode === 'none') {
        cam.ry += velRef.current.vy;
        cam.rx = Math.max(-1.45, Math.min(1.45, cam.rx + velRef.current.vx));
        velRef.current.vx *= 0.92;
        velRef.current.vy *= 0.92;
        if (cfg.autoRotate && Math.abs(velRef.current.vy) < 0.002) {
          cam.ry += cfg.rotationSpeed * 0.0065;
        }
      }

      // 3. Background + subtle dot grid (matching exact whiteboard obsidian feel)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = cfg.bgColor;
      ctx.fillRect(0, 0, w, h);

      const dotGap = 24;
      const offX = ((cam.panX * 0.35) % dotGap + dotGap) % dotGap;
      const offY = ((cam.panY * 0.35) % dotGap + dotGap) % dotGap;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.065)';
      for (let gx = offX; gx < w; gx += dotGap) {
        for (let gy = offY; gy < h; gy += dotGap) {
          ctx.fillRect(gx, gy, 1.25, 1.25);
        }
      }

      // 4. Project all 3D nodes with organic zero-gravity floating drift ("сами летают")
      const projById = new Map<string, ProjectedNode3D>();
      for (let idx = 0; idx < simNodes.length; idx++) {
        const n = simNodes[idx];
        const phase = idx * 1.73 + 0.5;
        const floatAmp = n.pinned ? 0 : 7.5;
        const fx = n.x + Math.sin(t * 0.65 + phase) * floatAmp;
        const fy = n.y + Math.cos(t * 0.52 + phase * 1.3) * floatAmp;
        const fz = n.z + Math.sin(t * 0.43 + phase * 0.8) * floatAmp;

        const p = projectPoint3D({ x: fx, y: fy, z: fz }, cam, w, h, 560);
        const degBoost = Math.min(2.8, n.degree * 0.35);
        const r = Math.max(3, Math.min(24, (5.2 + degBoost) * cfg.nodeSize * 0.78 * p.scale));
        projById.set(n.id, {
          id: n.id,
          label: n.label,
          kind: n.kind,
          subtitle: n.subtitle,
          accentColor: clusterColorByCard.get(n.id) ?? n.accentColor,
          sx: p.sx,
          sy: p.sy,
          z: p.z,
          scale: p.scale,
          r,
          degree: n.degree,
        });
      }

      const activeFocusId = hoveredIdRef.current ?? selectedIdRef.current;
      const focusNeighbors = activeFocusId ? neighborMap.get(activeFocusId) : null;

      // 5. Draw curved 3D edges
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const a = projById.get(e.source);
        const b = projById.get(e.target);
        if (!a || !b) continue;

        const isHighlighted =
          activeFocusId !== null && (e.source === activeFocusId || e.target === activeFocusId);
        const isDimmed = activeFocusId !== null && !isHighlighted;

        const depthFactor = Math.max(0.25, Math.min(1, (a.scale + b.scale) * 0.55));
        const edgeAlpha = isHighlighted
          ? Math.min(0.95, cfg.linkOpacity + 0.5)
          : isDimmed
            ? cfg.linkOpacity * 0.22
            : cfg.linkOpacity * depthFactor;

        ctx.strokeStyle = isHighlighted
          ? hexToRgba(cfg.hoverColor, edgeAlpha)
          : hexToRgba(cfg.linkColor, edgeAlpha);
        ctx.lineWidth = Math.max(0.5, cfg.linkWidth * (isHighlighted ? 1.85 : 1) * Math.min(1.4, depthFactor + 0.3));

        const mx = (a.sx + b.sx) / 2;
        const my = (a.sy + b.sy) / 2;
        const dx = b.sx - a.sx;
        const dy = b.sy - a.sy;
        const curveSign = i % 2 === 0 ? 1 : -1;
        const cx = mx - dy * cfg.linkCurvature * curveSign;
        const cy = my + dx * cfg.linkCurvature * curveSign;

        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        if (cfg.linkCurvature > 0.005) {
          ctx.quadraticCurveTo(cx, cy, b.sx, b.sy);
        } else {
          ctx.lineTo(b.sx, b.sy);
        }
        ctx.stroke();
      }

      // 6. Depth-sort nodes back-to-front & render 3D shaded spheres + floating labels
      const sorted = Array.from(projById.values()).sort((a, b) => b.z - a.z);
      projectedRef.current = sorted;

      for (const p of sorted) {
        const isHovered = hoveredIdRef.current === p.id;
        const isSelected = selectedIdRef.current === p.id;
        const isNeighbor = focusNeighbors ? focusNeighbors.has(p.id) : false;
        const isDimmed = activeFocusId !== null && !isNeighbor;

        const depthAlpha = Math.max(0.28, Math.min(1, p.scale * 0.95));
        const alpha = isDimmed ? 0.18 : depthAlpha;

        const fillBase = isHovered || isSelected ? cfg.hoverColor : p.accentColor || cfg.nodeColor;

        // Soft ambient glow ring on hover / selection
        if (isHovered || isSelected) {
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, p.r + 7, 0, Math.PI * 2);
          ctx.fillStyle = hexToRgba(cfg.hoverColor, 0.22);
          ctx.fill();
        }

        // Crisp matte luminous sphere matching reference screenshot
        const grad = ctx.createRadialGradient(
          p.sx - p.r * 0.25,
          p.sy - p.r * 0.25,
          p.r * 0.1,
          p.sx,
          p.sy,
          p.r,
        );
        grad.addColorStop(0, hexToRgba('#eef0f5', Math.min(1, alpha + 0.08)));
        grad.addColorStop(0.7, hexToRgba(fillBase, alpha));
        grad.addColorStop(1, hexToRgba(fillBase, Math.max(0.2, alpha * 0.82)));

        ctx.beginPath();
        ctx.arc(p.sx, p.sy, p.r, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        // Floating centered label above sphere with dramatic perspective depth scaling
        const showLabel =
          isHovered ||
          isSelected ||
          (cfg.alwaysShowLabels && !isDimmed && p.scale > 0.38);
        if (showLabel) {
          const fontSize = Math.max(8.5, Math.min(17.5, 11.5 * p.scale));
          ctx.font = `${isHovered || isSelected ? '600' : '400'} ${fontSize.toFixed(1)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          const textAlpha = isHovered || isSelected ? 0.98 : Math.min(0.9, depthAlpha * 0.92);
          ctx.fillStyle = `rgba(236, 236, 239, ${textAlpha.toFixed(2)})`;
          const text = p.label.length > 40 ? `${p.label.slice(0, 38)}…` : p.label;
          ctx.fillText(text, p.sx, p.sy - p.r - 7);
        }
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [edges, neighborMap, clusterColorByCard]);

  function findHit(clientX: number, clientY: number): ProjectedNode3D | null {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const list = projectedRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      if (Math.hypot(p.sx - x, p.sy - y) <= Math.max(11, p.r + 6)) return p;
    }
    return null;
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const hit = findHit(e.clientX, e.clientY);

    if (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey)) {
      dragRef.current = { mode: 'pan', x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY };
      return;
    }

    if (hit && e.button === 0) {
      const simMap = new Map(simNodesRef.current.map((n) => [n.id, n]));
      if (e.ctrlKey || e.metaKey) {
        const clusterIds = getConnectedClusterIds(hit.id, edges);
        for (const cid of clusterIds) {
          const sn = simMap.get(cid);
          if (sn) sn.pinned = true;
        }
        dragRef.current = {
          mode: 'cluster',
          x: e.clientX,
          y: e.clientY,
          startX: e.clientX,
          startY: e.clientY,
          nodeId: hit.id,
          nodeScale: hit.scale,
          clusterIds,
        };
      } else {
        const sn = simMap.get(hit.id);
        if (sn) sn.pinned = true;
        dragRef.current = {
          mode: 'node',
          x: e.clientX,
          y: e.clientY,
          startX: e.clientX,
          startY: e.clientY,
          nodeId: hit.id,
          nodeScale: hit.scale,
        };
      }
      alphaRef.current = Math.max(alphaRef.current, 0.7);
      velRef.current = { vx: 0, vy: 0 };
      return;
    }

    dragRef.current = { mode: 'orbit', x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY };
    velRef.current = { vx: 0, vy: 0 };
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = dragRef.current;
    if (d.mode === 'none') {
      const hit = findHit(e.clientX, e.clientY);
      hoveredIdRef.current = hit?.id ?? null;
      setHovered(hit);
      return;
    }

    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;

    if (d.mode === 'orbit') {
      const dry = dx * 0.0068;
      const drx = dy * 0.0068;
      camRef.current.ry += dry;
      camRef.current.rx = Math.max(-1.45, Math.min(1.45, camRef.current.rx + drx));
      velRef.current = { vx: drx * 0.75, vy: dry * 0.75 };
    } else if (d.mode === 'pan') {
      targetCamRef.current.panX += dx;
      targetCamRef.current.panY += dy;
    } else if (d.mode === 'node' && d.nodeId) {
      const delta3 = screenDeltaToWorld3D(dx, dy, d.nodeScale ?? 1, camRef.current);
      const sn = simNodesRef.current.find((n) => n.id === d.nodeId);
      if (sn) {
        sn.x += delta3.dx;
        sn.y += delta3.dy;
        sn.z += delta3.dz;
      }
      alphaRef.current = Math.max(alphaRef.current, 0.65);
    } else if (d.mode === 'cluster' && d.clusterIds) {
      const delta3 = screenDeltaToWorld3D(dx, dy, d.nodeScale ?? 1, camRef.current);
      const idSet = new Set(d.clusterIds);
      for (const sn of simNodesRef.current) {
        if (idSet.has(sn.id)) {
          sn.x += delta3.dx;
          sn.y += delta3.dy;
          sn.z += delta3.dz;
        }
      }
      alphaRef.current = Math.max(alphaRef.current, 0.55);
    }
  }

  function onPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = dragRef.current;
    const moved = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);

    if (d.mode === 'node' && d.nodeId) {
      const sn = simNodesRef.current.find((n) => n.id === d.nodeId);
      if (sn) sn.pinned = false;
    } else if (d.mode === 'cluster' && d.clusterIds) {
      const idSet = new Set(d.clusterIds);
      for (const sn of simNodesRef.current) {
        if (idSet.has(sn.id)) sn.pinned = false;
      }
    }

    if (moved < 5) {
      const hit = findHit(e.clientX, e.clientY);
      setSelectedId(hit?.id ?? null);
    }

    dragRef.current = { mode: 'none', x: 0, y: 0, startX: 0, startY: 0 };
  }

  function onDoubleClick(e: React.MouseEvent<HTMLCanvasElement>) {
    const hit = findHit(e.clientX, e.clientY);
    if (hit) {
      onFocusNode(hit.id);
      onClose();
    }
  }

  const selectedNode = useMemo(
    () => (selectedId ? nodes.find((n) => n.id === selectedId) ?? null : null),
    [selectedId, nodes],
  );

  return (
    <div className="fixed inset-0 z-50 overflow-hidden select-none" style={{ backgroundColor: settings.bgColor }}>
      {/* Interactive 3D Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        onWheel={(e) => {
          targetCamRef.current.dist = Math.max(180, Math.min(1450, targetCamRef.current.dist + e.deltaY * 0.55));
        }}
        className={`h-full w-full ${
          hovered ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Empty board state in 3D */}
      {nodes.length === 0 && (
        <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center">
          <div className="liquid-glass-pill rounded-2xl px-6 py-4 text-center text-xs text-zinc-300">
            <p className="font-semibold text-white">На доске пока нет узлов для 3D-графа</p>
            <p className="mt-1 text-zinc-400">Добавьте индикаторы на 2D-доску и откройте 3D снова.</p>
          </div>
        </div>
      )}

      {/* Top-Left Pill (exact match to screenshot: 3D Граф · N узлов · M связей · Ctrl+перетаскивание — кластер) */}
      <div className="liquid-glass-pill fixed left-4 top-4 z-30 flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[11.5px] text-zinc-200">
        <Globe className="h-3.5 w-3.5 text-[#98aee2]" />
        <span className="font-semibold text-white">3D Граф</span>
        <span className="text-zinc-500">·</span>
        <span className="text-zinc-300">{nodes.length} узлов</span>
        <span className="text-zinc-500">·</span>
        <span className="text-zinc-300">{edges.length} связей</span>
        <span className="hidden sm:inline text-zinc-500">·</span>
        <span className="hidden sm:inline text-zinc-400">Ctrl+перетаскивание — кластер</span>
      </div>

      {/* Top-Right Compact Controls Pill */}
      <div className="liquid-glass-pill fixed right-4 top-4 z-30 flex items-center gap-1 rounded-full px-2 py-1 text-zinc-300">
        <button
          type="button"
          onClick={fitView}
          title="Вписать граф в экран"
          className="rounded-full p-1.5 transition hover:bg-white/10 hover:text-white"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => updateSetting('autoRotate', !settings.autoRotate)}
          title={settings.autoRotate ? 'Выключить автовращение' : 'Включить автовращение'}
          className={`rounded-full p-1.5 transition ${
            settings.autoRotate ? 'bg-[#6c8cd5]/25 text-[#98aee2]' : 'hover:bg-white/10 hover:text-white'
          }`}
        >
          <Globe className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={shufflePhysics}
          title="Встряхнуть / пересобрать физику"
          className="rounded-full p-1.5 transition hover:bg-white/10 hover:text-white"
        >
          <Shuffle className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setSettingsOpen((v) => !v)}
          title="Настройки графа"
          className={`rounded-full p-1.5 transition ${
            settingsOpen ? 'bg-[#6c8cd5] text-white' : 'hover:bg-white/10 hover:text-white'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>
        <span className="mx-0.5 h-4 w-px bg-white/10" />
        <button
          type="button"
          onClick={onClose}
          title="Вернуться на 2D-доску (Esc)"
          className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Right Slide-Over Settings Drawer: "Настройки графа" (matches user screenshot) */}
      {settingsOpen && (
        <aside className="fixed right-4 top-16 bottom-4 z-40 flex w-[290px] flex-col rounded-2xl border border-white/[0.09] bg-[#1a1a1e]/95 shadow-[0_24px_64px_rgba(0,0,0,0.75)] backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
              <span>Настройки графа</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setSettings(DEFAULT_SETTINGS);
                  alphaRef.current = 0.85;
                }}
                title="Сбросить настройки по умолчанию"
                className="rounded-lg p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                title="Закрыть настройки"
                className="rounded-lg p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="wb-scroll flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5 text-xs text-zinc-200">
            {/* Toggles */}
            <ToggleRow
              label="Подписи узлов всегда видны"
              checked={settings.alwaysShowLabels}
              onChange={(v) => updateSetting('alwaysShowLabels', v)}
            />
            <ToggleRow
              label="Автовращение камеры"
              checked={settings.autoRotate}
              onChange={(v) => updateSetting('autoRotate', v)}
            />

            {/* Sliders */}
            <SliderRow
              label="Скорость вращения"
              value={settings.rotationSpeed}
              min={0}
              max={2}
              step={0.05}
              onChange={(v) => updateSetting('rotationSpeed', v)}
            />
            <SliderRow
              label="Гравитация к центру"
              value={settings.centerGravity}
              min={0}
              max={1}
              step={0.02}
              onChange={(v) => updateSetting('centerGravity', v)}
            />
            <SliderRow
              label="Отталкивание узлов"
              value={settings.repulsion}
              min={5}
              max={150}
              step={1}
              onChange={(v) => updateSetting('repulsion', v)}
            />
            <SliderRow
              label="Длина связей"
              value={settings.linkLength}
              min={20}
              max={180}
              step={1}
              onChange={(v) => updateSetting('linkLength', v)}
            />
            <SliderRow
              label="Изгиб связей"
              value={settings.linkCurvature}
              min={0}
              max={0.6}
              step={0.01}
              onChange={(v) => updateSetting('linkCurvature', v)}
            />
            <SliderRow
              label="Толщина связей"
              value={settings.linkWidth}
              min={0.1}
              max={3}
              step={0.05}
              onChange={(v) => updateSetting('linkWidth', v)}
            />
            <SliderRow
              label="Размер узлов"
              value={settings.nodeSize}
              min={0.5}
              max={3.5}
              step={0.05}
              onChange={(v) => updateSetting('nodeSize', v)}
            />
            <SliderRow
              label="Прозрачность связей"
              value={settings.linkOpacity}
              min={0.05}
              max={1}
              step={0.05}
              onChange={(v) => updateSetting('linkOpacity', v)}
            />

            <div className="h-px bg-white/[0.07]" />

            {/* Color Pickers */}
            <ColorRow
              label="Цвет узлов"
              value={settings.nodeColor}
              onChange={(v) => updateSetting('nodeColor', v)}
            />
            <ColorRow
              label="Цвет связей"
              value={settings.linkColor}
              onChange={(v) => updateSetting('linkColor', v)}
            />
            <ColorRow
              label="Подсветка при наведении"
              value={settings.hoverColor}
              onChange={(v) => updateSetting('hoverColor', v)}
            />
            <ColorRow
              label="Цвет фона"
              value={settings.bgColor}
              onChange={(v) => updateSetting('bgColor', v)}
            />
          </div>
        </aside>
      )}

      {/* Selected / Hovered Info Pill at bottom-left */}
      {(selectedNode || hovered) && (
        <div className="liquid-glass-pill fixed bottom-5 left-5 z-30 flex items-center gap-3 rounded-2xl px-4 py-2.5 text-xs text-zinc-100">
          <div className="min-w-0 max-w-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#98aee2]">
                {selectedNode?.kind ?? hovered?.kind}
              </span>
              {hovered && (
                <span className="font-mono text-[10px] text-zinc-500">
                  {hovered.degree} связ.
                </span>
              )}
            </div>
            <div className="truncate font-medium text-white">
              {selectedNode?.label ?? hovered?.label}
            </div>
            {(selectedNode?.subtitle ?? hovered?.subtitle) && (
              <div className="truncate text-[10.5px] text-zinc-400">
                {selectedNode?.subtitle ?? hovered?.subtitle}
              </div>
            )}
          </div>
          {selectedNode && (
            <button
              type="button"
              onClick={() => {
                onFocusNode(selectedNode.id);
                onClose();
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#6c8cd5] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#7d9be0]"
            >
              <ExternalLink className="h-3 w-3" /> На доску
            </button>
          )}
        </div>
      )}

      {/* Bottom-center quick hint */}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-20 hidden -translate-x-1/2 rounded-full border border-white/[0.06] bg-[#18181b]/80 px-3.5 py-1 text-[10.5px] text-zinc-400 md:block">
        ЛКМ по узлу — перетащить · Ctrl+ЛКМ — кластер · ЛКМ по фону — вращение · ПКМ — панорама · Двойной клик — к карточке
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-1 py-1 hover:bg-white/[0.04]">
      <span className="text-[12px] text-zinc-200">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-[#6c8cd5]' : 'bg-zinc-700'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
          }`}
        />
      </button>
    </label>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1.5 px-1">
      <div className="flex items-center justify-between text-[11.5px]">
        <span className="text-zinc-300">{label}</span>
        <span className="font-mono text-[11px] text-zinc-400">{value.toFixed(2)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="h-1 w-full cursor-pointer appearance-none rounded-full bg-zinc-700 accent-[#6c8cd5]"
      />
    </div>
  );
}

function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between px-1 py-0.5">
      <span className="text-[12px] text-zinc-300">{label}</span>
      <span className="relative flex h-6 w-6 items-center justify-center overflow-hidden rounded-md border border-white/15">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 h-10 w-10 -translate-x-2 -translate-y-2 cursor-pointer border-0 bg-transparent p-0"
        />
      </span>
    </label>
  );
}
