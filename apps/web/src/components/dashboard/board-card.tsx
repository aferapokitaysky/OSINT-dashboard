'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  FileText,
  Folder,
  FolderInput,
  Link2,
  MoreVertical,
  Star,
  Trash2,
} from 'lucide-react';
import { api, type Investigation } from '@/lib/api';
import {
  getBoardFolder,
  isBoardFavorite,
  toggleFavoriteTag,
  withBoardFolder,
} from '@/lib/folders';

export function BoardCard({
  item,
  folders,
}: {
  item: Investigation;
  folders: string[];
}) {
  const client = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const fav = isBoardFavorite(item);
  const currentFolder = getBoardFolder(item);

  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const updateMut = useMutation({
    mutationFn: (tags: string[]) => api.updateInvestigation(item.id, { tags }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['investigations'] });
      setMenuOpen(false);
    },
  });

  const deleteMut = useMutation({
    mutationFn: () => api.deleteInvestigation(item.id),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['investigations'] });
      setMenuOpen(false);
    },
  });

  const dateStr = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(item.updatedAt));

  return (
    <div className="wb-card group relative flex flex-col rounded-xl bg-[#18181b] transition hover:border-white/20">
      {/* Mini Graph Preview Thumbnail (matches screenshot) */}
      <Link
        href={`/investigations/${item.id}`}
        className="relative flex h-28 w-full items-center justify-center overflow-hidden rounded-t-xl border-b border-white/[0.05] bg-[#141416]/70"
      >
        <svg viewBox="0 0 220 96" className="h-24 w-48 opacity-75 transition group-hover:opacity-100">
          <path d="M 92 26 C 110 26, 110 42, 128 42" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
          <path d="M 92 48 C 110 48, 110 42, 128 42" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
          <path d="M 92 48 C 102 60, 102 70, 92 74" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="1.2" />
          <rect x="64" y="18" width="28" height="16" rx="3" fill="#202024" stroke="rgba(255,255,255,0.12)" />
          <rect x="60" y="40" width="32" height="16" rx="3" fill="#202024" stroke="rgba(255,255,255,0.16)" />
          <rect x="128" y="34" width="32" height="16" rx="3" fill="#202024" stroke="rgba(255,255,255,0.12)" />
          <rect x="66" y="66" width="26" height="15" rx="3" fill="#202024" stroke="rgba(255,255,255,0.1)" />
          <line x1="70" y1="26" x2="86" y2="26" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="66" y1="48" x2="86" y2="48" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="134" y1="42" x2="154" y2="42" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="72" y1="73" x2="86" y2="73" stroke="rgba(255,255,255,0.25)" strokeWidth="1.5" strokeLinecap="round" />
        </svg>

        {currentFolder && (
          <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1c1c20]/90 px-2 py-0.5 text-[10px] text-zinc-400">
            <Folder className="h-3 w-3 text-zinc-500" />
            {currentFolder}
          </span>
        )}
      </Link>

      {/* Top-right ⋮ menu button */}
      <div ref={menuRef} className="absolute right-2 top-2 z-20">
        <div className="flex items-center gap-0.5">
          {fav && (
            <button
              type="button"
              onClick={() => updateMut.mutate(toggleFavoriteTag(item.tags))}
              title="Убрать из избранного"
              className="rounded-md p-1 text-amber-400 transition hover:bg-[#27272c]"
            >
              <Star className="h-3.5 w-3.5 fill-amber-400" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="rounded-md p-1 text-zinc-400 transition hover:bg-[#27272c] hover:text-white"
            aria-label="Меню доски"
          >
            <MoreVertical className="h-3.5 w-3.5" />
          </button>
        </div>

        {menuOpen && (
          <div className="wb-select-pop absolute right-0 top-8 z-40 w-48 rounded-xl border border-white/[0.09] bg-[#1c1c20] p-1.5 text-xs text-zinc-200 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.8)]">
            <button
              type="button"
              onClick={() => updateMut.mutate(toggleFavoriteTag(item.tags))}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 transition hover:bg-[#27272c]"
            >
              <Star className={`h-3.5 w-3.5 ${fav ? 'fill-amber-400 text-amber-400' : 'text-zinc-400'}`} />
              {fav ? 'Убрать из избранного' : 'В избранное'}
            </button>

            <div className="my-1 border-t border-white/[0.07] pt-1">
              <p className="px-2.5 py-1 text-[10px] text-zinc-500">Переместить в папку</p>
              {currentFolder && (
                <button
                  type="button"
                  onClick={() => updateMut.mutate(withBoardFolder(item.tags, null))}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-zinc-400 transition hover:bg-[#27272c] hover:text-white"
                >
                  <FolderInput className="h-3.5 w-3.5" /> Без папки
                </button>
              )}
              {folders.map((folder) => (
                <button
                  key={folder}
                  type="button"
                  onClick={() => updateMut.mutate(withBoardFolder(item.tags, folder))}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 transition hover:bg-[#27272c] ${
                    currentFolder === folder ? 'text-white font-medium bg-[#27272c]/70' : 'text-zinc-300'
                  }`}
                >
                  <Folder className="h-3.5 w-3.5 text-zinc-400" />
                  <span className="truncate">{folder}</span>
                </button>
              ))}
              {folders.length === 0 && (
                <p className="px-2.5 py-1 text-[11px] text-zinc-600">Создайте папку слева</p>
              )}
            </div>

            <div className="my-1 border-t border-white/[0.07] pt-1">
              <button
                type="button"
                onClick={() => deleteMut.mutate()}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-rose-300 transition hover:bg-rose-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" /> Удалить доску
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Card Footer (title + compact stats + date) */}
      <Link href={`/investigations/${item.id}`} className="flex flex-1 flex-col justify-between p-3.5">
        <p className="truncate text-[13px] font-semibold text-zinc-100 group-hover:text-white">
          {item.title}
        </p>
        <div className="mt-2.5 flex items-center justify-between text-[11px] text-zinc-500">
          <div className="flex items-center gap-3 font-mono">
            <span className="inline-flex items-center gap-1" title="Сущности">
              <Activity className="h-3 w-3" /> {item.counts.entities}
            </span>
            <span className="inline-flex items-center gap-1" title="Находки">
              <Link2 className="h-3 w-3" /> {item.counts.findings}
            </span>
            <span className="inline-flex items-center gap-1" title="Улики">
              <FileText className="h-3 w-3" /> {item.counts.evidence}
            </span>
          </div>
          <span className="font-mono text-[10.5px]">{dateStr}</span>
        </div>
      </Link>
    </div>
  );
}
