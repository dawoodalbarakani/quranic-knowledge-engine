import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health.controller.js';
import { SearchController } from './search/search.controller.js';
import { SearchService } from './search/search.service.js';
import { CollectionsController } from './collections/collections.controller.js';
import { MorphologyController } from './morphology/morphology.controller.js';

@Module({
  imports: [DatabaseModule],
  controllers: [HealthController, SearchController, CollectionsController, MorphologyController],
  providers: [SearchService]
})
export class AppModule {}
