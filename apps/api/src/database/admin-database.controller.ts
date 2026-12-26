import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Patch,
  Post,
  Query,
  Req,
  UseGuards
} from '@nestjs/common';
import { QkeDatabase } from '@qke/database';
import {
  createDatabaseRow,
  deleteDatabaseRecord,
  exportDatabaseSnapshot,
  getDatabaseOverview,
  inspectDatabaseTable,
  recordAuditLog,
  runDatabaseMaintenance,
  runSafeDatabaseQuery,
  updateDatabaseRow,
  type DbMaintenanceOp,
  type McpDb
} from '@qke/mcp';
import { AdminDatabaseGuard } from '../auth/admin-database.guard.js';
import { DATABASE } from './database.token.js';

interface AdminRequest {
  reviewer?: { id: string; displayName: string; email: string };
}

type DatabaseBody = {
  action?: string;
  table?: string;
  values?: Record<string, unknown>;
  primaryKey?: Record<string, unknown>;
  sql?: string;
  mode?: 'read' | 'write';
  maxRows?: number;
  operation?: DbMaintenanceOp;
};

@Controller('v1/admin/database')
@UseGuards(AdminDatabaseGuard)
export class AdminDatabaseController {
  private readonly mcpDb: McpDb;

  constructor(@Inject(DATABASE) database: QkeDatabase) {
    // The database-ops layer only uses the shared driver/query contract here.
    this.mcpDb = database as unknown as McpDb;
  }

  private translate(error: unknown): never {
    const status = typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : 500;
    const message = error instanceof Error ? error.message : 'Database operation failed.';
    if (status === 400) throw new BadRequestException(message);
    if (status === 403) throw new ForbiddenException(message);
    if (status === 404) throw new NotFoundException(message);
    throw error instanceof Error ? error : new Error(message);
  }

  private async audit(request: AdminRequest, toolName: string, actionKind: string, inputSummary: Record<string, unknown>) {
    await recordAuditLog(this.mcpDb, {
      actorUserId: request.reviewer?.id ?? null,
      actorLabel: request.reviewer?.displayName ?? null,
      authMethod: 'web_session',
      clientName: 'Midad Admin Database',
      toolName,
      actionKind,
      scopes: ['db:admin'],
      inputSummary,
      outcome: 'ok'
    });
  }

  @Get()
  async list(
    @Query('table') table?: string,
    @Query('page') pageRaw?: string,
    @Query('pageSize') sizeRaw?: string,
    @Query('search') search?: string,
    @Query('action') action?: string
  ) {
    try {
      if (action === 'export') return await exportDatabaseSnapshot(this.mcpDb);
      if (!table) return { overview: await getDatabaseOverview(this.mcpDb) };
      const inspection = await inspectDatabaseTable(this.mcpDb, table, {
        page: Number(pageRaw) || 1,
        pageSize: Number(sizeRaw) || 25,
        ...(search ? { search } : {})
      });
      return { inspection };
    } catch (error) {
      this.translate(error);
    }
  }

  @Post()
  async create(@Req() request: AdminRequest, @Body() body: DatabaseBody) {
    try {
      if (body.action === 'query') {
        const result = await runSafeDatabaseQuery(this.mcpDb, {
          sql: String(body.sql ?? ''),
          mode: body.mode === 'write' ? 'write' : 'read',
          ...(body.maxRows !== undefined ? { maxRows: body.maxRows } : {})
        });
        await this.audit(request, 'db_query', 'database_query', {
          mode: body.mode === 'write' ? 'write' : 'read',
          statementKind: result.statementKind
        });
        return { result };
      }
      if (body.action === 'maintenance') {
        if (!body.operation) throw new BadRequestException('Maintenance operation is required.');
        const maintenance = await runDatabaseMaintenance(this.mcpDb, body.operation);
        await this.audit(request, 'db_maintenance', 'database_maintenance', { operation: body.operation });
        return { maintenance };
      }
      if (!body.table || !body.values || typeof body.values !== 'object' || Array.isArray(body.values)) {
        throw new BadRequestException('Table and values object are required.');
      }
      const created = await createDatabaseRow(this.mcpDb, { table: body.table, values: body.values });
      await this.audit(request, 'db_create_row', 'database_write', {
        table: created.table,
        fields: Object.keys(body.values)
      });
      return { row: created.row };
    } catch (error) {
      this.translate(error);
    }
  }

  @Patch()
  async update(@Req() request: AdminRequest, @Body() body: DatabaseBody) {
    try {
      if (!body.table || !body.primaryKey || !body.values || typeof body.values !== 'object' || Array.isArray(body.values)) {
        throw new BadRequestException('Table, primaryKey, and values object are required.');
      }
      const updated = await updateDatabaseRow(this.mcpDb, {
        table: body.table,
        primaryKey: body.primaryKey,
        values: body.values
      });
      await this.audit(request, 'db_update_row', 'database_write', {
        table: updated.table,
        fields: Object.keys(body.values)
      });
      return { row: updated.row };
    } catch (error) {
      this.translate(error);
    }
  }

  @Delete()
  async remove(@Req() request: AdminRequest, @Body() body: DatabaseBody) {
    try {
      if (!body.table || !body.primaryKey || typeof body.primaryKey !== 'object' || Array.isArray(body.primaryKey)) {
        throw new BadRequestException('Table and primaryKey object are required.');
      }
      const deleted = await deleteDatabaseRecord(this.mcpDb, {
        table: body.table,
        primaryKey: body.primaryKey
      });
      await this.audit(request, 'db_delete_record', 'database_write', {
        table: deleted.table,
        primaryKeyFields: Object.keys(body.primaryKey)
      });
      return { deleted: deleted.deletedCount };
    } catch (error) {
      this.translate(error);
    }
  }
}
