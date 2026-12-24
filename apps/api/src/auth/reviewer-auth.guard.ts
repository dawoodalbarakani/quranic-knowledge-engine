import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { AuthService, type AuthenticatedReviewer } from './auth.service.js';

interface ReviewerRequest { headers: { authorization?: string }; reviewer?: AuthenticatedReviewer }

@Injectable()
export class ReviewerAuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request=context.switchToHttp().getRequest<ReviewerRequest>();
    const match=/^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
    if (!match) throw new UnauthorizedException('Reviewer authentication is required.');
    const reviewer=await this.auth.authenticate(match[1]!);
    if (!reviewer) throw new UnauthorizedException('Reviewer session is invalid or expired.');
    if (!reviewer.permissions.includes('qke.morphology.review.read')) throw new ForbiddenException('Missing morphology review permission.');
    request.reviewer=reviewer;
    return true;
  }
}
