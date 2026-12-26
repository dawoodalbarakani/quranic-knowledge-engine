import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health.controller.js';
import { SearchController } from './search/search.controller.js';
import { SearchService } from './search/search.service.js';
import { CollectionsController } from './collections/collections.controller.js';
import { MorphologyController } from './morphology/morphology.controller.js';
import { MorphologyReviewController } from './review/review.controller.js';
import { AuthController } from './auth/auth.controller.js';
import { MorphologyLicenseController } from './auth/license.controller.js';
import { AuthService } from './auth/auth.service.js';
import { ReviewerAuthGuard } from './auth/reviewer-auth.guard.js';
import { ReviewerDecisionGuard } from './auth/reviewer-decision.guard.js';
import { LicenseReviewGuard } from './auth/license-review.guard.js';
import { AdminDatabaseGuard } from './auth/admin-database.guard.js';
import { AdminDatabaseController } from './database/admin-database.controller.js';

@Module({
  imports: [DatabaseModule],
  controllers: [HealthController, SearchController, CollectionsController, MorphologyController, MorphologyReviewController, AuthController, MorphologyLicenseController, AdminDatabaseController],
  providers: [SearchService, AuthService, ReviewerAuthGuard, ReviewerDecisionGuard, LicenseReviewGuard, AdminDatabaseGuard]
})
export class AppModule {}
