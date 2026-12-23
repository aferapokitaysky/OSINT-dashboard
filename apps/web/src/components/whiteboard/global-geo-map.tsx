'use client';

import React, { useMemo, useState } from 'react';
import { X, MapPin, Plane, Car, Navigation, ExternalLink } from 'lucide-react';
import type { BoardMapCard } from '@/lib/api';
import { estimateTravelTimes, haversineKm } from './whiteboard-geometry';

interface Props {
  maps: BoardMapCard[];
  onFocusCard: (cardId: string) => void;
  onClose: () => void;
}

function projectMercator(lat: number, lon: number, width: number, height: number) {
  const x = ((lon + 180) / 360) * width;
  const clampedLat = Math.max(-78, Math.min(78, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const mercN = Math.log(Math.tan(Math.PI / 4 + latRad / 2));
  const y = height / 2 - (width * mercN) / (2 * Math.PI);
  return { x, y: Math.max(24, Math.min(height - 24, y)) };
}

export function GlobalGeoMapModal({ maps, onFocusCard, onClose }: Props) {
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [pointAId, setPointAId] = useState<string>(maps[0]?.id ?? '');
  const [pointBId, setPointBId] = useState<string>(maps[1]?.id ?? '');

  const W = 1000;
  const H = 500;

  const projected = useMemo(
    () =>
      maps.map((m) => ({
        ...m,
        ...projectMercator(m.lat, m.lon, W, H),
      })),
    [maps],
  );

  const pointA = maps.find((m) => m.id === pointAId);
  const pointB = maps.find((m) => m.id === pointBId);

  const travel = useMemo(() => {
    if (!pointA || !pointB || pointA.id === pointB.id) return null;
    const km = haversineKm(pointA.lat, pointA.lon, pointB.lat, pointB.lon);
    return { km, ...estimateTravelTimes(km) };
  }, [pointA, pointB]);

  function handleMarkerClick(id: string) {
    if (!pointAId || (pointAId && pointBId && pointAId !== pointBId)) {
      setPointAId(id);
      setPointBId('');
    } else if (id !== pointAId) {
      setPointBId(id);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0e0e11]/95 backdrop-blur-md">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <MapPin className="h-4 w-4 text-[#6c8cd5]" />
          <div>
            <h3 className="text-sm font-semibold text-white">
              Общая гео-карта расследования ({maps.length} {maps.length === 1 ? 'точка' : 'точек'})
            </h3>
            <p className="text-[11px] text-zinc-400">
              Все IP-локации, GPS EXIF и метки на одной карте · Кликните по 2 точкам для расчёта расстояния и времени перелёта
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-white/10 bg-[#18181b] p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => setMode('2d')}
              className={`rounded-md px-2.5 py-1 transition ${mode === '2d' ? 'bg-[#6c8cd5] text-white' : 'text-zinc-400 hover:text-white'}`}
            >
              2D
            </button>
            <button
              type="button"
              onClick={() => setMode('3d')}
              className={`rounded-md px-2.5 py-1 transition ${mode === '3d' ? 'bg-[#6c8cd5] text-white' : 'text-zinc-400 hover:text-white'}`}
            >
              3D
            </button>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Map Stage */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4" style={{ perspective: '1000px' }}>
        {maps.length === 0 ? (
          <div className="text-center text-xs text-zinc-500">
            На доске пока нет гео-точек. Запустите GeoIP-проверку на IP или перетащите фото с GPS EXIF.
          </div>
        ) : (
          <div
            className="relative w-full max-w-5xl aspect-[2/1] overflow-hidden rounded-2xl border border-white/10 bg-[#121216] shadow-2xl transition-transform duration-500"
            style={mode === '3d' ? { transform: 'rotateX(34deg) scale(0.95)' } : undefined}
          >
            {/* Dark World Basemap Grid (2x1 OpenStreetMap z=1 tiles with dark obsidian filter — 100% free) */}
            <div
              className="pointer-events-none absolute inset-0 grid grid-cols-2 grid-rows-1 opacity-85"
              style={{ filter: 'invert(1) hue-rotate(180deg) brightness(0.84) contrast(1.1) saturate(0.65)' }}
            >
              <img src="https://tile.openstreetmap.org/1/0/0.png" alt="" className="h-full w-full object-cover" />
              <img src="https://tile.openstreetmap.org/1/1/0.png" alt="" className="h-full w-full object-cover" />
            </div>

            {/* Routes & Markers SVG */}
            <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full">
              {/* Sequential route arcs between all points */}
              {projected.slice(1).map((p, idx) => {
                const prev = projected[idx];
                const mx = (prev.x + p.x) / 2;
                const my = Math.min(prev.y, p.y) - 36;
                return (
                  <path
                    key={`arc-${prev.id}-${p.id}`}
                    d={`M ${prev.x} ${prev.y} Q ${mx} ${my} ${p.x} ${p.y}`}
                    fill="none"
                    stroke="rgba(108, 140, 213, 0.45)"
                    strokeWidth="1.6"
                    strokeDasharray="5 4"
                  />
                );
              })}

              {/* Highlighted distance arc between Point A and Point B */}
              {pointA && pointB && pointA.id !== pointB.id && (() => {
                const a = projected.find((p) => p.id === pointA.id);
                const b = projected.find((p) => p.id === pointB.id);
                if (!a || !b) return null;
                const mx = (a.x + b.x) / 2;
                const my = Math.min(a.y, b.y) - 55;
                return (
                  <path
                    d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
                    fill="none"
                    stroke="#fbbf24"
                    strokeWidth="2.6"
                  />
                );
              })()}

              {/* Markers */}
              {projected.map((p) => {
                const isA = p.id === pointAId;
                const isB = p.id === pointBId;
                const color = isA || isB ? '#fbbf24' : '#6c8cd5';
                return (
                  <g
                    key={p.id}
                    onClick={() => handleMarkerClick(p.id)}
                    className="cursor-pointer"
                  >
                    <circle cx={p.x} cy={p.y} r={14} fill={`${color}30`} />
                    <circle cx={p.x} cy={p.y} r={6} fill={color} stroke="#141416" strokeWidth="2" />
                    <text
                      x={p.x + 10}
                      y={p.y + 4}
                      fill="#f4f4f5"
                      fontSize="12"
                      fontFamily="ui-monospace, monospace"
                    >
                      {p.label.slice(0, 26)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}

        {/* Distance & Travel Time Calculator Pill */}
        {maps.length >= 2 && (
          <div className="liquid-glass-pill absolute bottom-5 left-5 z-20 w-80 rounded-2xl p-3.5 text-xs text-zinc-200">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-white">
              <Navigation className="h-3.5 w-3.5 text-amber-400" />
              Расстояние и время в пути
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={pointAId}
                onChange={(e) => setPointAId(e.target.value)}
                className="rounded-lg border border-white/10 bg-[#141416] px-2 py-1 text-[11px] text-zinc-200 outline-none"
              >
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </select>
              <select
                value={pointBId}
                onChange={(e) => setPointBId(e.target.value)}
                className="rounded-lg border border-white/10 bg-[#141416] px-2 py-1 text-[11px] text-zinc-200 outline-none"
              >
                <option value="">Точка B…</option>
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </select>
            </div>
            {travel ? (
              <div className="mt-2.5 flex items-center justify-between rounded-xl bg-black/35 px-3 py-2 font-mono text-[11px]">
                <span className="font-semibold text-amber-300">{travel.km} км</span>
                <span className="flex items-center gap-1 text-zinc-300" title="Оценка перелёта (~850 км/ч)">
                  <Plane className="h-3 w-3 text-[#6c8cd5]" /> ~{travel.flightHours} ч
                </span>
                <span className="flex items-center gap-1 text-zinc-300" title="Оценка на авто (~80 км/ч)">
                  <Car className="h-3 w-3 text-emerald-400" /> ~{travel.driveHours} ч
                </span>
              </div>
            ) : (
              <p className="mt-2 text-[11px] text-zinc-500">Выберите 2 разные точки на карте.</p>
            )}
          </div>
        )}

        {/* Right List of Points (click to focus on 2D board) */}
        {maps.length > 0 && (
          <div className="liquid-glass-pill absolute bottom-5 right-5 z-20 max-h-52 w-64 overflow-y-auto wb-scroll rounded-2xl p-2.5 text-xs">
            <div className="px-1.5 pb-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
              Точки на доске
            </div>
            <div className="space-y-1">
              {maps.map((m) => (
                <div key={m.id} className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-white/10">
                  <button
                    type="button"
                    onClick={() => handleMarkerClick(m.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-[11.5px] font-medium text-zinc-100">{m.label}</div>
                    <div className="font-mono text-[10px] text-zinc-500">
                      {m.lat.toFixed(4)}, {m.lon.toFixed(4)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => { onFocusCard(m.id); onClose(); }}
                    title="Перейти к карточке на доске"
                    className="ml-1 rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
