'use client';

import React, { useState } from 'react';
import { MapPin, Copy, Check, ExternalLink, Pencil, X } from 'lucide-react';
import type { BoardMapCard } from '@/lib/api';

interface Props {
  map: BoardMapCard;
  onCopyCoords: (text: string) => void;
  onUpdateLabel?: (nextLabel: string) => void;
  onRemove: () => void;
}

function latLonToTile(lat: number, lon: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x, y };
}

// Deterministic dark isometric building blocks for the 3D view overlay
const BUILDINGS_3D = [
  { x: 14, y: 58, w: 34, h: 16, d: 12 },
  { x: 54, y: 64, w: 28, h: 14, d: 15 },
  { x: 88, y: 72, w: 24, h: 18, d: 10 },
  { x: 186, y: 68, w: 38, h: 16, d: 14 },
  { x: 232, y: 60, w: 32, h: 14, d: 11 },
  { x: 30, y: 18, w: 26, h: 12, d: 9 },
  { x: 196, y: 16, w: 40, h: 13, d: 13 },
  { x: 244, y: 24, w: 26, h: 12, d: 10 },
];

export function GeoMapCard({ map, onCopyCoords, onUpdateLabel, onRemove }: Props) {
  const [mode, setMode] = useState<'2d' | '3d'>('3d');
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(map.label);

  const zoom = mode === '3d' ? 14 : 12;
  const center = latLonToTile(map.lat, map.lon, zoom);
  const coordsText = `${map.lat.toFixed(5)}, ${map.lon.toFixed(5)}`;
  const osmUrl = `https://www.openstreetmap.org/?mlat=${map.lat}&mlon=${map.lon}#map=14/${map.lat}/${map.lon}`;

  // 3x3 OpenStreetMap tile grid centered on the target coordinates (100% free, zero API key)
  const tiles: Array<{ key: string; url: string }> = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = center.x + dx;
      const ty = center.y + dy;
      tiles.push({
        key: `${tx}-${ty}`,
        url: `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`,
      });
    }
  }

  function handleCopy() {
    onCopyCoords(coordsText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  function commitEdit() {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed && trimmed !== map.label && onUpdateLabel) {
      onUpdateLabel(trimmed);
    }
  }

  return (
    <div className="overflow-hidden rounded-xl">
      {/* Header matching reference screenshot: MapPin + Title + [2D | 3D] + Pencil + Close */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-[#18181b] px-3 py-2 cursor-move">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <MapPin className="h-3.5 w-3.5 text-[#6c8cd5] shrink-0" />
          {editing ? (
            <input
              autoFocus
              value={draft}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitEdit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitEdit();
                if (e.key === 'Escape') { setDraft(map.label); setEditing(false); }
              }}
              className="w-full rounded border border-[#6c8cd5] bg-[#141416] px-1.5 py-0.5 text-[11px] font-medium text-white outline-none"
            />
          ) : (
            <span className="truncate text-[11.5px] font-semibold text-zinc-100">{map.label}</span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#111113] p-0.5 text-[10px] font-medium">
            <button
              type="button"
              onClick={() => setMode('2d')}
              className={`rounded-md px-1.5 py-0.5 transition ${mode === '2d' ? 'bg-[#2a2a30] text-white' : 'text-zinc-500 hover:text-zinc-300'}`}
            >
              2D
            </button>
            <button
              type="button"
              onClick={() => setMode('3d')}
              className={`rounded-md px-1.5 py-0.5 transition ${mode === '3d' ? 'bg-[#2a2a30] text-white' : 'text-zinc-500 hover:text-zinc-300'}`}
            >
              3D
            </button>
          </div>
          {onUpdateLabel && (
            <button
              type="button"
              onClick={() => { setDraft(map.label); setEditing(true); }}
              title="Переименовать локацию"
              className="rounded p-1 text-zinc-500 transition hover:bg-white/10 hover:text-zinc-200"
            >
              <Pencil className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onRemove}
            title="Скрыть карту"
            className="rounded p-1 text-zinc-500 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Map Viewport */}
      <div className="relative h-[168px] w-full overflow-hidden bg-[#121215]" style={{ perspective: '620px' }}>
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center transition-transform duration-500 ease-out"
          style={
            mode === '3d'
              ? { transform: 'rotateX(52deg) rotateZ(-22deg) scale(1.48)', transformStyle: 'preserve-3d' }
              : { transform: 'scale(1.05)' }
          }
        >
          <div
            className="grid grid-cols-3 grid-rows-3 w-[384px] h-[384px] shrink-0"
            style={{ filter: 'invert(1) hue-rotate(180deg) brightness(0.84) contrast(1.1) saturate(0.68)' }}
          >
            {tiles.map((t) => (
              <img
                key={t.key}
                src={t.url}
                alt=""
                draggable={false}
                className="h-[128px] w-[128px] object-cover select-none opacity-90"
              />
            ))}
          </div>
        </div>

        {/* 3D Extruded Building Silhouettes & Perspective Vignette */}
        {mode === '3d' && (
          <svg
            viewBox="0 0 300 168"
            className="pointer-events-none absolute inset-0 h-full w-full"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="map3d-fade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0e0e11" stopOpacity="0.65" />
                <stop offset="35%" stopColor="#0e0e11" stopOpacity="0" />
                <stop offset="100%" stopColor="#0e0e11" stopOpacity="0.35" />
              </linearGradient>
            </defs>
            <rect width="300" height="168" fill="url(#map3d-fade)" />
            {BUILDINGS_3D.map((b, i) => (
              <g key={i} opacity="0.72">
                {/* Side wall */}
                <polygon
                  points={`${b.x},${b.y + b.h} ${b.x + b.w},${b.y + b.h} ${b.x + b.w},${b.y + b.h + b.d} ${b.x},${b.y + b.h + b.d}`}
                  fill="#18181d"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="0.8"
                />
                {/* Roof */}
                <rect
                  x={b.x}
                  y={b.y}
                  width={b.w}
                  height={b.h}
                  fill="#23232a"
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth="0.8"
                />
              </g>
            ))}
          </svg>
        )}

        {/* Center Blue Location Pin */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative -translate-y-2 flex flex-col items-center">
            <svg width="28" height="36" viewBox="0 0 28 36" className="drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]">
              <path
                d="M14 0C6.268 0 0 6.268 0 14c0 9.6 14 22 14 22s14-12.4 14-22C28 6.268 21.732 0 14 0z"
                fill="#6c8cd5"
              />
              <circle cx="14" cy="13.5" r="5" fill="#141416" />
            </svg>
            <div className="h-1.5 w-4 rounded-full bg-black/50 blur-[1px]" />
          </div>
        </div>

        {/* Bottom-left Coordinates Pill (Copy + Open External Map) */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#111114]/85 px-2.5 py-1 font-mono text-[10.5px] text-zinc-200 backdrop-blur"
        >
          <span>{coordsText}</span>
          <button
            type="button"
            onClick={handleCopy}
            title="Копировать координаты"
            className="text-zinc-400 transition hover:text-white"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          </button>
          <a
            href={osmUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Открыть на карте OpenStreetMap"
            className="text-zinc-400 transition hover:text-white"
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </div>
  );
}
