import { Controller, Get, UseGuards, Req, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role, SessionUser } from '@osint/types';
import { PrismaService } from '../prisma/prisma.service';
import { Request } from 'express';
import { parseLimit, sliceCursorPage } from '../../common/pagination';
import { Prisma } from '@prisma/client';

@ApiTags('Activity')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('activity')
export class ActivityController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles(Role.ADMIN, Role.ANALYST, Role.VIEWER)
  @ApiOperation({ summary: 'List recent audit activity logs' })
  async list(
    @Req() req: Request,
    @Query('limit') limitRaw?: string,
    @Query('cursor') cursor?: string,
    @Query('action') action?: string,
    @Query('targetType') targetType?: string,
  ) {
    const user = req.user as SessionUser;
    const take = limitRaw === undefined ? 100 : parseLimit(limitRaw);
    const where: Prisma.ActivityLogWhereInput = {
      ...(user.role === Role.ADMIN ? {} : { actorId: user.id }),
      ...(action ? { action } : {}),
      ...(targetType ? { targetType } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.activityLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: take + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: { actor: { select: { displayName: true } } },
      }),
      this.prisma.activityLog.count({ where }),
    ]);
    return { ...sliceCursorPage(rows, take), total };
  }
}
