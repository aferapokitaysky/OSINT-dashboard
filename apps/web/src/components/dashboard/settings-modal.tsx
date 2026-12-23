'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Check,
  Copy,
  HelpCircle,
  KeyRound,
  Lock,
  Palette,
  Pencil,
  Plug,
  Share2,
  Shield,
  User,
  X,
  Laptop,
  Loader2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/primitives';

export type SettingsTab = 'profile' | 'appearance' | 'notifications' | 'security' | 'integrations' | 'help';

const PREFS_KEY = 'osint.ui.prefs.v1';

export interface UiPrefs {
  theme: 'dark' | 'light';
  customCursor: boolean;
  lang: 'EN' | 'UA' | 'RU';
  notifications: boolean;
  bio: string;
}

export function loadUiPrefs(): UiPrefs {
  if (typeof window === 'undefined') {
    return { theme: 'dark', customCursor: false, lang: 'RU', notifications: true, bio: '' };
  }
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<UiPrefs>;
    return {
      theme: raw.theme === 'light' ? 'light' : 'dark',
      customCursor: Boolean(raw.customCursor),
      lang: raw.lang === 'EN' || raw.lang === 'UA' ? raw.lang : 'RU',
      notifications: raw.notifications !== false,
      bio: typeof raw.bio === 'string' ? raw.bio : '',
    };
  } catch {
    return { theme: 'dark', customCursor: false, lang: 'RU', notifications: true, bio: '' };
  }
}

