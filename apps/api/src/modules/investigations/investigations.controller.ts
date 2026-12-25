import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, Req, Query, UsePipes } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { InvestigationsService } from './investigations.service';
import { GraphService } from './graph.service';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  Role,
  attachEntitySchema,
  AttachEntityDto,
  createInvestigationSchema,
  CreateInvestigationDto,
} from '@osint/types';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Request } from 'express';

@ApiTags('Investigations')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('investigations')
export class InvestigationsController {
  constructor(
    private readonly investigationsService: InvestigationsService,
    private readonly graphService: GraphService,
  ) {}

  @Get(':id/graph/computed')
  @Roles(Role.ANALYST, Role.ADMIN, Role.VIEWER)
  @ApiOperation({ summary: 'Get accessible entity relations around an investigation' })
  computedGraph(@Param('id') id: string, @Req() req: Request,
    @Query('depth') depth?: string, @Query('minConfidence') minConfidence?: string) {
    return this.graphService.getGraphData(id, req.user as any, depth, minConfidence);
  }

  @Get(':id/graph')
  @Roles(Role.ANALYST, Role.ADMIN, Role.VIEWER)
  @ApiOperation({ summary: 'Get investigation graph state' })
  getGraph(@Param('id') id: string, @Req() req: Request) {
    return this.graphService.getState(id, req.user as any);
  }

  @Post(':id/graph')
  @Roles(Role.ANALYST, Role.ADMIN)
  @ApiOperation({ summary: 'Save investigation graph state' })
  saveGraph(@Param('id') id: string, @Body() data: any, @Req() req: Request) {
    return this.graphService.saveState(id, data, req.user as any);
  }

  @Post()
  @Roles(Role.ADMIN, Role.ANALYST)
  @ApiOperation({ summary: 'Create a new investigation workspace' })
  @UsePipes(new ZodValidationPipe(createInvestigationSchema))
  create(@Body() createInvestigationDto: CreateInvestigationDto, @Req() req: Request) {
    return this.investigationsService.create(createInvestigationDto, req.user as any);
  }

  @Get()
  @Roles(Role.ADMIN, Role.ANALYST, Role.VIEWER)
  @ApiOperation({ summary: 'List investigations' })
  findAll(@Req() req: Request, @Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    if (cursor !== undefined || limit !== undefined) {
      return this.investigationsService.findPage(req.user as any, cursor, limit);
    }
    return this.investigationsService.findAll(req.user as any);
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.ANALYST, Role.VIEWER)
  @ApiOperation({ summary: 'Get investigation details' })
  findOne(@Param('id') id: string, @Req() req: Request) {
    return this.investigationsService.findOne(id, req.user as any);
  }

  @Patch(':id')
  @Roles(Role.ADMIN, Role.ANALYST)
  @ApiOperation({ summary: 'Update investigation title, description, tags, or status' })
  update(
    @Param('id') id: string,
    @Body() body: { title?: string; description?: string; tags?: string[]; status?: string },
    @Req() req: Request,
  ) {
    return this.investigationsService.update(id, body, req.user as any);
  }

  @Delete(':id')
  @Roles(Role.ADMIN, Role.ANALYST)
  @ApiOperation({ summary: 'Delete an investigation' })
  remove(@Param('id') id: string, @Req() req: Request) {
    return this.investigationsService.remove(id, req.user as any);
  }

  @Post(':id/entities')
  @Roles(Role.ADMIN, Role.ANALYST)
  @ApiOperation({ summary: 'Normalize/create and attach an entity to this investigation' })
  @UsePipes(new ZodValidationPipe(attachEntitySchema))
  attachEntity(
    @Param('id') id: string,
    @Body() dto: AttachEntityDto,
    @Req() req: Request,
  ) {
    return this.investigationsService.attachEntity(id, dto, req.user as any);
  }

  @Get(':id/entities')
  @Roles(Role.ADMIN, Role.ANALYST, Role.VIEWER)
  @ApiOperation({ summary: 'List entities attached to this investigation' })
  listEntities(@Param('id') id: string, @Req() req: Request, @Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    if (cursor !== undefined || limit !== undefined) {
      return this.investigationsService.entityPage(id, req.user as any, cursor, limit);
    }
    return this.investigationsService.listEntities(id, req.user as any);
  }

  @Delete(':id/entities/:entityId')
  @Roles(Role.ADMIN, Role.ANALYST)
  @ApiOperation({ summary: 'Detach an entity from this investigation' })
  detachEntity(@Param('id') id: string, @Param('entityId') entityId: string, @Req() req: Request) {
    return this.investigationsService.detachEntity(id, entityId, req.user as any);
  }

  @Get(':id/timeline')
  @Roles(Role.ADMIN, Role.ANALYST, Role.VIEWER)
  @ApiOperation({ summary: 'Get chronological timeline of events for this investigation' })
  getTimeline(@Param('id') id: string, @Req() req: Request) {
    return this.investigationsService.getTimeline(id, req.user as any);
  }

  @Get(':id/correlations')
  @Roles(Role.ADMIN, Role.ANALYST, Role.VIEWER)
  @ApiOperation({ summary: 'Find cross-case entity correlations with other accessible investigations' })
  getCorrelations(@Param('id') id: string, @Req() req: Request) {
    return this.investigationsService.getCorrelations(id, req.user as any);
  }

  @Post(':id/pivot/:entityId')
  @Roles(Role.ADMIN, Role.ANALYST)
  @ApiOperation({ summary: 'Run deep Pivot Playbook across an entity and its linked neighbors (capped)' })
  runPivotPlaybook(
    @Param('id') id: string,
    @Param('entityId') entityId: string,
    @Req() req: Request,
  ) {
    return this.investigationsService.runPivotPlaybook(id, entityId, req.user as any);
  }
}
