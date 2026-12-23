import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class GraphService {
  constructor(private readonly prisma: PrismaService) {}

  async saveState(investigationId: string, data: any) {
    const investigation = await this.prisma.investigation.findUnique({
      where: { id: investigationId },
    });

    if (!investigation) {
      throw new NotFoundException('Investigation not found');
    }

    return this.prisma.graphState.upsert({
      where: { investigationId },
      update: { data },
      create: {
        investigationId,
        data,
      },
    });
  }

  async getState(investigationId: string) {
    const [links, saved] = await Promise.all([
      this.prisma.investigationEntity.findMany({
        where: { investigationId },
        include: {
          entity: {
            include: {
              findings: { orderBy: { createdAt: 'desc' }, take: 20 },
              results: { orderBy: { fetchedAt: 'desc' }, take: 15 },
              outRelations: { include: { to: true } },
              inRelations: { include: { from: true } },
            },
          },
        },
      }),
      this.prisma.graphState.findUnique({
        where: { investigationId },
      }),
    ]);

    const nodeMap = new Map<string, {
      id: string;
      label: string;
      kind: string;
      riskScore: number;
      notes?: string;
      results?: Array<{ id: string; provider: string; status: string; data?: unknown; error?: string; durationMs: number; fetchedAt: string }>;
      findings?: Array<{ id: string; source: string; severity: string; title: string; description: string; score: number }>;
    }>();
    const edgeMap = new Map<string, { id: string; source: string; target: string; relation: string; confidence: number; sourceName: string }>();

    for (const link of links) {
      const e = link.entity;
      const riskScore = e.findings.reduce((sum, f) => sum + (f.score ?? 0), 0);
      // Keep only the latest result per provider so re-enrichments don't spawn duplicate cards
      const latestByProvider = new Map<string, (typeof e.results)[number]>();
      for (const r of e.results) {
        if (!latestByProvider.has(r.provider)) {
          latestByProvider.set(r.provider, r);
        }
      }
      const dedupedResults = Array.from(latestByProvider.values());
      nodeMap.set(e.id, {
        id: e.id,
        label: e.value,
        kind: e.kind,
        riskScore,
        notes: link.notes ?? undefined,
        results: dedupedResults.map((r) => ({
          id: r.id,
          provider: r.provider,
          status: r.status,
          data: r.data,
          error: r.error ?? undefined,
          durationMs: r.durationMs,
          fetchedAt: r.fetchedAt.toISOString(),
        })),
        findings: e.findings.map((f) => ({
          id: f.id,
          source: f.source,
          severity: f.severity,
          title: f.title,
          description: f.description,
          score: f.score,
        })),
      });

      for (const rel of e.outRelations) {
        if (rel.to && !nodeMap.has(rel.to.id)) {
          nodeMap.set(rel.to.id, { id: rel.to.id, label: rel.to.value, kind: rel.to.kind, riskScore: 0 });
        }
        edgeMap.set(rel.id, {
          id: rel.id,
          source: rel.fromId,
          target: rel.toId,
          relation: rel.relation,
          confidence: rel.confidence,
          sourceName: rel.source,
        });
      }

      for (const rel of e.inRelations) {
        if (rel.from && !nodeMap.has(rel.from.id)) {
          nodeMap.set(rel.from.id, { id: rel.from.id, label: rel.from.value, kind: rel.from.kind, riskScore: 0 });
        }
        edgeMap.set(rel.id, {
          id: rel.id,
          source: rel.fromId,
          target: rel.toId,
          relation: rel.relation,
          confidence: rel.confidence,
          sourceName: rel.source,
        });
      }
    }

    const savedData = (saved?.data && typeof saved.data === 'object' ? saved.data : {}) as Record<string, unknown>;
    return {
      ...savedData,
      nodes: Array.from(nodeMap.values()),
      edges: Array.from(edgeMap.values()),
    };
  }
}
