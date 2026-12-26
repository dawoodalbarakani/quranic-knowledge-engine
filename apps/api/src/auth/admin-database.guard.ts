import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService, type AuthenticatedReviewer } from './auth.service.js';

interface AdminRequest { headers: { authorization?: string }; reviewer?: AuthenticatedReviewer }

@Injectable()
export class AdminDatabaseGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AdminRequest>();
    const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
    if (!match) throw new UnauthorizedException('Administrator authentication is required.');
    const reviewer = await this.auth.authenticate(match[1]!);
    if (!reviewer) throw new UnauthorizedException('Administrator session is invalid or expired.');
    if (!reviewer.permissions.includes('qke.mcp.manage') && !reviewer.permissions.includes('qke.users.manage')) throw new ForbiddenException('Missing database administration permission.');
    request.reviewer = reviewer;
    return true;
  }
}