export function applyUiPrefs(prefs: UiPrefs) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('custom-cursor-on', prefs.customCursor);
  document.documentElement.classList.toggle('wb-light', prefs.theme === 'light');
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export function SettingsModal({
  open,
  initialTab = 'profile',
  onClose,
}: {
  open: boolean;
  initialTab?: SettingsTab;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [prefs, setPrefs] = useState<UiPrefs>(() => loadUiPrefs());

  // Profile edit state
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Security form state
  const [newNickname, setNewNickname] = useState('');
  const [nickPassword, setNickPassword] = useState('');
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [seedPhrase, setSeedPhrase] = useState<string[] | null>(null);
  const [secMessage, setSecMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const profile = useQuery({
    queryKey: ['auth-me'],
    queryFn: api.me,
    enabled: open,
  });

  const sessions = useQuery({
    queryKey: ['auth-sessions'],
    queryFn: api.sessions,
    enabled: open && tab === 'security',
  });

  const providers = useQuery({
    queryKey: ['providers'],
    queryFn: api.providers,
    enabled: open && tab === 'integrations',
  });

  const updateNickMut = useMutation({
    mutationFn: () => api.updateProfile({ displayName: newNickname.trim(), currentPassword: nickPassword }),
    onSuccess: () => {
      setSecMessage({ kind: 'ok', text: 'Никнейм успешно обновлён' });
      setNewNickname('');
      setNickPassword('');
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
    },
    onError: (err) => setSecMessage({ kind: 'err', text: err instanceof Error ? err.message : 'Ошибка обновления' }),
  });

  const changePassMut = useMutation({
    mutationFn: () => {
      if (newPass !== confirmPass) throw new Error('Новые пароли не совпадают');
      return api.changePassword({ currentPassword: curPass, newPassword: newPass });
    },
    onSuccess: (res) => {
      setSecMessage({ kind: 'ok', text: res.message || 'Пароль изменён' });
      setCurPass('');
      setNewPass('');
      setConfirmPass('');
    },
    onError: (err) => setSecMessage({ kind: 'err', text: err instanceof Error ? err.message : 'Ошибка смены пароля' }),
  });

  const seedMut = useMutation({
    mutationFn: api.generateSeedPhrase,
    onSuccess: (res) => {
      setSeedPhrase(res.phrase);
      setSecMessage({ kind: 'ok', text: 'Seed-фраза сгенерирована — сохраните её сейчас!' });
    },
    onError: (err) => setSecMessage({ kind: 'err', text: err instanceof Error ? err.message : 'Ошибка генерации' }),
  });

  const revokeMut = useMutation({
    mutationFn: () => {
      const currentRefresh = typeof window !== 'undefined' ? localStorage.getItem('osint.refresh-token') ?? undefined : undefined;
      return api.revokeOtherSessions(currentRefresh);
    },
    onSuccess: (res) => {
      setSecMessage({ kind: 'ok', text: `Завершено других сессий: ${res.revokedCount}` });
      queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
    },
    onError: (err) => setSecMessage({ kind: 'err', text: err instanceof Error ? err.message : 'Ошибка' }),
  });

  function updatePref<K extends keyof UiPrefs>(key: K, val: UiPrefs[K]) {
    const next = { ...prefs, [key]: val };
    setPrefs(next);
    applyUiPrefs(next);
  }

  if (!open) return null;

  const user = profile.data;
  const displayName = user?.displayName || 'Admin';
  const initial = displayName.slice(0, 1).toLowerCase();

  const navTabs: Array<{ id: SettingsTab; label: string; icon: React.ElementType }> = [
    { id: 'profile', label: 'Профиль', icon: User },
    { id: 'appearance', label: 'Внешний вид и язык', icon: Palette },
    { id: 'notifications', label: 'Уведомления', icon: Bell },
    { id: 'security', label: 'Безопасность', icon: Shield },
    { id: 'integrations', label: 'Интеграции и ключи', icon: Plug },
    { id: 'help', label: 'Справка', icon: HelpCircle },
  ];

  const activeTitle = navTabs.find((t) => t.id === tab)?.label ?? 'Настройки';

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-scale-up flex h-[640px] max-h-[90vh] w-full max-w-4xl overflow-hidden rounded-2xl border border-white/[0.09] bg-[#18181b] shadow-[0_24px_70px_-14px_rgba(0,0,0,0.85)]"
      >
        {/* Left Navigation Column (matches Screenshots 2–6) */}
        <aside className="flex w-56 shrink-0 flex-col border-r border-white/[0.07] bg-[#141416] p-3">
          <div className="flex flex-col items-center border-b border-white/[0.07] pb-4 pt-3">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#6c8cd5]/60 bg-[#7e635b] text-2xl font-medium text-white">
              {initial}
            </div>
            <p className="mt-2.5 truncate text-xs font-semibold text-zinc-200">{displayName}</p>
          </div>

          <nav className="mt-3 flex-1 space-y-1">
            {navTabs.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { setTab(item.id); setSecMessage(null); }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition ${
                    active
                      ? 'bg-[#202024] text-white font-medium ring-1 ring-white/15'
                      : 'text-zinc-400 hover:bg-[#202024]/60 hover:text-zinc-100'
                  }`}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Content Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-13 items-center justify-between border-b border-white/[0.07] px-6 py-3.5">
            <h2 className="text-sm font-semibold text-white">{activeTitle}</h2>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-[#27272c] hover:text-white"
              aria-label="Закрыть настройки"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="wb-scroll flex-1 overflow-y-auto p-6">
            {/* TAB 1: ПРОФИЛЬ (Screenshot 2) */}
            {tab === 'profile' && (
              <div className="space-y-5">
                <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141416]">
                  <div
                    className="h-24 w-full"
                    style={{ background: 'linear-gradient(125deg, #1b2f6e 0%, #1d4e89 55%, #0f768a 100%)' }}
                  />
                  <div className="px-5 pb-5">
                    <div className="-mt-9 flex h-16 w-16 items-center justify-center rounded-full border-4 border-[#141416] bg-[#7e635b] text-2xl font-medium text-white">
                      {initial}
                    </div>
                    <h3 className="mt-3 text-lg font-semibold text-[#829ddb]">{displayName}</h3>

                    {editingBio ? (
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          autoFocus
                          value={bioDraft}
                          onChange={(e) => setBioDraft(e.target.value)}
                          placeholder="Напишите о себе…"
                          className="field py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => { updatePref('bio', bioDraft.trim()); setEditingBio(false); }}
                          className="rounded-lg bg-[#6c8cd5] px-3 py-1.5 text-xs font-medium text-white"
                        >
                          Сохранить
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-zinc-400">
                        {prefs.bio || 'Пока ничего о себе не написано.'}
                      </p>
                    )}

                    <p className="mt-3 text-xs text-zinc-500">
                      Досок: <b className="text-zinc-200">{user?.stats.boards ?? 0}</b> · Карточек:{' '}
                      <b className="text-zinc-200">{user?.stats.entities ?? 0}</b> · Связей:{' '}
                      <b className="text-zinc-200">{user?.stats.relations ?? 0}</b> · На сайте с{' '}
                      {user ? new Date(user.createdAt).toLocaleDateString('ru-RU') : '—'}
                    </p>

                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(window.location.origin);
                          setCopiedLink(true);
                          setTimeout(() => setCopiedLink(false), 1500);
                        }}
                        className="flex items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#202024] py-2.5 text-xs font-medium text-zinc-200 transition hover:bg-[#27272c]"
                      >
                        {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Share2 className="h-3.5 w-3.5" />}
                        {copiedLink ? 'Ссылка скопирована' : 'Скопировать ссылку'}
                      </button>
                      <button
                        type="button"
                        onClick={() => { setBioDraft(prefs.bio); setEditingBio(true); }}
                        className="flex items-center justify-center gap-2 rounded-xl bg-[#8b85f6] py-2.5 text-xs font-semibold text-white transition hover:bg-[#9b96fa]"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Редактировать
                      </button>
                    </div>

                    <p className="mt-3 flex items-center gap-1.5 text-[11px] text-zinc-500">
                      <Lock className="h-3 w-3" /> Профиль видят только вошедшие в 0xDash.
                    </p>
                  </div>
                </div>

                {/* Details table */}
                <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-[#141416] text-xs">
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-zinc-500">Роль</span>
                    <Badge value={user?.role || 'ADMIN'} />
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-zinc-500">Email</span>
                    <span className="text-zinc-200">{user?.email || '—'}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-zinc-500">Дата регистрации</span>
                    <span className="font-mono text-zinc-300">
                      {user ? new Date(user.createdAt).toLocaleDateString('ru-RU') : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-zinc-500">Последний вход</span>
                    <span className="font-mono text-zinc-300">
                      {user ? new Date(user.lastLoginAt).toLocaleString('ru-RU') : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-zinc-500">ID пользователя</span>
                    <span className="font-mono text-[11px] text-zinc-400">{user?.id || '—'}</span>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: ВНЕШНИЙ ВИД И ЯЗЫК (Screenshot 3) */}
            {tab === 'appearance' && (
              <div className="space-y-6">
                <div>
                  <p className="mb-2.5 text-xs text-zinc-400">Тема оформления</p>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => updatePref('theme', 'dark')}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs transition ${
                        prefs.theme === 'dark'
                          ? 'border-[#6c8cd5] bg-[#141416] text-white'
                          : 'border-white/[0.08] bg-[#141416] text-zinc-400 hover:border-white/20'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="h-3 w-3 rounded-full border border-white/20 bg-[#141416]" />
                        Чёрная тема
                      </span>
                      {prefs.theme === 'dark' && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => updatePref('theme', 'light')}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs transition ${
                        prefs.theme === 'light'
                          ? 'border-[#6c8cd5] bg-[#141416] text-white'
                          : 'border-white/[0.08] bg-[#141416] text-zinc-400 hover:border-white/20'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="h-3 w-3 rounded-full bg-white" />
                        Белая тема
                      </span>
                      {prefs.theme === 'light' && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                    </button>
                  </div>
                </div>

                {/* Кастомный курсор */}
                <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#141416] px-4 py-3.5">
                  <span className="text-xs text-zinc-200">Кастомный курсор</span>
                  <button
                    type="button"
                    onClick={() => updatePref('customCursor', !prefs.customCursor)}
                    className={`relative h-6 w-11 rounded-full transition-colors ${
                      prefs.customCursor ? 'bg-emerald-500' : 'bg-[#2c2c32]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                        prefs.customCursor ? 'left-[22px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>

                {/* Язык интерфейса */}
                <div className="border-t border-white/[0.07] pt-5">
                  <p className="mb-2.5 text-xs text-zinc-400">Язык интерфейса</p>
                  <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#141416] px-4 py-2.5">
                    <span className="text-xs text-zinc-300">English / Українська / Русский</span>
                    <div className="flex items-center gap-1 rounded-full bg-[#202024] p-1">
                      {(['EN', 'UA', 'RU'] as const).map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => updatePref('lang', code)}
                          className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                            prefs.lang === code ? 'bg-[#6c8cd5] text-white' : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {code}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-zinc-500">
                    Язык применяется к интерфейсу. Ваши заметки, названия досок и данные поиска не переводятся — это ваш контент.
                  </p>
                </div>
              </div>
            )}

            {/* TAB 3: УВЕДОМЛЕНИЯ (Screenshot 4) */}
            {tab === 'notifications' && (
              <div className="space-y-4">
                <p className="text-xs text-zinc-400">Уведомления</p>
                <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#141416] px-4 py-3.5">
                  <span className="text-xs text-zinc-200">Показывать всплывающие уведомления в интерфейсе</span>
                  <button
                    type="button"
                    onClick={() => updatePref('notifications', !prefs.notifications)}
                    className={`relative h-6 w-11 rounded-full transition-colors ${
                      prefs.notifications ? 'bg-emerald-500' : 'bg-[#2c2c32]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                        prefs.notifications ? 'left-[22px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>
            )}

            {/* TAB 4: БЕЗОПАСНОСТЬ (Screenshots 5 & 6 — ALL REAL BACKEND) */}
            {tab === 'security' && (
              <div className="space-y-6">
                {secMessage && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                      secMessage.kind === 'ok'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    {secMessage.text}
                  </div>
                )}

                {/* Никнейм */}
                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-zinc-200">Никнейм</h3>
                  <p className="text-xs text-zinc-500">
                    Текущий: <b className="text-zinc-200">{displayName}</b>
                  </p>
                  <input
                    value={newNickname}
                    onChange={(e) => setNewNickname(e.target.value)}
                    placeholder="Новый никнейм…"
                    className="field"
                  />
                  <input
                    type="password"
                    value={nickPassword}
                    onChange={(e) => setNickPassword(e.target.value)}
                    placeholder="Текущий пароль (для подтверждения)"
                    className="field"
                  />
                  <button
                    type="button"
                    disabled={!newNickname.trim() || !nickPassword || updateNickMut.isPending}
                    onClick={() => updateNickMut.mutate()}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#202024] py-2.5 text-xs font-medium text-zinc-200 transition hover:bg-[#27272c] disabled:opacity-45"
                  >
                    {updateNickMut.isPending ? 'Сохранение…' : 'Изменить никнейм'}
                  </button>
                </section>

                {/* Смена пароля */}
                <section className="space-y-2.5 border-t border-white/[0.07] pt-5">
                  <h3 className="text-xs font-semibold text-zinc-200">Смена пароля</h3>
                  <input
                    type="password"
                    value={curPass}
                    onChange={(e) => setCurPass(e.target.value)}
                    placeholder="Текущий пароль"
                    className="field"
                  />
                  <input
                    type="password"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="Новый пароль (минимум 8 символов)"
                    className="field"
                  />
                  <input
                    type="password"
                    value={confirmPass}
                    onChange={(e) => setConfirmPass(e.target.value)}
                    placeholder="Повторите новый пароль"
                    className="field"
                  />
                  <button
                    type="button"
                    disabled={!curPass || !newPass || !confirmPass || changePassMut.isPending}
                    onClick={() => changePassMut.mutate()}
                    className="w-full rounded-xl bg-[#6c8cd5] py-2.5 text-xs font-semibold text-white transition hover:bg-[#7d9ce0] disabled:opacity-45"
                  >
                    {changePassMut.isPending ? 'Сохранение…' : 'Изменить пароль'}
                  </button>
                </section>

                {/* Seed-фраза восстановления */}
                <section className="space-y-2.5 border-t border-white/[0.07] pt-5">
                  <h3 className="text-xs font-semibold text-zinc-200">Seed-фраза восстановления</h3>
                  <p className="text-xs leading-5 text-zinc-500">
                    Сгенерируйте резервную 12-словную фразу восстановления — она будет показана один раз, сохраните её сразу.
                  </p>
                  {seedPhrase ? (
                    <div className="rounded-xl border border-[#6c8cd5]/40 bg-[#141416] p-3.5">
                      <div className="grid grid-cols-3 gap-2 font-mono text-xs text-zinc-200">
                        {seedPhrase.map((word, idx) => (
                          <div key={`${word}-${idx}`} className="rounded-md bg-[#202024] px-2.5 py-1.5">
                            <span className="mr-1.5 text-zinc-500">{idx + 1}.</span>
                            {word}
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(seedPhrase.join(' '));
                          setSecMessage({ kind: 'ok', text: 'Seed-фраза скопирована в буфер обмена' });
                        }}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#27272c] px-3 py-1.5 text-xs text-zinc-200 hover:bg-[#323238]"
                      >
                        <Copy className="h-3.5 w-3.5" /> Копировать фразу
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={seedMut.isPending}
                      onClick={() => seedMut.mutate()}
                      className="w-full rounded-xl bg-[#6c8cd5] py-2.5 text-xs font-semibold text-white transition hover:bg-[#7d9ce0] disabled:opacity-45"
                    >
                      {seedMut.isPending ? 'Генерация…' : 'Получить seed-фразу'}
                    </button>
                  )}
                </section>

                {/* Активные устройства */}
                <section className="space-y-3 border-t border-white/[0.07] pt-5">
                  <h3 className="text-xs font-semibold text-zinc-200">Активные устройства</h3>
                  {sessions.isLoading ? (
                    <div className="flex items-center gap-2 text-xs text-zinc-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Загрузка сессий…
                    </div>
                  ) : !sessions.data?.items.length ? (
                    <p className="text-xs text-zinc-500">Нет данных об активных устройствах.</p>
                  ) : (
                    <div className="space-y-2">
                      {sessions.data.items.map((s) => (
                        <div key={s.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#141416] px-3.5 py-2.5 text-xs">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Laptop className="h-4 w-4 shrink-0 text-zinc-500" />
                            <div className="min-w-0">
                              <p className="truncate text-zinc-200">{s.userAgent || 'Браузер / API клиент'}</p>
                              <p className="font-mono text-[10px] text-zinc-500">
                                {s.ip || 'localhost'} · {new Date(s.createdAt).toLocaleString('ru-RU')}
                              </p>
                            </div>
                          </div>
                          <Badge value="OK" />
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={revokeMut.isPending}
                    onClick={() => revokeMut.mutate()}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#202024] py-2.5 text-xs font-medium text-rose-400 transition hover:bg-rose-500/15 disabled:opacity-45"
                  >
                    {revokeMut.isPending ? 'Завершение…' : 'Выйти на всех других устройствах'}
                  </button>
                </section>
              </div>
            )}

            {/* TAB 5: ИНТЕГРАЦИИ И КЛЮЧИ */}
            {tab === 'integrations' && (
              <div className="space-y-4">
                <p className="text-xs text-zinc-400">
                  API-ключи провайдеров настраиваются на сервере в <code className="text-zinc-200">.env</code> и никогда не передаются в браузер.
                </p>
                <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-[#141416]">
                  {(providers.data ?? []).map((p) => (
                    <div key={p.name} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-zinc-200">{p.displayName}</p>
                        <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                          {p.freeTier || 'Публичный источник'} · {p.supports.join(', ')}
                        </p>
                      </div>
                      <Badge value={p.enabled ? p.status || 'READY' : 'DISABLED'} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 6: СПРАВКА */}
            {tab === 'help' && (
              <div className="space-y-4 text-xs text-zinc-400">
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-4 space-y-2">
                  <p className="font-semibold text-white">Горячие клавиши на доске</p>
                  <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
                    <div><span className="text-zinc-200">V / H / C / P</span> — инструменты</div>
                    <div><span className="text-zinc-200">Space + ЛКМ</span> — панорамирование</div>
                    <div><span className="text-zinc-200">ЛКМ-рамка</span> — выделение группы</div>
                    <div><span className="text-zinc-200">ПКМ</span> — контекстное меню</div>
                    <div><span className="text-zinc-200">Ctrl+Z / Shift+Z</span> — Undo / Redo</div>
                    <div><span className="text-zinc-200">Ctrl+A / Del / F</span> — всё / удалить / fit</div>
                  </div>
                </div>
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-4">
                  <p className="font-semibold text-white">0xDash — OSINT Investigation Platform</p>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Локальный стек: Next.js 14 · NestJS · PostgreSQL 16 · Redis 7 · OpenSearch 2 · Docker Compose.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
