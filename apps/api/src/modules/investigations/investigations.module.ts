import { Module } from '@nestjs/common';
import { InvestigationsService } from './investigations.service';
import { InvestigationsController } from './investigations.controller';
import { GraphService } from './graph.service';
import { ProvidersModule } from '../providers/providers.module';

@Module({
  imports: [ProvidersModule],
  controllers: [InvestigationsController],
  providers: [InvestigationsService, GraphService],
  exports: [InvestigationsService, GraphService],
})
export class InvestigationsModule {}
