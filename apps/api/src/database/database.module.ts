import { Global, Module } from '@nestjs/common';
import { createDatabase } from '@qke/database';
import { DatabaseLifecycle } from './database.lifecycle.js';
import { DATABASE } from './database.token.js';
export { DATABASE } from './database.token.js';
@Global()
@Module({ providers: [
  { provide: DATABASE, useFactory: () => createDatabase() },
  DatabaseLifecycle
], exports: [DATABASE] })
export class DatabaseModule {}
