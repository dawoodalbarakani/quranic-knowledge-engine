export type McpDbDriver = 'sqlite' | 'postgres';

export interface McpQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface McpDbClient {
  driver: McpDbDriver;
  query<T = Record<string, unknown>>(text: string, values?: readonly unknown[]): Promise<McpQueryResult<T>>;
  release(): void;
}

export interface McpDb {
  readonly driver: McpDbDriver;
  query<T = Record<string, unknown>>(text: string, values?: readonly unknown[]): Promise<McpQueryResult<T>>;
  connect(): Promise<McpDbClient>;
  health(): Promise<boolean>;
  withTransaction<T>(fn: (client: McpDbClient) => Promise<T>): Promise<T>;
}

export type McpAuthMethod = 'api_key' | 'bearer_pat' | 'oauth2' | 'session_bearer' | 'client_credentials';

export const ALL_MCP_SCOPES = [
  'quran:read',
  'search:read',
  'collections:read',
  'collections:write',
  'collections:admin',
  'morphology:read',
  'morphology:decide',
  'license:review',
  'bookmarks:read',
  'bookmarks:write',
  'quran:import',
  'users:manage',
  'mcp:admin',
  'audit:read',
  'db:read',
  'db:admin'
] as const;

export type McpScope = (typeof ALL_MCP_SCOPES)[number];

export const DEFAULT_DCR_SCOPES: McpScope[] = [
  'quran:read',
  'search:read',
  'collections:read',
  'bookmarks:read'
];

export const SCOPE_INFO: Record<McpScope, { labelEn: string; labelAr: string; permission?: string; admin?: boolean }> = {
  'quran:read': { labelEn: 'Read Quran text, surahs, and word stats', labelAr: 'قراءة النص القرآني والسور وإحصاءات الكلمات' },
  'search:read': { labelEn: 'Search verses, words, roots, and lemmas', labelAr: 'البحث في الآيات والكلمات والجذور' },
  'collections:read': { labelEn: 'Read pattern collections', labelAr: 'قراءة مجموعات الأنماط' },
  'collections:write': {
    labelEn: 'Draft and edit pattern collections',
    labelAr: 'إنشاء وتعديل مسودات مجموعات الأنماط',
    permission: 'qke.morphology.review.decide'
  },
  'collections:admin': {
    labelEn: 'Publish, reject, or delete pattern collections',
    labelAr: 'نشر أو رفض أو حذف مجموعات الأنماط',
    permission: 'qke.morphology.review.decide',
    admin: true
  },
  'morphology:read': {
    labelEn: 'Read morphology review queue and history',
    labelAr: 'قراءة قائمة مراجعة الصرف وسجلها',
    permission: 'qke.morphology.review.read'
  },
  'morphology:decide': {
    labelEn: 'Approve or reject morphology analyses',
    labelAr: 'اعتماد أو رفض التحليلات الصرفية',
    permission: 'qke.morphology.review.decide',
    admin: true
  },
  'license:review': {
    labelEn: 'Review and decide dataset licenses',
    labelAr: 'مراجعة واعتماد تراخيص المصادر',
    permission: 'qke.morphology.license.review',
    admin: true
  },
  'bookmarks:read': { labelEn: 'Read personal bookmarks', labelAr: 'قراءة الإشارات المرجعية الشخصية' },
  'bookmarks:write': { labelEn: 'Create, update, and delete personal bookmarks', labelAr: 'إضافة وتعديل وحذف الإشارات المرجعية' },
  'quran:import': {
    labelEn: 'Validate archives and reindex Quran corpus',
    labelAr: 'التحقق من الأرشيف وإعادة فهرسة المصحف',
    permission: 'qke.quran.import',
    admin: true
  },
  'users:manage': {
    labelEn: 'List, create, disable, and assign user roles',
    labelAr: 'إدارة حسابات المستخدمين والأدوار والتعطيل',
    permission: 'qke.users.manage',
    admin: true
  },
  'mcp:admin': {
    labelEn: 'Manage MCP keys, OAuth clients, tools, and confirmations',
    labelAr: 'إدارة مفاتيح MCP وعملاء OAuth والأدوات والتأكيدات',
    permission: 'qke.mcp.manage',
    admin: true
  },
  'audit:read': {
    labelEn: 'Read immutable MCP audit logs',
    labelAr: 'قراءة سجل التدقيق غير القابل للتعديل',
    permission: 'qke.audit.read',
    admin: true
  },
  'db:read': {
    labelEn: 'Inspect database health, tables, schemas, and run read-only SQL',
    labelAr: 'فحص صحة قاعدة البيانات والجداول والمخطط وتشغيل استعلامات القراءة',
    permission: 'qke.mcp.manage',
    admin: true
  },
  'db:admin': {
    labelEn: 'Run guarded database writes, maintenance, vacuum, and session pruning',
    labelAr: 'تنفيذ تعديلات قاعدة البيانات المحمية والصيانة وتنظيف الجلسات',
    permission: 'qke.mcp.manage',
    admin: true
  }
};

