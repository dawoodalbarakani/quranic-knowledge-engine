import { NextResponse } from 'next/server';
import {
  deleteDatabaseRow,
  exportDatabaseSnapshot,
  getDatabaseOverview,
  inspectDatabaseTable,
  recordAuditLog,
  runDatabaseMaintenance,
  runSafeDatabaseQuery,
  type DbMaintenanceOp,
  type McpDb
} from '@qke/mcp';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';
import { canManageMcp } from '@/lib/qke-mcp-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const actor = await authenticateBearer(request);
  if (!actor) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageMcp(actor.permissions)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });

  const db = getDb() as unknown as McpDb;
  const url = new URL(request.url);
  const action = url.searchParams.get('action') ?? '';

  try {
    if (action === 'export') {
      const snapshot = await exportDatabaseSnapshot(db);
      await recordAuditLog(db, {
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        authMethod: 'web_session',
        clientName: 'Database Console',
        toolName: 'admin_db_export',
        actionKind: 'database',
        scopes: ['db:read'],
        inputSummary: { tableCount: snapshot.tableCount, totalRows: snapshot.totalRows },
        outcome: 'ok'
      });

      const body = JSON.stringify(snapshot, null, 2);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      };
      if (url.searchParams.get('download') === '1') {
        headers['Content-Disposition'] = 'attachment; filename="midad-db-snapshot.json"';
      }
      return new NextResponse(body, { status: 200, headers });
    }

    const table = url.searchParams.get('table')?.trim() ?? '';
    if (table) {
      const page = Number(url.searchParams.get('page') ?? 1);
      const pageSize = Number(url.searchParams.get('pageSize') ?? 25);
      const search = url.searchParams.get('search')?.trim() || undefined;
      const sortBy = url.searchParams.get('sortBy')?.trim() || undefined;
      const sortDir = url.searchParams.get('sortDir')?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
      const inspection = await inspectDatabaseTable(db, table, { page, pageSize, search, sortBy, sortDir });
      return NextResponse.json({ inspection }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const overview = await getDatabaseOverview(db);
    return NextResponse.json({ overview }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Database inspection failed.' },
      { status, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function POST(request: Request) {
  const actor = await authenticateBearer(request);
  if (!actor) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageMcp(actor.permissions)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });

  const db = getDb() as unknown as McpDb;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const action = String(body.action ?? '');

  try {
    if (action === 'query') {
      const sql = typeof body.sql === 'string' ? body.sql : '';
      const mode = body.mode === 'write' ? 'write' : 'read';
      const maxRows = body.maxRows !== undefined ? Number(body.maxRows) : 200;
      const result = await runSafeDatabaseQuery(db, { sql, mode, maxRows });
      await recordAuditLog(db, {
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        authMethod: 'web_session',
        clientName: 'Database Console',
        toolName: mode === 'write' ? 'admin_db_write' : 'admin_db_query',
        actionKind: 'database',
        scopes: [mode === 'write' ? 'db:admin' : 'db:read'],
        inputSummary: { mode, statementKind: result.statementKind, rowCount: result.rowCount },
        outcome: 'ok',
        durationMs: result.durationMs
      });
      return NextResponse.json({ result }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'delete_row') {
      const table = String(body.table ?? '');
      const primaryKeyColumn = String(body.primaryKeyColumn ?? '');
      const primaryKeyValue = body.primaryKeyValue;
      if (typeof primaryKeyValue !== 'string' && typeof primaryKeyValue !== 'number') {
        return NextResponse.json({ error: 'Valid primaryKeyValue is required.' }, { status: 400 });
      }
      const deleted = await deleteDatabaseRow(db, { table, primaryKeyColumn, primaryKeyValue });
      await recordAuditLog(db, {
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        authMethod: 'web_session',
        clientName: 'Database Console',
        toolName: 'admin_db_delete_row',
        actionKind: 'database',
        scopes: ['db:admin'],
        inputSummary: { table: deleted.table, primaryKeyColumn, deletedCount: deleted.deletedCount },
        outcome: 'ok'
      });
      return NextResponse.json({ deleted }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'maintenance') {
      const op = String(body.operation ?? '');
      if (!['integrity_check', 'analyze', 'checkpoint', 'vacuum'].includes(op)) {
        return NextResponse.json({ error: 'Invalid maintenance operation.' }, { status: 400 });
      }
      const maintenance = await runDatabaseMaintenance(db, op as DbMaintenanceOp);
      await recordAuditLog(db, {
        actorUserId: actor.id,
        actorLabel: actor.displayName,
        authMethod: 'web_session',
        clientName: 'Database Console',
        toolName: 'admin_db_maintenance',
        actionKind: 'database',
        scopes: ['db:admin'],
        inputSummary: { operation: op, ok: maintenance.ok },
        outcome: maintenance.ok ? 'ok' : 'error',
        durationMs: maintenance.durationMs
      });
      return NextResponse.json({ maintenance }, { headers: { 'Cache-Control': 'no-store' } });
    }

    return NextResponse.json({ error: `Unknown database action: ${action}` }, { status: 400 });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    const message = err instanceof Error ? err.message : 'Database operation failed.';
    await recordAuditLog(db, {
      actorUserId: actor.id,
      actorLabel: actor.displayName,
      authMethod: 'web_session',
      clientName: 'Database Console',
      toolName: `admin_db_${action || 'unknown'}`,
      actionKind: 'database',
      outcome: 'error',
      errorMessage: message
    });
    return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
  }
}
