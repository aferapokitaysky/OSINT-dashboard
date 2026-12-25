import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role, SessionUser } from '@osint/types';
import { AccessControlService } from '../../common/access-control.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class GraphService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
  ) {}

  private async assertAccess(investigationId: string, user?: SessionUser) {
    const investigation = await this.prisma.investigation.findUnique({
      where: { id: investigationId },
      select: { id: true, ownerId: true },
    });
    if (!investigation) {
      throw new NotFoundException('Investigation not found');
    }
    if (user && user.role !== Role.ADMIN && investigation.ownerId !== user.id) {
      throw new ForbiddenException('Access denied to this investigation');
    }
    return investigation;
  }

  async getGraphData(investigationId: string, user: SessionUser, depthRaw?: string, confidenceRaw?: string) {
    await this.assertAccess(investigationId, user);
    const parsedDepth = Number(depthRaw ?? 1);
    const depth = Number.isFinite(parsedDepth) ? Math.min(3, Math.max(1, Math.floor(parsedDepth))) : 1;
    const parsedConfidence = Number(confidenceRaw ?? 0);
    const minConfidence = Number.isFinite(parsedConfidence) ? Math.min(1, Math.max(0, parsedConfidence)) : 0;
    const seeds = await this.prisma.investigationEntity.findMany({
      where: { investigationId }, select: { entityId: true },
    });
    const visited = new Set(seeds.map((seed) => seed.entityId));
    const edges = new Map<string, {
      id: string; source: string; target: string; relation: string; confidence: number; sourceName: string;
    }>();
    let frontier = [...visited];
    const accessible = this.accessControl.entityAccessWhere(user);
    for (let hop = 0; hop < depth && frontier.length; hop++) {
      const relations = await this.prisma.entityRelation.findMany({
        where: {
          confidence: { gte: minConfidence },
          OR: [{ fromId: { in: frontier } }, { toId: { in: frontier } }],
          from: accessible, to: accessible,
        },
        orderBy: { id: 'asc' }, take: 1000,
      });
      const next: string[] = [];
      for (const relation of relations) {
        edges.set(relation.id, {
          id: relation.id, source: relation.fromId, target: relation.toId,
          relation: relation.relation, confidence: relation.confidence, sourceName: relation.source,
        });
        for (const id of [relation.fromId, relation.toId]) {
          if (!visited.has(id)) { visited.add(id); next.push(id); }
        }
      }
      frontier = next;
    }
    const entities = await this.prisma.entity.findMany({
      where: { id: { in: [...visited] }, ...accessible },
      select: { id: true, value: true, kind: true, findings: { select: { score: true } } },
    });
    return {
      nodes: entities.map((entity) => ({
        id: entity.id, label: entity.value, kind: entity.kind,
        riskScore: entity.findings.reduce((sum, finding) => sum + finding.score, 0),
      })),
      edges: [...edges.values()],
    };
  }

  async saveState(investigationId: string, data: any, user?: SessionUser) {
    await this.assertAccess(investigationId, user);

    return this.prisma.graphState.upsert({
      where: { investigationId },
      update: { data },
      create: {
        investigationId,
        data,
      },
    });
  }

  async getState(investigationId: string, user?: SessionUser) {
    await this.assertAccess(investigationId, user);
    const [links, saved] = await Promise.all([
      this.prisma.investigationEntity.findMany({
        where: { investigationId },
        include: {
          entity: {
            include: {
              findings: { orderBy: { createdAt: 'desc' }, take: 20 },
              results: { orderBy: { fetchedAt: 'desc' }, take: 15 },
              outRelations: {
                include: {
                  to: {
                    include: {
                      findings: { orderBy: { createdAt: 'desc' }, take: 10 },
                      results: { orderBy: { fetchedAt: 'desc' }, take: 15 },
                    },
                  },
                },
              },
              inRelations: {
                include: {
                  from: {
                    include: {
                      findings: { orderBy: { createdAt: 'desc' }, take: 10 },
                      results: { orderBy: { fetchedAt: 'desc' }, take: 15 },
                    },
                  },
                },
              },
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
      const formatEntityNode = (
        ent: {
          id: string;
          value: string;
          kind: string;
          results: Array<{ id: string; provider: string; status: string; data: unknown; error: string | null; durationMs: number; fetchedAt: Date }>;
          findings: Array<{ id: string; source: string; severity: string; title: string; description: string; score: number }>;
        },
        notes?: string,
      ) => {
        const latestByProvider = new Map<string, (typeof ent.results)[number]>();
        for (const r of ent.results) {
          if (!latestByProvider.has(r.provider)) latestByProvider.set(r.provider, r);
        }
        return {
          id: ent.id,
          label: ent.value,
          kind: ent.kind,
          riskScore: ent.findings.reduce((sum, f) => sum + (f.score ?? 0), 0),
          notes,
          results: Array.from(latestByProvider.values()).map((r) => ({
            id: r.id,
            provider: r.provider,
            status: r.status,
            data: r.data,
            error: r.error ?? undefined,
            durationMs: r.durationMs,
            fetchedAt: r.fetchedAt.toISOString(),
          })),
          findings: ent.findings.map((f) => ({
            id: f.id,
            source: f.source,
            severity: f.severity,
            title: f.title,
            description: f.description,
            score: f.score,
          })),
        };
      };

      nodeMap.set(e.id, formatEntityNode(e, link.notes ?? undefined));

      for (const rel of e.outRelations) {
        if (rel.to && !nodeMap.has(rel.to.id)) {
          nodeMap.set(rel.to.id, formatEntityNode(rel.to));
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
          nodeMap.set(rel.from.id, formatEntityNode(rel.from));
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
