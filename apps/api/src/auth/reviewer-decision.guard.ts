import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService, type AuthenticatedReviewer } from './auth.service.js';

interface ReviewerRequest { headers: { authorization?: string }; reviewer?: AuthenticatedReviewer }

@Injectable()
export class ReviewerDecisionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ReviewerRequest>();
    let reviewer = request.reviewer;
    if (!reviewer) {
      const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
      if (!match) throw new UnauthorizedException('Reviewer authentication is required.');
      const authenticated = await this.auth.authenticate(match[1]!);
      if (!authenticated) throw new UnauthorizedException('Reviewer session is invalid or expired.');
      reviewer = authenticated;
      request.reviewer = authenticated;
    }
    if (!reviewer.permissions.includes('qke.morphology.review.decide')) {
      throw new ForbiddenException('Missing morphology decision permission.');
    }
    return true;
  }
}
