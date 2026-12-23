'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { EmptyState, QueryError, Skeleton } from '@/components/ui/primitives';
import { OsintWhiteboard } from '@/components/whiteboard/osint-whiteboard';

export default function InvestigationWorkbench() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const investigation = useQuery({ queryKey: ['investigation', id], queryFn: () => api.investigation(id) });
  const graph = useQuery({ queryKey: ['graph', id], queryFn: () => api.graph(id) });
  const evidence = useQuery({ queryKey: ['evidence', id], queryFn: () => api.evidence(id) });
  const timeline = useQuery({ queryKey: ['timeline', id], queryFn: () => api.timeline(id), retry: false });
  const providers = useQuery({ queryKey: ['providers'], queryFn: api.providers });

  if (investigation.isLoading || graph.isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0a0a0c] p-8">
        <div className="w-full max-w-md space-y-4">
          <Skeleton className="h-10" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  if (investigation.isError) {
    return (
      <div className="space-y-4 p-8">
        <Link
          href="/investigations"
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1c1c20] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-[#27272c] hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Назад к доскам
        </Link>
        <QueryError error={investigation.error} />
      </div>
    );
  }

  if (!investigation.data) {
    return (
      <div className="space-y-4 p-8">
        <Link
          href="/investigations"
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1c1c20] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-[#27272c] hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Назад к доскам
        </Link>
        <EmptyState
          title="Доска недоступна"
          description="Возможно, расследование было удалено или у вас нет прав доступа."
        />
      </div>
    );
  }

  function handleRefresh() {
    queryClient.invalidateQueries({ queryKey: ['graph', id] });
    queryClient.invalidateQueries({ queryKey: ['investigation', id] });
    queryClient.invalidateQueries({ queryKey: ['evidence', id] });
    queryClient.invalidateQueries({ queryKey: ['timeline', id] });
  }

  return (
    <OsintWhiteboard
      investigation={investigation.data}
      graph={graph.data ?? { nodes: [], edges: [] }}
      evidence={evidence.data?.items ?? []}
      timeline={timeline.data?.items ?? []}
      timelineLoading={timeline.isLoading}
      timelineError={timeline.error}
      providers={providers.data ?? []}
      onRefresh={handleRefresh}
    />
  );
}
