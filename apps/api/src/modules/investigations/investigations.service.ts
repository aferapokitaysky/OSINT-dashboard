import { parseLimit, sliceCursorPage } from '../../common/pagination';
import { Injectable, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccessControlService } from '../../common/access-control.service';
import { ProvidersService } from '../providers/providers.service';
import { AttachEntityDto, CreateInvestigationDto, SessionUser } from '@osint/types';

@Injectable()
export class InvestigationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly providersService: ProvidersService,
  ) {}

  async create(dto: CreateInvestigationDto, user: SessionUser) {
    const created = await this.prisma.investigation.create({
      data: {
        title: dto.title,
        description: dto.description,
        tags: dto.tags || [],
        ownerId: user.id,
      },
    });

    await this.prisma.activityLog.create({
      data: {
        actorId: user.id,
        action: 'investigation.create',
        targetType: 'Investigation',
        targetId: created.id,
        metadata: { title: created.title },
      },
    });

    return created;
  }

  async findAll(user: SessionUser) {
    return this.prisma.investigation.findMany({
      where: this.accessControl.investigationAccessWhere(user),
      orderBy: { updatedAt: 'desc' },
      include: {
        owner: { select: { displayName: true } },
        _count: { select: { entities: true, evidence: true, alerts: true } },
      },
    });
  }

  async findPage(user: SessionUser, cursor?: string, limit?: string) {
    const take = parseLimit(limit);
    const where = this.accessControl.investigationAccessWhere(user);
    const [rows, total] = await Promise.all([
      this.prisma.investigation.findMany({
        where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: take + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: {
          owner: { select: { displayName: true } },
          _count: { select: { entities: true, evidence: true, alerts: true } },
        },
      }),
      this.prisma.investigation.count({ where }),
    ]);
    return { ...sliceCursorPage(rows, take), total };
  }

  async findOne(id: string, user: SessionUser) {
    const investigation = await this.prisma.investigation.findUnique({
      where: { id },
      include: {
        owner: { select: { displayName: true } },
        entities: { include: { entity: true }, orderBy: { addedAt: 'desc' } },
        evidence: true,
        alerts: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (!investigation) {
      throw new NotFoundException(`Investigation ${id} not found`);
    }

    const allowed = await this.accessControl.canAccessInvestigation(user, id);
    if (!allowed) {
      throw new ForbiddenException('Access denied to this investigation');
    }

    return investigation;
  }

  async update(
    id: string,
    body: { title?: string; description?: string; tags?: string[]; status?: string },
    user: SessionUser,
  ) {
    const allowed = await this.accessControl.canAccessInvestigation(user, id);
    if (!allowed) {
      throw new ForbiddenException('Access denied to this investigation');
    }

    return this.prisma.investigation.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        ...(body.status !== undefined ? { status: body.status as any } : {}),
      },
      include: {
        owner: { select: { displayName: true } },
        _count: { select: { entities: true, evidence: true, alerts: true } },
      },
    });
  }

  async remove(id: string, user: SessionUser) {
    const allowed = await this.accessControl.canAccessInvestigation(user, id);
    if (!allowed) {
      throw new ForbiddenException('Access denied to this investigation');
    }

    await this.prisma.investigation.delete({ where: { id } });
    return { deleted: true, id };
  }

  // Upserts the canonical Entity by (kind, normalized) — never moves an
  // existing entity, only attaches/links it — then upserts the
  // investigation-specific join row with this case's notes/tags.
  async attachEntity(investigationId: string, dto: AttachEntityDto, user: SessionUser) {
    const allowed = await this.accessControl.canAccessInvestigation(user, investigationId);
    if (!allowed) {
      throw new ForbiddenException('Access denied to this investigation');
    }

    const normalized = dto.value.trim().toLowerCase();
    const entity = await this.prisma.entity.upsert({
      where: { kind_normalized: { kind: dto.kind as any, normalized } },
      update: {},
      create: {
        kind: dto.kind as any,
        value: dto.value,
        normalized,
        createdById: user.id,
      },
    });

    const link = await this.prisma.investigationEntity.upsert({
      where: { investigationId_entityId: { investigationId, entityId: entity.id } },
      update: { notes: dto.notes, tags: dto.tags ?? [] },
      create: {
        investigationId,
        entityId: entity.id,
        notes: dto.notes,
        tags: dto.tags ?? [],
        addedById: user.id,
      },
      include: { entity: true },
    });

    await this.prisma.activityLog.create({
      data: {
        actorId: user.id,
        action: 'entity.attach',
        targetType: 'Entity',
        targetId: entity.id,
        metadata: { investigationId, kind: entity.kind, value: entity.value },
      },
    });

    return link;
  }

  async listEntities(investigationId: string, user: SessionUser) {
    const allowed = await this.accessControl.canAccessInvestigation(user, investigationId);
    if (!allowed) {
      throw new ForbiddenException('Access denied to this investigation');
    }

    return this.prisma.investigationEntity.findMany({
      where: { investigationId },
      orderBy: { addedAt: 'desc' },
      include: {
        entity: {
          include: {
            findings: { select: { score: true } },
            results: { select: { fetchedAt: true }, orderBy: { fetchedAt: 'desc' }, take: 1 },
          },
        },
      },
    });
  }

  async entityPage(investigationId: string, user: SessionUser, cursor?: string, limit?: string) {
    if (!(await this.accessControl.canAccessInvestigation(user, investigationId))) {
      throw new ForbiddenException('Access denied to this investigation');
    }
    const take = parseLimit(limit);
    const where = { investigationId };
    const [rows, total] = await Promise.all([
      this.prisma.investigationEntity.findMany({
        where, orderBy: [{ addedAt: 'desc' }, { id: 'desc' }], take: take + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: { entity: { include: {
          findings: { select: { score: true } },
          results: { select: { fetchedAt: true }, orderBy: { fetchedAt: 'desc' }, take: 1 },
        } } },
      }),
      this.prisma.investigationEntity.count({ where }),
    ]);
    return { ...sliceCursorPage(rows, take), total };
  }

  async detachEntity(investigationId: string, entityId: string, user: SessionUser) {
    const allowed = await this.accessControl.canAccessInvestigation(user, investigationId);
    if (!allowed) {
      throw new ForbiddenException('Access denied to this investigation');
    }

    await this.prisma.investigationEntity.deleteMany({
      where: { investigationId, entityId },
    });

    return { detached: true, investigationId, entityId };
  }

  async getTimeline(investigationId: string, user: SessionUser) {
    const allowed = await this.accessControl.canAccessInvestigation(user, investigationId);
    if (!allowed) {
      throw new ForbiddenException('Access denied to this investigation');
    }

    const [links, evidenceRows, alerts] = await Promise.all([
      this.prisma.investigationEntity.findMany({
        where: { investigationId },
        include: {
          entity: {
            include: {
              findings: { orderBy: { createdAt: 'desc' }, take: 50 },
            },
          },
          addedBy: { select: { displayName: true } },
        },
      }),
      this.prisma.evidence.findMany({
        where: { investigationId },
        include: { uploader: { select: { displayName: true } } },
      }),
      this.prisma.alert.findMany({
        where: { investigationId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    const events: Array<Record<string, unknown>> = [];

    for (const link of links) {
      events.push({
        id: `entity-${link.id}`,
        occurredAt: link.addedAt.toISOString(),
        kind: 'ENTITY_ADDED',
        title: `Added ${link.entity.kind}: ${link.entity.value}`,
        summary: link.notes ?? undefined,
        actor: link.addedBy ?? undefined,
        entityId: link.entity.id,
      });

      for (const finding of link.entity.findings) {
        events.push({
          id: `finding-${finding.id}`,
          occurredAt: finding.createdAt.toISOString(),
          kind: 'FINDING',
          title: finding.title,
          summary: finding.description,
          source: finding.source,
          entityId: link.entity.id,
          severity: finding.severity,
        });
      }
    }

    for (const ev of evidenceRows) {
      events.push({
        id: `evidence-${ev.id}`,
        occurredAt: ev.createdAt.toISOString(),
        kind: 'EVIDENCE_UPLOADED',
        title: `Evidence uploaded: ${ev.title}`,
        summary: ev.mimeType ? `${ev.mimeType} (${ev.sizeBytes ?? 0} bytes)` : undefined,
        actor: ev.uploader ?? undefined,
        evidenceId: ev.id,
      });
    }

    for (const alert of alerts) {
      events.push({
        id: `alert-${alert.id}`,
        occurredAt: alert.createdAt.toISOString(),
        kind: 'ALERT',
        title: alert.title,
        summary: alert.description,
        severity: alert.severity,
      });
    }

    events.sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)));

    return { items: events, nextCursor: null, total: events.length };
  }

  async getCorrelations(investigationId: string, user: SessionUser) {
    const allowed = await this.accessControl.canAccessInvestigation(user, investigationId);
    if (!allowed) {
      throw new ForbiddenException('Access denied to this investigation');
    }

    const currentLinks = await this.prisma.investigationEntity.findMany({
      where: { investigationId },
      select: { entityId: true },
    });
    const entityIds = currentLinks.map((l) => l.entityId);
    if (entityIds.length === 0) return { correlations: {} };

    const otherLinks = await this.prisma.investigationEntity.findMany({
      where: {
        entityId: { in: entityIds },
        investigationId: { not: investigationId },
        investigation: this.accessControl.investigationAccessWhere(user),
      },
      include: {
        investigation: { select: { id: true, title: true } },
      },
    });

    const correlations: Record<string, Array<{ id: string; title: string }>> = {};
    for (const row of otherLinks) {
      if (!correlations[row.entityId]) correlations[row.entityId] = [];
      if (!correlations[row.entityId].some((c) => c.id === row.investigation.id)) {
        correlations[row.entityId].push({
          id: row.investigation.id,
          title: row.investigation.title,
        });
      }
    }
    return { correlations };
  }

  async runPivotPlaybook(investigationId: string, entityId: string, user: SessionUser) {
    const allowed = await this.accessControl.canAccessInvestigation(user, investigationId);
    if (!allowed) {
      throw new ForbiddenException('Access denied to this investigation');
    }

    const rootEntity = await this.prisma.entity.findUnique({
      where: { id: entityId },
      include: {
        outRelations: { include: { to: true }, take: 8 },
        inRelations: { include: { from: true }, take: 8 },
      },
    });
    if (!rootEntity) throw new NotFoundException(`Entity ${entityId} not found`);

    // Queue root + up to 4 directly connected neighbors (capped at 5 total)
    const targetIds = new Set<string>([rootEntity.id]);
    for (const rel of rootEntity.outRelations) {
      if (targetIds.size < 5) targetIds.add(rel.toId);
    }
    for (const rel of rootEntity.inRelations) {
      if (targetIds.size < 5) targetIds.add(rel.fromId);
    }

    const queued: string[] = [];
    for (const tid of targetIds) {
      try {
        await this.providersService.requestEnrichment(tid, {}, user);
        queued.push(tid);
      } catch {
        // Skip entities with no matching providers
      }
    }

    await this.prisma.activityLog.create({
      data: {
        actorId: user.id,
        action: 'investigation.pivot_playbook',
        targetType: 'Investigation',
        targetId: investigationId,
        metadata: { rootEntityId: entityId, queuedCount: queued.length, entityIds: queued },
      },
    });

    return { rootEntityId: entityId, queuedCount: queued.length, entityIds: queued };
  }
}
