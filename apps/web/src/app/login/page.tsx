'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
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
  const [showPassword, setShowPassword] = useState(false);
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
        <div className="flex flex-col gap-1.5">
          <img
            src="/logo-0xdash.png"
            alt="0xDash"
            className="h-11 w-auto self-start object-contain object-left select-none"
          />
          <p className="text-[11px] text-zinc-500">Интерактивная OSINT-доска расследований</p>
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
            <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.09] bg-[#141416] px-3.5 py-2.5 transition focus-within:border-[#6c8cd5] focus-within:ring-1 focus-within:ring-[#6c8cd5]/40">
              <User className="h-4 w-4 shrink-0 text-zinc-500" />
              <input
                className="w-full bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
                placeholder="Имя пользователя"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            </div>
          )}

          <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.09] bg-[#141416] px-3.5 py-2.5 transition focus-within:border-[#6c8cd5] focus-within:ring-1 focus-within:ring-[#6c8cd5]/40">
            <Mail className="h-4 w-4 shrink-0 text-zinc-500" />
            <input
              className="w-full bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.09] bg-[#141416] px-3.5 py-2.5 transition focus-within:border-[#6c8cd5] focus-within:ring-1 focus-within:ring-[#6c8cd5]/40">
            <Lock className="h-4 w-4 shrink-0 text-zinc-500" />
            <input
              className="w-full bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
              type={showPassword ? 'text' : 'password'}
              minLength={8}
              placeholder="Пароль"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              tabIndex={-1}
              title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
              className="shrink-0 text-zinc-500 transition hover:text-zinc-200"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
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
