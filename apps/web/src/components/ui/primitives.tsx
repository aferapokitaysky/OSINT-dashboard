'use client';

import React, { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { AlertCircle, Check, ChevronDown, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';

export function Button({
  className,
  loading,
  variant = 'primary',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  loading?: boolean;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}) {
  const variants: Record<string, string> = {
    primary:
      'bg-[#ececef] text-[#141416] border border-white/20 hover:bg-white font-semibold',
    secondary:
      'bg-[#202024] text-zinc-200 border border-white/[0.09] hover:bg-[#27272c] hover:text-white',
    ghost:
      'bg-transparent text-zinc-400 border border-transparent hover:bg-[#27272c] hover:text-zinc-100',
    danger:
      'bg-rose-500/15 text-rose-200 border border-rose-500/30 hover:bg-rose-500/25',
  };

  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        variants[variant],
        className,
      )}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
}

export function GlassSelect({
  value,
  onChange,
  options,
  placeholder = 'Выберите значение…',
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-[13px] outline-none transition-colors',
          open
            ? 'border-[#6c8cd5] bg-[#111113] text-white'
            : 'border-white/[0.14] bg-[#111113] text-zinc-100 hover:border-white/25',
        )}
      >
        <span className={cn('truncate', !current && 'text-zinc-500')}>
          {current ? current.label : placeholder}
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-150', open && 'rotate-180 text-zinc-200')} />
      </button>

      {open && (
        <div className="wb-select-pop wb-scroll absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-64 overflow-y-auto rounded-xl border border-white/[0.09] bg-[#1c1c20] p-1.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.8)]">
          {options.length === 0 ? (
            <p className="px-3 py-2 text-xs text-zinc-500">Нет доступных вариантов</p>
          ) : (
            options.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors',
                    active
                      ? 'bg-[#27272c] text-white font-medium'
                      : 'text-zinc-300 hover:bg-[#27272c]/70 hover:text-white',
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate">{opt.label}</p>
                    {opt.hint && <p className="truncate text-[11px] text-zinc-500">{opt.hint}</p>}
                  </div>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-zinc-200" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export function Badge({ value, className }: { value: string; className?: string }) {
  const statusMap: Record<string, string> = {
    READY: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400',
    OK: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400',
    SUCCESS: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400',
    OPEN: 'border-white/[0.12] bg-[#27272c] text-zinc-200',
    IN_PROGRESS: 'border-white/[0.12] bg-[#27272c] text-zinc-200',
    DISABLED: 'border-white/[0.06] bg-white/[0.03] text-zinc-500',
    ERROR: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
    CLOSED: 'border-white/[0.08] bg-[#202024] text-zinc-400',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border border-white/[0.09] bg-[#202024] px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-300',
        statusMap[value],
        className,
      )}
    >
      {value.replaceAll('_', ' ')}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: string }) {
  const colors: Record<string, string> = {
    CRITICAL: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
    HIGH: 'border-orange-500/40 bg-orange-500/15 text-orange-300',
    MEDIUM: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    LOW: 'border-zinc-500/40 bg-zinc-500/15 text-zinc-200',
    INFO: 'border-white/[0.09] bg-[#202024] text-zinc-300',
  };
  return <Badge value={severity} className={colors[severity]} />;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="glass-panel flex min-h-56 flex-col items-center justify-center px-6 py-10 text-center">
      <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-[#202024] text-zinc-400">
        <AlertCircle className="h-5 w-5" />
      </div>
      <h2 className="text-base font-semibold text-white">{title}</h2>
      <p className="mt-1.5 max-w-md text-xs leading-6 text-zinc-400">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function QueryError({ error }: { error: Error }) {
  const apiError = error instanceof ApiError ? error : null;
  return (
    <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-100">
      <p className="font-semibold">Не удалось загрузить данные</p>
      <p className="mt-1 text-rose-200/80">{error.message}</p>
      {apiError && (
        <p className="mt-2 font-mono text-[10px] text-rose-200/60">
          {apiError.code}
          {apiError.correlationId ? ` · ${apiError.correlationId}` : ''}
        </p>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-[#202024]', className)} />;
}
