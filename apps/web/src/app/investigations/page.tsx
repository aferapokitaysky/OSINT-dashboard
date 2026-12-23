'use client';

import { FormEvent, Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Folder, FolderPlus, Plus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { getAllFolders, getBoardFolder, loadStoredFolders, saveStoredFolders } from '@/lib/folders';
import { BOARD_TEMPLATES } from '@/lib/board-templates';
import { BoardCard } from '@/components/dashboard/board-card';
import { Button, EmptyState, QueryError, Skeleton } from '@/components/ui/primitives';

function BoardsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const client = useQueryClient();
  const activeFolder = searchParams.get('folder');

  const [creatingBoard, setCreatingBoard] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [templateId, setTemplateId] = useState('blank');
  const [folderName, setFolderName] = useState('');
  const [folderTick, setFolderTick] = useState(0);

  const list = useQuery({ queryKey: ['investigations'], queryFn: () => api.investigations() });

  useEffect(() => {
    const onChange = () => setFolderTick((t) => t + 1);
    window.addEventListener('osint:folders-changed', onChange);
    return () => window.removeEventListener('osint:folders-changed', onChange);
  }, []);

  const allItems = useMemo(() => list.data?.items ?? [], [list.data]);
  const folders = useMemo(() => {
    void folderTick;
    return getAllFolders(allItems);
  }, [allItems, folderTick]);

  const visibleItems = useMemo(
    () => (activeFolder ? allItems.filter((b) => getBoardFolder(b) === activeFolder) : allItems),
    [allItems, activeFolder],
  );

  const createBoard = useMutation({
    mutationFn: async () => {
      const created = await api.createInvestigation({
        title: title.trim(),
        description: description.trim() || undefined,
        tags: activeFolder ? [`folder:${activeFolder}`] : [],
      });
      const tpl = BOARD_TEMPLATES.find((t) => t.id === templateId);
      if (tpl && tpl.notes.length > 0) {
        await api.saveGraph(created.id, {
          notes: tpl.notes.map((n) => ({ ...n, id: `${n.id}-${Date.now()}` })),
          positions: {},
          maps: [],
          manualEdges: [],
          hiddenIds: [],
          cardColors: {},
          clusters: [],
          strokes: [],
        }).catch(() => null);
      }
      return created;
    },
    onSuccess: (created) => {
      client.invalidateQueries({ queryKey: ['investigations'] });
      setTitle('');
      setDescription('');
      setTemplateId('blank');
      setCreatingBoard(false);
      router.push(`/investigations/${created.id}`);
    },
  });

  function submitBoard(e: FormEvent) {
    e.preventDefault();
    if (title.trim()) createBoard.mutate();
  }

  function submitFolder(e: FormEvent) {
    e.preventDefault();
    const trimmed = folderName.trim();
    if (!trimmed) return;
    saveStoredFolders([...loadStoredFolders(), trimmed]);
    setFolderName('');
    setCreatingFolder(false);
    router.push(`/investigations?folder=${encodeURIComponent(trimmed)}`);
  }

  return (
    <div className="mx-auto max-w-[1400px] animate-fade-up space-y-6 pb-12">
      {/* Header matching Screenshot 2 */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            {activeFolder ? `Папка: ${activeFolder} (${visibleItems.length})` : `Мои доски (${visibleItems.length})`}
          </h1>
          <p className="mt-1 text-xs text-zinc-500">
            {activeFolder
              ? 'Все доски и расследования внутри этой папки'
              : 'Все сохранённые интерактивные проекты и расследования'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => { setCreatingFolder((v) => !v); setCreatingBoard(false); }}>
            <FolderPlus className="h-3.5 w-3.5" /> Новая папка
          </Button>
          <button
            type="button"
            onClick={() => { setCreatingBoard((v) => !v); setCreatingFolder(false); }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6c8cd5] px-4 py-2 text-xs font-semibold text-white shadow-md shadow-[#6c8cd5]/20 transition hover:bg-[#7d9ce0]"
          >
            {creatingBoard ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {creatingBoard ? 'Отмена' : 'Создать доску'}
          </button>
        </div>
      </div>

      {/* Folder tabs strip */}
      {folders.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => router.push('/investigations')}
            className={`rounded-lg px-3 py-1.5 text-xs transition ${
              !activeFolder ? 'bg-[#27272c] text-white font-medium' : 'text-zinc-400 hover:bg-[#202024] hover:text-zinc-200'
            }`}
          >
            Все доски ({allItems.length})
          </button>
          {folders.map((folder) => {
            const count = allItems.filter((b) => getBoardFolder(b) === folder).length;
            const active = activeFolder === folder;
            return (
              <button
                key={folder}
                type="button"
                onClick={() => router.push(`/investigations?folder=${encodeURIComponent(folder)}`)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition ${
                  active ? 'bg-[#27272c] text-white font-medium' : 'text-zinc-400 hover:bg-[#202024] hover:text-zinc-200'
                }`}
              >
                <Folder className="h-3.5 w-3.5 text-zinc-500" />
                {folder} <span className="font-mono text-[10px] text-zinc-500">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Inline Create Folder form */}
      {creatingFolder && (
        <form onSubmit={submitFolder} className="glass-panel animate-scale-up flex flex-wrap items-center gap-3 p-4">
          <input
            value={folderName}
            onChange={(e) => setFolderName(e.target.value)}
            placeholder="Название папки (например: Кейсы 2026)"
            className="field max-w-sm"
            autoFocus
            required
          />
          <Button type="submit">Создать папку</Button>
          <Button type="button" variant="ghost" onClick={() => setCreatingFolder(false)}>Отмена</Button>
        </form>
      )}

      {/* Inline Create Board form */}
      {creatingBoard && (
        <form onSubmit={submitBoard} className="glass-panel animate-scale-up grid gap-3 p-4 md:grid-cols-[1fr_1fr_auto]">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={activeFolder ? `Новая доска в папке «${activeFolder}»` : 'Название доски'}
            className="field"
            autoFocus
            required
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Описание (необязательно)"
            className="field"
          />
          <Button type="submit" loading={createBoard.isPending}>Создать и открыть</Button>
          <div className="flex flex-wrap items-center gap-1.5 md:col-span-3">
            <span className="mr-1 text-[11px] text-zinc-500">Шаблон:</span>
            {BOARD_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  setTemplateId(tpl.id);
                  if (!title.trim()) setTitle(tpl.defaultTitle);
                }}
                title={tpl.description}
                className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                  templateId === tpl.id
                    ? 'border-[#6c8cd5] bg-[#6c8cd5]/20 text-white font-medium'
                    : 'border-white/[0.08] bg-[#141416] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tpl.name}
              </button>
            ))}
          </div>
          {createBoard.isError && <p className="text-xs text-rose-300 md:col-span-3">{createBoard.error.message}</p>}
        </form>
      )}

      {list.isLoading && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((x) => <Skeleton key={x} className="h-44" />)}
        </div>
      )}
      {list.isError && <QueryError error={list.error} />}
      {!list.isLoading && !list.isError && visibleItems.length === 0 && (
        <EmptyState
          title={activeFolder ? `В папке «${activeFolder}» пока пусто` : 'Досок пока нет'}
          description={
            activeFolder
              ? 'Нажмите «Создать доску», чтобы создать новую доску прямо в этой папке, или перенесите существующую через меню ⋮.'
              : 'Создайте первую интерактивную доску для OSINT-расследования.'
          }
          action={
            <Button onClick={() => setCreatingBoard(true)}>
              <Plus className="h-3.5 w-3.5" /> Создать доску
            </Button>
          }
        />
      )}

      {visibleItems.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {visibleItems.map((item) => (
            <BoardCard key={item.id} item={item} folders={folders} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function InvestigationsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <BoardsContent />
    </Suspense>
  );
}
