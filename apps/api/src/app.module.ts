import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health.controller.js';
import { SearchController } from './search/search.controller.js';
import { SearchService } from './search/search.service.js';
import { CollectionsController } from './collections/collections.controller.js';
import { MorphologyController } from './morphology/morphology.controller.js';
import { MorphologyReviewController } from './review/review.controller.js';
import { ReviewerAuthGuard } from './review/reviewer-auth.guard.js';

@Module({
  imports: [DatabaseModule],
  controllers: [HealthController, SearchController, CollectionsController, MorphologyController, MorphologyReviewController],
  providers: [SearchService, ReviewerAuthGuard]
})
export class AppModule {}
