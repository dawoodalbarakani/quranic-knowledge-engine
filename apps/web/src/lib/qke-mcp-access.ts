export function canManageMcp(permissions: readonly string[]): boolean {
  return permissions.includes('qke.mcp.manage') || permissions.includes('qke.users.manage');
}

export function canReadAudit(permissions: readonly string[]): boolean {
  return (
    permissions.includes('qke.audit.read') ||
    permissions.includes('qke.mcp.manage') ||
    permissions.includes('qke.users.manage')
  );
}
