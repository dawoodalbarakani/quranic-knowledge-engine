import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { QkeDatabase } from '@qke/database';
import { DATABASE } from './database.token.js';

@Injectable()
export class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATABASE) private readonly database: QkeDatabase) {}
  async onApplicationShutdown(): Promise<void> { await this.database.close(); }
}
