import type { NextConfig } from 'next';

const API = process.env.API_URL ?? 'http://localhost:5100';

const config: NextConfig = {
  // The browser talks to the API through the Next.js origin, so the refresh cookie is first-party.
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${API}/api/:path*` },
      { source: '/uploads/:path*', destination: `${API}/uploads/:path*` },
    ];
  },
  output: 'standalone',
  devIndicators: false,
};
export default config;
