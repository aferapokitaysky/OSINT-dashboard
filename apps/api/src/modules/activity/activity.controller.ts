import { Controller, Get, UseGuards, Req, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role, SessionUser } from '@osint/types';
import { PrismaService } from '../prisma/prisma.service';
import { Request } from 'express';

@ApiTags('Activity')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('activity')
export class ActivityController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles(Role.ADMIN, Role.ANALYST, Role.VIEWER)
  @ApiOperation({ summary: 'List recent audit activity logs' })
  async list(@Req() req: Request, @Query('limit') limitRaw?: string) {
    const user = req.user as SessionUser;
    const take = Math.min(Math.max(Number(limitRaw) || 100, 1), 500);
    const where = user.role === Role.ADMIN ? {} : { actorId: user.id };

    const items = await this.prisma.activityLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        actor: { select: { displayName: true } },
      },
    });

    return { items, nextCursor: null, total: items.length };
  }
}
