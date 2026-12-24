'use client';

import {
  Search,
  LayoutGrid,
  Layers,
  Database,
  History,
  Settings,
  LogOut,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  FileText,
  Folder,
  Star,
  Upload,
  Bell,
  Trash2,
  Palette,
  HelpCircle,
  Check,
  MoreHorizontal,
  Pencil,
} from 'lucide-react';
import { SettingsModal, applyUiPrefs, loadUiPrefs, type SettingsTab } from '@/components/dashboard/settings-modal';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/components/providers';
import { api, type Investigation } from '@/lib/api';
import {
  getAllFolders,
  getBoardFolder,
  isBoardFavorite,
  loadStoredFolders,
  saveStoredFolders,
  toggleFavoriteTag,
  withBoardFolder,
} from '@/lib/folders';

const navItems = [
  { icon: LayoutGrid, label: 'Главная', href: '/' },
  { icon: Layers, label: 'Мои доски', href: '/investigations' },
  { icon: Search, label: 'Поиск / OSINT', href: '/intelligence' },
  { icon: Database, label: 'Реестр сущностей', href: '/entities' },
  { icon: Upload, label: 'Импорт', href: '/import' },
  { icon: History, label: 'Журнал аудита', href: '/logs' },
  { icon: Settings, label: 'Провайдеры', href: '/settings' },
];

