'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
import type { BoardCluster, GraphEdge, GraphNode } from '@/lib/api';

interface Props {
  nodes: GraphNode[];
  edges: GraphEdge[];
  clusters: BoardCluster[];
  onFocusNode: (nodeId: string) => void;
  onClose: () => void;
}

const KIND_COLOR: Record<string, string> = {
  DOMAIN: '#6c8cd5',
  IP: '#38bdf8',
  EMAIL: '#a78bfa',
  CRYPTO_WALLET: '#f59e0b',
  HASH: '#f43f5e',
  PHONE: '#34d399',
  USERNAME: '#fb7185',
  URL: '#60a5fa',
};

export function Whiteboard3DModal({ nodes, edges, clusters, onFocusNode, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hovered, setHovered] = useState<{ id: string; label: string; kind: string } | null>(null);
  const rotRef = useRef({ rx: 0.35, ry: 0.45, dist: 520 });
  const dragRef = useRef<{ active: boolean; x: number; y: number; startX: number; startY: number }>({ active: false, x: 0, y: 0, startX: 0, startY: 0 });
  const projectedRef = useRef<Array<{ id: string; label: string; kind: string; sx: number; sy: number; r: number }>>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Assign deterministic 3D sphere/fibonacci coordinates to nodes
    const clusterColorByCard = new Map<string, string>();
    for (const cl of clusters) {
      for (const cid of cl.cardIds) clusterColorByCard.set(cid, cl.color);
    }

    const pts = nodes.map((n, i) => {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / Math.max(1, nodes.length));
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const radius = 155 + (i % 3) * 32;
      return {
        id: n.id,
        label: n.label,
        kind: n.kind,
        color: clusterColorByCard.get(n.id) ?? KIND_COLOR[n.kind] ?? '#98aee2',
        x: radius * Math.sin(phi) * Math.cos(theta),
        y: radius * Math.cos(phi),
        z: radius * Math.sin(phi) * Math.sin(theta),
      };
    });
    const ptById = new Map(pts.map((p) => [p.id, p]));

    let animId = 0;
    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0e0e11';
      ctx.fillRect(0, 0, w, h);

      if (!dragRef.current.active) {
        rotRef.current.ry += 0.0025;
      }

      const { rx, ry, dist } = rotRef.current;
      const cosX = Math.cos(rx);
      const sinX = Math.sin(rx);
      const cosY = Math.cos(ry);
      const sinY = Math.sin(ry);

      const project = (p: { x: number; y: number; z: number }) => {
        const x1 = p.x * cosY - p.z * sinY;
        const z1 = p.x * sinY + p.z * cosY;
        const y2 = p.y * cosX - z1 * sinX;
        const z2 = p.y * sinX + z1 * cosX;
        const fov = 440 / Math.max(120, dist + z2);
        return { sx: w / 2 + x1 * fov, sy: h / 2 + y2 * fov, z: z2, scale: fov };
      };

      const projMap = new Map<string, { sx: number; sy: number; z: number; scale: number; color: string; label: string; kind: string; id: string }>();
      for (const p of pts) {
        projMap.set(p.id, { ...project(p), color: p.color, label: p.label, kind: p.kind, id: p.id });
      }

      // Draw edges
      ctx.lineWidth = 1;
      for (const e of edges) {
        const a = projMap.get(e.source);
        const b = projMap.get(e.target);
        if (!a || !b) continue;
        ctx.strokeStyle = 'rgba(152, 174, 226, 0.25)';
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }

      // Depth-sort nodes (back to front)
      const sorted = Array.from(projMap.values()).sort((a, b) => b.z - a.z);
      const hitList: Array<{ id: string; label: string; kind: string; sx: number; sy: number; r: number }> = [];

      for (const p of sorted) {
        const r = Math.max(4, Math.min(13, 7 * p.scale));
        hitList.push({ id: p.id, label: p.label, kind: p.kind, sx: p.sx, sy: p.sy, r: r + 6 });

        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r + 4, 0, Math.PI * 2);
        ctx.fillStyle = `${p.color}28`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();

        if (p.scale > 0.72) {
          ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillStyle = 'rgba(244, 244, 245, 0.85)';
          ctx.fillText(p.label.slice(0, 26), p.sx + r + 5, p.sy + 3.5);
        }
      }
      projectedRef.current = hitList;
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [nodes, edges, clusters]);

  function findHit(clientX: number, clientY: number) {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    for (let i = projectedRef.current.length - 1; i >= 0; i--) {
      const p = projectedRef.current[i];
      if (Math.hypot(p.sx - x, p.sy - y) <= p.r) return p;
    }
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0e0e11]/95 backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
        <div>
          <h3 className="text-sm font-semibold text-white">3D Граф связей</h3>
          <p className="text-[11px] text-zinc-400">Тяните для вращения 360° · Колесо для зума · Клик по узлу — переход на доску</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { rotRef.current = { rx: 0.35, ry: 0.45, dist: 520 }; }}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Сброс вида
          </button>
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={(e) => {
            dragRef.current = { active: true, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY };
          }}
          onPointerMove={(e) => {
            if (dragRef.current.active) {
              const dx = e.clientX - dragRef.current.x;
              const dy = e.clientY - dragRef.current.y;
              rotRef.current.ry += dx * 0.007;
              rotRef.current.rx = Math.max(-1.4, Math.min(1.4, rotRef.current.rx + dy * 0.007));
              dragRef.current.x = e.clientX;
              dragRef.current.y = e.clientY;
            } else {
              const hit = findHit(e.clientX, e.clientY);
              setHovered(hit ? { id: hit.id, label: hit.label, kind: hit.kind } : null);
            }
          }}
          onPointerUp={(e) => {
            const wasActive = dragRef.current.active;
            const moved = Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY);
            dragRef.current.active = false;
            if (wasActive && moved < 5) {
              const hit = findHit(e.clientX, e.clientY);
              if (hit) {
                onFocusNode(hit.id);
                onClose();
              }
            }
          }}
          onWheel={(e) => {
            rotRef.current.dist = Math.max(200, Math.min(1100, rotRef.current.dist + e.deltaY * 0.5));
          }}
          className="h-full w-full cursor-grab active:cursor-grabbing"
        />

        {hovered && (
          <div className="pointer-events-none absolute bottom-5 left-5 rounded-xl border border-white/10 bg-[#18181b]/90 px-3.5 py-2 text-xs text-white shadow-lg">
            <span className="font-mono text-[10px] uppercase text-[#98aee2]">{hovered.kind}</span>
            <div className="font-mono font-medium">{hovered.label}</div>
          </div>
        )}
      </div>
    </div>
  );
}
