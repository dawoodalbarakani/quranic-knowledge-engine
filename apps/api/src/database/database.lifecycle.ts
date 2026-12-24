import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DATABASE } from './database.token.js';

@Injectable()
export class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATABASE) private readonly database: PostgresDatabase) {}
  async onApplicationShutdown(): Promise<void> { await this.database.close(); }
}
