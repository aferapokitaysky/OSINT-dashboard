'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Layers, Lock, Mail, User } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Button } from '@/components/ui/primitives';

export default function LoginPage() {
  const router = useRouter();
  const { signIn } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [requiresTotp, setRequiresTotp] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'register') {
        await api.register({ email: email.trim(), password, displayName: displayName.trim() });
      }
      const tokens = await api.login({
        email: email.trim(),
        password,
        totpCode: requiresTotp ? totpCode : undefined,
      });
      signIn(tokens);
      router.replace('/');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Ошибка входа.';
      setError(message);
      if (message.toLowerCase().includes('2fa required')) setRequiresTotp(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-[#141416] p-5 text-[#ececef]">
      <section className="animate-scale-up relative w-full max-w-md rounded-2xl border border-white/[0.09] bg-[#1c1c20] p-7 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.8)] md:p-9">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.09] bg-[#27272c] text-zinc-100">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-white">OSINT Board</p>
            <p className="text-[11px] text-zinc-500">Интерактивная доска расследований</p>
          </div>
        </div>

        <h1 className="mt-7 text-xl font-semibold tracking-tight text-white">
          {mode === 'login' ? 'Вход в аккаунт' : 'Регистрация'}
        </h1>
        <p className="mt-1.5 text-xs leading-5 text-zinc-400">
          {mode === 'login'
            ? requiresTotp
              ? 'Введите 6-значный код из приложения-аутентификатора.'
              : 'Войдите, чтобы открыть ваши доски, карточки и связи.'
            : 'Создайте учётную запись для работы с досками.'}
        </p>

        <form onSubmit={submit} className="mt-6 space-y-3.5">
          {mode === 'register' && (
            <div className="relative">
              <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                className="field pl-10"
                placeholder="Имя пользователя"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            </div>
          )}

          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              className="field pl-10"
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              className="field pl-10"
              type="password"
              minLength={8}
              placeholder="Пароль"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {requiresTotp && (
            <input
              className="field text-center font-mono tracking-[0.45em]"
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="000000"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
              required
              autoFocus
            />
          )}

          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </p>
          )}

          <Button className="mt-2 w-full py-2.5" type="submit" loading={loading}>
            {mode === 'login' ? (requiresTotp ? 'Подтвердить код' : 'Войти') : 'Зарегистрироваться'}
          </Button>
        </form>

        <div className="mt-6 border-t border-white/[0.07] pt-4 text-center">
          <button
            type="button"
            className="text-xs text-zinc-400 transition hover:text-white"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError('');
              setRequiresTotp(false);
              setTotpCode('');
            }}
          >
            {mode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
          </button>
        </div>
      </section>
    </main>
  );
}
