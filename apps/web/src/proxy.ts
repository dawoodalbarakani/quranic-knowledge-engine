import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

export default createMiddleware(routing);

export const config = {
  matcher: ['/((?!api|v1|mcp|oauth|\\.well-known|_next|_vercel|.*\\..*).*)']
};
