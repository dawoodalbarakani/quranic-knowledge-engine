import { Body, Controller, HttpCode, Post, Req, UseGuards, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { ReviewerAuthGuard } from './reviewer-auth.guard.js';

interface AuthRequest { headers: { 'user-agent'?: string }; ip?: string; reviewer?: { id:string; sessionId:string; email:string; displayName:string; permissions:string[] } }

@Controller('v1/auth')
export class AuthController {
  constructor(private readonly auth:AuthService) {}

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: {email?:unknown;password?:unknown},@Req() request:AuthRequest) {
    if (typeof body.email!=='string' || body.email.length>320 || typeof body.password!=='string' || body.password.length>1024) {
      throw new BadRequestException('A valid email and password are required.');
    }
    return this.auth.login(body.email,body.password,request.headers['user-agent'],request.ip);
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(ReviewerAuthGuard)
  async logout(@Req() request:AuthRequest):Promise<void> {
    if (!request.reviewer) throw new UnauthorizedException();
    await this.auth.revoke(request.reviewer.sessionId);
  }

  @Post('me')
  @HttpCode(200)
  @UseGuards(ReviewerAuthGuard)
  async me(@Req() request:AuthRequest) {
    if (!request.reviewer) throw new UnauthorizedException();
    return {reviewer:request.reviewer};
  }
}
