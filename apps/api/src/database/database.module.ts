import { Global, Module } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DatabaseLifecycle } from './database.lifecycle.js';
import { DATABASE } from './database.token.js';
export { DATABASE } from './database.token.js';
@Global()
@Module({ providers: [
  { provide: DATABASE, useFactory: () => { const connectionString=process.env.DATABASE_URL??''; if(!connectionString)console.warn('[qke-api] DATABASE_URL not set — using mock database adapter.'); return new PostgresDatabase({connectionString,max:Number(process.env.DB_POOL_MAX??15)}); } },
  DatabaseLifecycle
], exports: [DATABASE] })
export class DatabaseModule {}
