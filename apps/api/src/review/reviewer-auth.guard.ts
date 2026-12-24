import { Injectable, ServiceUnavailableException, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';

/** Fail-closed single-reviewer gate until the platform RBAC module is available. */
@Injectable()
export class ReviewerAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.QKE_REVIEWER_API_TOKEN;
    if (!expected) throw new ServiceUnavailableException('Reviewer access is not configured.');
    const request = context.switchToHttp().getRequest<{ headers: { authorization?: string } }>();
    const authorization = request.headers.authorization ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (!match) throw new UnauthorizedException('Reviewer authentication is required.');
    const supplied = Buffer.from(match[1]!, 'utf8');
    const configured = Buffer.from(expected, 'utf8');
    if (supplied.length !== configured.length || !timingSafeEqual(supplied, configured)) {
      throw new UnauthorizedException('Invalid reviewer credentials.');
    }
    return true;
  }
}
