import {
  Controller,
  Get,
  Post,
  Param,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiConsumes } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '@osint/types';
import { EvidenceService } from './evidence.service';
import { Request } from 'express';

@ApiTags('Investigation Evidence')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('investigations')
export class InvestigationEvidenceController {
  constructor(private readonly evidenceService: EvidenceService) {}

  @Get(':id/evidence')
  @Roles(Role.ADMIN, Role.ANALYST, Role.VIEWER)
  @ApiOperation({ summary: 'List evidence attached to this investigation' })
  listByInvestigation(@Param('id') investigationId: string, @Req() req: Request) {
    return this.evidenceService.listByInvestigation(investigationId, req.user as any);
  }

  @Post(':id/evidence/files')
  @Roles(Role.ADMIN, Role.ANALYST)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload a file as evidence; queues hash + metadata analysis' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async uploadFile(
    @Param('id') investigationId: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request,
  ) {
    if (!file) {
      throw new BadRequestException('No file uploaded (expected multipart field "file")');
    }
    return this.evidenceService.uploadFile(investigationId, file, req.user as any);
  }

  @Post(':id/file-intel')
  @Roles(Role.ADMIN, Role.ANALYST)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Synchronous OSINT file metadata extraction (EXIF/GPS/PDF/Office/SHA-256)' })
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }))
  async analyzeFileIntel(
    @Param('id') investigationId: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request,
  ) {
    if (!file || !file.buffer) {
      throw new BadRequestException('No file uploaded (expected multipart field "file")');
    }
    return this.evidenceService.analyzeFileIntel(investigationId, file, req.user as any);
  }
}

@ApiTags('Evidence')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('evidence')
export class EvidenceController {
  constructor(private readonly evidenceService: EvidenceService) {}

  @Get(':id')
  @Roles(Role.ADMIN, Role.ANALYST, Role.VIEWER)
  @ApiOperation({ summary: 'Get evidence: hashes, detected type, extracted metadata, warnings' })
  findOne(@Param('id') id: string, @Req() req: Request) {
    return this.evidenceService.findOne(id, req.user as any);
  }

  @Post(':id/analyze')
  @Roles(Role.ADMIN, Role.ANALYST)
  @ApiOperation({ summary: 'Re-run file analysis for this evidence' })
  reanalyze(@Param('id') id: string, @Req() req: Request) {
    return this.evidenceService.reanalyze(id, req.user as any);
  }
}