function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session, ready, signOut } = useAuth();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [favOpen, setFavOpen] = useState(true);
  const [foldersOpen, setFoldersOpen] = useState(true);
  const [boardsOpen, setBoardsOpen] = useState(true);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [boardMenuId, setBoardMenuId] = useState<string | null>(null);
  const [renamingBoardId, setRenamingBoardId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [folderTick, setFolderTick] = useState(0);
  const [topSearch, setTopSearch] = useState('');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [themeSubOpen, setThemeSubOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('profile');
  const [themeMode, setThemeMode] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    const p = loadUiPrefs();
    applyUiPrefs(p);
    setThemeMode(p.theme);
  }, []);

  const isBoardPage = /^\/investigations\/[^/]+$/.test(pathname);
  const activeFolder = pathname === '/investigations' ? searchParams.get('folder') : null;

  const boards = useQuery({
    queryKey: ['investigations'],
    queryFn: () => api.investigations(),
    enabled: Boolean(session),
  });

  useEffect(() => {
    const onChange = () => setFolderTick((t) => t + 1);
    window.addEventListener('osint:folders-changed', onChange);
    return () => window.removeEventListener('osint:folders-changed', onChange);
  }, []);

  useEffect(() => {
    if (ready && !session && pathname !== '/login') router.replace('/login');
  }, [pathname, ready, router, session]);

  const items = useMemo(() => boards.data?.items ?? [], [boards.data]);
  const favorites = useMemo(() => items.filter(isBoardFavorite), [items]);
  const folders = useMemo(() => {
    void folderTick;
    return getAllFolders(items);
  }, [items, folderTick]);

  const searchResults = useMemo(() => {
    const q = topSearch.trim().toLowerCase();
    if (!q) return [];
    return items.filter((b) => b.title.toLowerCase().includes(q)).slice(0, 6);
  }, [items, topSearch]);

  function handleCreateFolder() {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    const next = [...loadStoredFolders(), trimmed];
    saveStoredFolders(next);
    setNewFolderName('');
    setCreatingFolder(false);
    router.push(`/investigations?folder=${encodeURIComponent(trimmed)}`);
  }

  function handleDeleteFolder(name: string) {
    const next = loadStoredFolders().filter((f) => f !== name);
    saveStoredFolders(next);
    if (activeFolder === name) router.push('/investigations');
  }

  const updateBoardMut = useMutation({
    mutationFn: (payload: { id: string; title?: string; tags?: string[] }) =>
      api.updateInvestigation(payload.id, { title: payload.title, tags: payload.tags }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['investigations'] });
      queryClient.invalidateQueries({ queryKey: ['investigation', vars.id] });
    },
  });

  const deleteBoardMut = useMutation({
    mutationFn: (id: string) => api.deleteInvestigation(id),
    onSuccess: (_data, id) => {
      setBoardMenuId(null);
      setConfirmDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ['investigations'] });
      if (pathname === `/investigations/${id}`) {
        router.push('/investigations');
      }
    },
  });

  function commitBoardRename(b: Investigation) {
    const trimmed = renameDraft.trim();
    setRenamingBoardId(null);
    if (!trimmed || trimmed === b.title) return;
    updateBoardMut.mutate({ id: b.id, title: trimmed });
  }

  if (pathname === '/login') return <>{children}</>;
  if (!ready || !session) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#141416] text-xs text-zinc-400">
        Загрузка рабочего пространства…
      </main>
    );
  }

  const initials = (session.name || session.email || 'A').slice(0, 1).toUpperCase();

  return (
    <div className="min-h-screen bg-[#141416] text-[#ececef]">
      <button
        onClick={() => setMobileOpen(!mobileOpen)}
        className="fixed left-3 top-2.5 z-50 rounded-lg border border-white/[0.09] bg-[#1c1c20] p-2 text-zinc-200 lg:hidden"
        aria-label="Переключить меню"
      >
        {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
      </button>

      {/* Left Sidebar (#111113 matching screenshots) */}
      <aside
        className={cn(
          'fixed left-0 top-0 bottom-0 z-40 flex flex-col border-r border-white/[0.06] bg-[#111113] transition-all duration-200',
          collapsed ? 'w-[60px]' : 'w-[240px]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        )}
      >
        {/* Brand header */}
        <div className="flex h-12 items-center justify-between border-b border-white/[0.06] px-3.5">
          <Link href="/" className="flex items-center gap-2 overflow-hidden">
            {collapsed ? (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.09] bg-[#202024] font-mono text-[11px] font-bold text-white">
                0x
              </div>
            ) : (
              <img
                src="/logo-0xdash.png"
                alt="0xDash"
                className="h-8 w-auto max-w-[155px] object-contain object-left select-none"
              />
            )}
          </Link>
        </div>

        {/* Collapse edge toggle */}
        <button
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? 'Развернуть панель' : 'Свернуть панель'}
          className="hidden lg:flex absolute -right-3 top-1/2 -translate-y-1/2 z-50 h-9 w-5 items-center justify-center rounded-r-md border border-l-0 border-white/[0.08] bg-[#1c1c20] text-zinc-400 transition hover:bg-[#27272c] hover:text-white"
        >
          {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
        </button>

        {/* Primary nav */}
        <nav className="px-2 py-2.5 space-y-0.5">
          {navItems.map((item) => {
            const active = pathname === item.href && !activeFolder;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? item.label : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors',
                  active
                    ? 'bg-[#202024] text-white font-medium'
                    : 'text-zinc-400 hover:bg-[#202024]/60 hover:text-zinc-100',
                  collapsed && 'justify-center px-0 py-2',
                )}
              >
                <item.icon className={cn('h-4 w-4 shrink-0', active ? 'text-[#98aee2]' : 'text-zinc-500')} />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Scrollable Favorites / Folders / Boards sections */}
        {!collapsed && (
          <div className="flex-1 overflow-y-auto wb-scroll border-t border-white/[0.06] px-2.5 py-2.5 space-y-4">
            {/* Избранное */}
            <div>
              <button
                type="button"
                onClick={() => setFavOpen((v) => !v)}
                className="mb-1 flex w-full items-center gap-1 px-1.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-300"
              >
                <span>Избранное</span>
                <ChevronDown className={cn('h-3 w-3 transition-transform', !favOpen && '-rotate-90')} />
              </button>
              {favOpen && (
                favorites.length === 0 ? (
                  <p className="px-1.5 py-1 text-[11px] leading-4 text-zinc-600">
                    Отметьте доску звёздочкой — она появится здесь
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {favorites.map((b) => (
                      <Link
                        key={b.id}
                        href={`/investigations/${b.id}`}
                        className="flex items-center gap-2 rounded-lg px-2 py-1 text-[12px] text-zinc-300 transition hover:bg-[#202024] hover:text-white"
                      >
                        <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />
                        <span className="truncate">{b.title}</span>
                      </Link>
                    ))}
                  </div>
                )
              )}
            </div>

            {/* Папки */}
            <div>
              <button
                type="button"
                onClick={() => setFoldersOpen((v) => !v)}
                className="mb-1 flex w-full items-center gap-1 px-1.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-300"
              >
                <span>Папки</span>
                <ChevronDown className={cn('h-3 w-3 transition-transform', !foldersOpen && '-rotate-90')} />
              </button>
              {foldersOpen && (
                <div className="space-y-0.5">
                  {folders.map((folder) => {
                    const count = items.filter((b) => getBoardFolder(b) === folder).length;
                    const active = activeFolder === folder;
                    return (
                      <div
                        key={folder}
                        className={cn(
                          'group flex items-center justify-between rounded-lg px-2 py-1.5 text-[12px] transition',
                          active ? 'bg-[#202024] text-white font-medium' : 'text-zinc-400 hover:bg-[#202024]/60 hover:text-zinc-100',
                        )}
                      >
                        <Link
                          href={`/investigations?folder=${encodeURIComponent(folder)}`}
                          onClick={() => setMobileOpen(false)}
                          className="flex min-w-0 flex-1 items-center gap-2"
                        >
                          <Folder className={cn('h-3.5 w-3.5 shrink-0', active ? 'text-[#98aee2]' : 'text-zinc-500')} />
                          <span className="truncate">{folder}</span>
                        </Link>
                        <div className="flex items-center gap-1">
                          <span className="font-mono text-[10px] text-zinc-600">{count}</span>
                          {count === 0 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteFolder(folder)}
                              title="Удалить пустую папку"
                              className="hidden rounded p-0.5 text-zinc-500 hover:bg-white/10 hover:text-rose-300 group-hover:block"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {creatingFolder ? (
                    <div className="mt-1 flex items-center gap-1 px-1">
                      <input
                        autoFocus
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCreateFolder();
                          if (e.key === 'Escape') { setCreatingFolder(false); setNewFolderName(''); }
                        }}
                        placeholder="Имя папки…"
                        className="w-full rounded-md border border-white/15 bg-[#18181b] px-2 py-1 text-xs text-white outline-none focus:border-[#6c8cd5]"
                      />
                      <button
                        type="button"
                        onClick={handleCreateFolder}
                        className="rounded-md bg-[#27272c] px-2 py-1 text-[11px] text-zinc-200 hover:bg-[#323238]"
                      >
                        ОК
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCreatingFolder(true)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] text-zinc-500 transition hover:bg-[#202024]/60 hover:text-zinc-200"
                    >
                      <Plus className="h-3.5 w-3.5" /> Новая папка
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Доски */}
            <div>
              <button
                type="button"
                onClick={() => setBoardsOpen((v) => !v)}
                className="mb-1 flex w-full items-center gap-1 px-1.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-300"
              >
                <span>Доски</span>
                <ChevronDown className={cn('h-3 w-3 transition-transform', !boardsOpen && '-rotate-90')} />
              </button>
              {boardsOpen && (
                <div className="space-y-0.5">
                  {items.slice(0, 12).map((b) => {
                    const active = pathname === `/investigations/${b.id}`;
                    const fav = isBoardFavorite(b);
                    const menuOpen = boardMenuId === b.id;
                    const isRenaming = renamingBoardId === b.id;
                    const currentFolder = getBoardFolder(b);
                    return (
                      <div key={b.id} className="group relative">
                        <div
                          className={cn(
                            'flex items-center gap-1 rounded-lg px-2 py-1.5 text-[12px] transition-colors',
                            active || menuOpen
                              ? 'bg-[#202024] text-white font-medium'
                              : 'text-zinc-400 hover:bg-[#202024]/70 hover:text-zinc-100',
                          )}
                        >
                          {isRenaming ? (
                            <input
                              autoFocus
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={() => commitBoardRename(b)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitBoardRename(b);
                                if (e.key === 'Escape') setRenamingBoardId(null);
                              }}
                              className="w-full rounded border border-[#6c8cd5] bg-[#141416] px-1.5 py-0.5 text-xs text-white outline-none"
                            />
                          ) : (
                            <>
                              <Link
                                href={`/investigations/${b.id}`}
                                onClick={() => { setMobileOpen(false); setBoardMenuId(null); }}
                                className="flex min-w-0 flex-1 items-center gap-2"
                              >
                                <FileText className={cn('h-3.5 w-3.5 shrink-0', active ? 'text-zinc-200' : 'text-zinc-500')} />
                                <span className="truncate">{b.title}</span>
                              </Link>
                              <div className={cn('flex shrink-0 items-center gap-0.5 transition-opacity', menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    updateBoardMut.mutate({ id: b.id, tags: toggleFavoriteTag(b.tags) });
                                  }}
                                  title={fav ? 'Убрать из избранного' : 'В избранное'}
                                  className={cn(
                                    'rounded-md p-1 transition hover:bg-white/10',
                                    fav ? 'text-amber-400' : 'text-zinc-400 hover:text-zinc-100',
                                  )}
                                >
                                  <Star className={cn('h-3.5 w-3.5', fav && 'fill-amber-400')} />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setConfirmDeleteId(null);
                                    setBoardMenuId(menuOpen ? null : b.id);
                                  }}
                                  title="Действия с доской"
                                  className={cn(
                                    'rounded-md p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white',
                                    menuOpen && 'bg-white/10 text-white',
                                  )}
                                >
                                  <MoreHorizontal className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        {menuOpen && (
                          <>
                            <div
                              onClick={() => { setBoardMenuId(null); setConfirmDeleteId(null); }}
                              className="fixed inset-0 z-40"
                            />
                            <div className="wb-select-pop absolute left-1 right-1 top-[calc(100%+4px)] z-50 rounded-xl border border-white/[0.09] bg-[#1c1c20] p-1.5 text-xs text-zinc-200 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85)]">
                              <button
                                type="button"
                                onClick={() => {
                                  setBoardMenuId(null);
                                  setRenameDraft(b.title);
                                  setRenamingBoardId(b.id);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition hover:bg-[#27272c] hover:text-white"
                              >
                                <Pencil className="h-3.5 w-3.5 text-zinc-400" />
                                <span>Переименовать</span>
                              </button>

                              {folders.length > 0 && (
                                <div className="mt-0.5 border-t border-white/[0.06] pt-1">
                                  <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                                    Папка
                                  </div>
                                  {folders.map((folder) => {
                                    const inFolder = currentFolder === folder;
                                    return (
                                      <button
                                        key={folder}
                                        type="button"
                                        onClick={() => {
                                          updateBoardMut.mutate({
                                            id: b.id,
                                            tags: withBoardFolder(b.tags, inFolder ? null : folder),
                                          });
                                          setBoardMenuId(null);
                                        }}
                                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition hover:bg-[#27272c]"
                                      >
                                        <span className="flex items-center gap-2 truncate">
                                          <Folder className="h-3 w-3 shrink-0 text-zinc-400" />
                                          <span className="truncate">{folder}</span>
                                        </span>
                                        {inFolder && <Check className="h-3 w-3 shrink-0 text-[#98aee2]" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}

                              <div className="my-1 h-px bg-white/[0.07]" />

                              {confirmDeleteId === b.id ? (
                                <div className="flex items-center gap-1 px-1 py-0.5">
                                  <button
                                    type="button"
                                    disabled={deleteBoardMut.isPending}
                                    onClick={() => deleteBoardMut.mutate(b.id)}
                                    className="flex-1 rounded-lg bg-rose-500/90 px-2 py-1.5 text-[11px] font-semibold text-white transition hover:bg-rose-500"
                                  >
                                    {deleteBoardMut.isPending ? 'Удаление…' : 'Подтвердить'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="rounded-lg bg-[#27272c] px-2 py-1.5 text-[11px] text-zinc-300 hover:text-white"
                                  >
                                    Отмена
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(b.id)}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-rose-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>Удалить</span>
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                  {items.length === 0 && (
                    <p className="px-2 py-1 text-[11px] text-zinc-600">Пока нет досок</p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* User profile footer + Popover Menu (matches Screenshot 1) */}
        <div className="relative mt-auto border-t border-white/[0.06] p-2.5">
          {profileMenuOpen && (
            <div className="wb-select-pop absolute bottom-[calc(100%+8px)] left-2 right-2 z-50 rounded-2xl border border-white/[0.09] bg-[#1c1c20] p-2 text-xs text-zinc-200 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.85)]">
              <button
                type="button"
                onClick={() => { setProfileMenuOpen(false); setSettingsTab('profile'); setSettingsOpen(true); }}
                className="flex w-full items-center gap-2.5 rounded-xl p-2 text-left transition hover:bg-[#27272c]"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#7e635b] text-sm font-medium text-white">
                  {initials.toLowerCase()}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-white">{session.name || 'Admin'}</p>
                  <p className="text-[11px] text-zinc-500">Мой профиль</p>
                </div>
              </button>

              <div className="my-1.5 h-px bg-white/[0.07]" />

              <button
                type="button"
                onClick={() => setThemeSubOpen((v) => !v)}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 transition hover:bg-[#27272c]"
              >
                <span className="flex items-center gap-2.5">
                  <Palette className="h-4 w-4 text-zinc-400" />
                  {themeMode === 'dark' ? 'Чёрная тема' : 'Белая тема'}
                </span>
                <ChevronDown className={cn('h-3.5 w-3.5 text-zinc-500 transition-transform', themeSubOpen && 'rotate-180')} />
              </button>

              {themeSubOpen && (
                <div className="mb-1 ml-6 space-y-0.5 border-l border-white/[0.08] pl-2">
                  {(['dark', 'light'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        const p = { ...loadUiPrefs(), theme: t };
                        applyUiPrefs(p);
                        setThemeMode(t);
                        setThemeSubOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[11.5px] text-zinc-300 hover:bg-[#27272c] hover:text-white"
                    >
                      <span>{t === 'dark' ? 'Чёрная тема' : 'Белая тема'}</span>
                      {themeMode === t && <Check className="h-3 w-3 text-emerald-400" />}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => { setProfileMenuOpen(false); setSettingsTab('appearance'); setSettingsOpen(true); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 transition hover:bg-[#27272c]"
              >
                <Settings className="h-4 w-4 text-zinc-400" />
                Настройки
              </button>

              <button
                type="button"
                onClick={() => { setProfileMenuOpen(false); setSettingsTab('help'); setSettingsOpen(true); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 transition hover:bg-[#27272c]"
              >
                <HelpCircle className="h-4 w-4 text-zinc-400" />
                Условия использования
              </button>

              <div className="my-1.5 h-px bg-white/[0.07]" />

              <button
                type="button"
                onClick={() => { setProfileMenuOpen(false); void signOut().then(() => router.replace('/login')); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-rose-400 transition hover:bg-rose-500/15"
              >
                <LogOut className="h-4 w-4" />
                Выйти
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setProfileMenuOpen((v) => !v)}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition hover:bg-[#202024]',
              collapsed && 'justify-center',
            )}
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#7e635b] text-xs font-medium text-white">
              {initials.toLowerCase()}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-zinc-200">{session.name || 'Admin'}</p>
                <p className="truncate text-[10px] text-zinc-500">Профиль и настройки</p>
              </div>
            )}
            {!collapsed && <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
          </button>
        </div>
      </aside>

      <SettingsModal open={settingsOpen} initialTab={settingsTab} onClose={() => setSettingsOpen(false)} />

      {mobileOpen && (
        <button
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          aria-label="Закрыть меню"
        />
      )}

      <main
        className={cn(
          'min-h-screen transition-all duration-200',
          collapsed ? 'lg:ml-[60px]' : 'lg:ml-[240px]',
          isBoardPage ? 'h-screen overflow-hidden p-0' : 'flex flex-col',
        )}
      >
        {/* Top Search Bar on non-board pages (matches Screenshots 1, 2, 3) */}
        {!isBoardPage && (
          <header className="sticky top-0 z-20 flex h-12 items-center justify-between gap-3 border-b border-white/[0.06] bg-[#111113]/95 px-4 pl-14 backdrop-blur lg:px-6">
            <div className="flex items-center gap-2.5 w-full max-w-md">
              {pathname !== '/' && (
                <button
                  type="button"
                  onClick={() => (window.history.length > 1 ? router.back() : router.push('/'))}
                  title="Вернуться назад"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.07] bg-[#1c1c20] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-[#27272c] hover:text-white"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Назад</span>
                </button>
              )}
              <div className="relative w-full max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  value={topSearch}
                  onChange={(e) => setTopSearch(e.target.value)}
                  placeholder="Поиск досок"
                  className="w-full rounded-lg border border-white/[0.06] bg-[#1c1c20] py-1.5 pl-8 pr-3 text-xs text-zinc-200 outline-none placeholder:text-zinc-500 focus:border-[#6c8cd5]"
                />
                {searchResults.length > 0 && (
                  <div className="wb-select-pop absolute left-0 right-0 top-[calc(100%+6px)] z-40 rounded-xl border border-white/[0.09] bg-[#1c1c20] p-1.5 shadow-2xl">
                    {searchResults.map((b) => (
                      <Link
                        key={b.id}
                        href={`/investigations/${b.id}`}
                        onClick={() => setTopSearch('')}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-[#27272c]"
                      >
                        <FileText className="h-3.5 w-3.5 text-zinc-500" />
                        <span className="truncate">{b.title}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <Link
              href="/logs"
              title="Журнал событий"
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-[#202024] hover:text-white"
            >
              <Bell className="h-4 w-4" />
            </Link>
          </header>
        )}

        <div className={isBoardPage ? 'h-full' : 'flex-1 p-5 lg:p-8'}>
          {children}
        </div>
      </main>
    </div>
  );
}

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<main className="grid min-h-screen place-items-center bg-[#141416] text-xs text-zinc-400">Загрузка…</main>}>
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  );
}
