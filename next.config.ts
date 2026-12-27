import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  compress: true,
  serverExternalPackages: ['bwip-js', 'pdf-lib', 'exceljs', '@prisma/client', '.prisma/client'],
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true },
  // Keep local .env secrets out of the traced server bundle. Do not exclude
  // broad folder names here: Next matches these as substrings and can remove
  // node_modules files such as next/dist/server/async-storage.
  outputFileTracingExcludes: {
    '*': ['.env', '.env.*'],
  },
  images: {
    // Cloudflare Workers has no Next.js image optimizer; images are served as stored.
    unoptimized: true,
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'recharts'],
    staleTimes: { dynamic: 30, static: 180 },
  },
  async headers() {
    return [
      {
        source: '/_next/static/(.*)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ];
  },
};

export default nextConfig;
