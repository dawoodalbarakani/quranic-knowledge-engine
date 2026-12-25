import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');
const nextConfig: NextConfig = {
  poweredByHeader: false,
  output: 'standalone',
  serverExternalPackages: ['pg', 'pg-native', '@qke/mcp'],
  distDir: process.env.NEXT_BUILD_DIR ?? '.next',
  reactStrictMode: true,
  experimental: {
    // Prevent dev hydration from blocking on the HMR WebSocket debug channel when WS upgrades are disabled.
    reactDebugChannel: false
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }
    ] }];
  }
};
export default withNextIntl(nextConfig);