export function isValidMcpScope(value: string): value is McpScope {
  return (ALL_MCP_SCOPES as readonly string[]).includes(value);
}

export function normalizeScopes(input: unknown, fallback: McpScope[] = ['quran:read']): McpScope[] {
  let list: string[] = [];
  if (typeof input === 'string') {
    list = input
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (Array.isArray(input)) {
    list = input.map((s) => String(s ?? '').trim()).filter(Boolean);
  }
  const filtered = [...new Set(list.filter(isValidMcpScope))];
  return filtered.length > 0 ? filtered : [...fallback];
}

export function permissionsToScopes(permissions: string[]): McpScope[] {
  const perms = new Set(permissions);
  const scopes = new Set<McpScope>(['quran:read', 'search:read', 'collections:read', 'bookmarks:read', 'bookmarks:write']);
  const isImportAdmin = perms.has('qke.quran.import');
  const isAdmin = perms.has('qke.mcp.manage') || perms.has('qke.users.manage');
  for (const scope of ALL_MCP_SCOPES) {
    const reqPerm = SCOPE_INFO[scope].permission;
    if (!reqPerm) continue;
    if (perms.has(reqPerm)) scopes.add(scope);
    if ((scope === 'collections:write' || scope === 'collections:admin') && isImportAdmin) scopes.add(scope);
    if (scope === 'audit:read' && isAdmin) scopes.add(scope);
    if ((scope === 'mcp:admin' || scope === 'db:read' || scope === 'db:admin') && perms.has('qke.users.manage')) {
      scopes.add(scope);
    }
  }
  return [...scopes];
}

export interface McpPrincipal {
  userId: string;
  email: string;
  displayName: string;
  roles: string[];
  permissions: string[];
  scopes: McpScope[];
  authMethod: McpAuthMethod;
  credentialId: string;
  clientId?: string;
  clientName: string;
}

export type ToolDomain =
  | 'quran'
  | 'search'
  | 'collections'
  | 'morphology'
  | 'bookmarks'
  | 'imports'
  | 'database'
  | 'admin';

export interface McpToolPolicy {
  toolName: string;
  domain: ToolDomain;
  enabled: boolean;
  requiresConfirmation: boolean;
  rateLimitPerMin: number;
  updatedByUserId: string | null;
  updatedAt: string;
}

export interface McpToolResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
}

export interface McpToolContext {
  db: McpDb;
  principal: McpPrincipal;
  publicBaseUrl: string;
  confirmationToken?: string;
  dryRun?: boolean;
  bypassConfirmation?: boolean;
  policy: McpToolPolicy;
}

export interface McpToolDefinition {
  name: string;
  title: string;
  titleAr: string;
  description: string;
  domain: ToolDomain;
  requiredScope: McpScope;
  requiredPermissions?: string[];
  defaultRequiresConfirmation?: boolean;
  defaultRateLimitPerMin?: number;
  readOnly?: boolean;
  destructive?: boolean;
  outputTemplate?: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
  buildPreview?: (args: Record<string, unknown>, ctx: McpToolContext) => Promise<{
    summary: string;
    before?: unknown;
    after?: unknown;
    warnings?: string[];
  }>;
  execute: (args: Record<string, unknown>, ctx: McpToolContext) => Promise<{
    text: string;
    data: Record<string, unknown>;
    meta?: Record<string, unknown>;
  }>;
}

export interface McpResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
  _meta?: Record<string, unknown>;
}

export interface McpPromptDefinition {
  name: string;
  description: string;
  arguments?: Array<{ name: string; description: string; required?: boolean }>;
}

export const SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05'
] as const;

export const SERVER_INFO = {
  name: 'midad-qke-mcp',
  title: 'Midad Quranic Knowledge Engine MCP Server',
  version: '1.0.0'
} as const;
