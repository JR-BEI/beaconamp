// Two builds from one tree.
//   npm run build         the full app: a Next server with the API routes (relay, song titles,
//                         cover art, station search, oEmbed), bound to 127.0.0.1:3077.
//   npm run build:static  a static export for GitHub Pages under /beaconamp: no server, no
//                         API routes. NEXT_PUBLIC_BEACONAMP_STATIC=1 also switches the player's
//                         network paths (lib/beaconamp/mode.js).
// The API routes are named route.server.js. The full build lists 'server.js' as a page extension,
// so Next sees them as routes; the static build doesn't, so they aren't routes at all.
const isStatic = process.env.NEXT_PUBLIC_BEACONAMP_STATIC === '1';
const basePath = process.env.BEACONAMP_BASE_PATH ?? '/beaconamp';

// Security headers for the full app (a static host sets its own). The page may not be framed,
// sends no referrer, and asks for no device permissions.
const SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  pageExtensions: isStatic ? ['js', 'jsx'] : ['server.js', 'js', 'jsx'],
  ...(isStatic ? {
    output: 'export',
    basePath,
    assetPrefix: basePath ? `${basePath}/` : undefined,
    images: { unoptimized: true },
  } : {
    async headers() { return [{ source: '/:path*', headers: SECURITY_HEADERS }]; },
  }),
};

export default nextConfig;
