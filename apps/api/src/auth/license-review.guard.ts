import { CanActivate,ExecutionContext,ForbiddenException,Injectable,UnauthorizedException } from '@nestjs/common';
import { AuthService,type AuthenticatedReviewer } from './auth.service.js';
interface LicenseRequest {headers:{authorization?:string};reviewer?:AuthenticatedReviewer}
@Injectable()
export class LicenseReviewGuard implements CanActivate {
 constructor(private readonly auth:AuthService){}
 async canActivate(context:ExecutionContext):Promise<boolean>{
  const request=context.switchToHttp().getRequest<LicenseRequest>();
  const parts=(request.headers.authorization??'').trim().split(/\s+/);
  if(parts.length!==2||parts[0]?.toLowerCase()!=='bearer')throw new UnauthorizedException('Administrator authentication is required.');
  const reviewer=await this.auth.authenticate(parts[1]!);
  if(!reviewer)throw new UnauthorizedException('Administrator session is invalid or expired.');
  if(!reviewer.permissions.includes('qke.morphology.license.review'))throw new ForbiddenException('Missing morphology license review permission.');
  request.reviewer=reviewer;return true;
 }
}
