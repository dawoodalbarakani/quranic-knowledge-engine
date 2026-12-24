import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DATABASE } from './database/database.token.js';

@Controller()
export class HealthController {
  constructor(@Inject(DATABASE) private readonly database: PostgresDatabase) {}
  @Get('health')
  async health() {
    try {
      const database = await this.database.health();
      return { status: 'ok', database: database ? 'connected' : 'unavailable' };
    } catch {
      throw new ServiceUnavailableException({ status: 'unavailable', database: 'unavailable' });
    }
  }
}
