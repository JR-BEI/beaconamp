// Which build this is. `npm run build:static` sets NEXT_PUBLIC_BEACONAMP_STATIC=1 (Next inlines it
// at build time): no server, so no relay, no ICY song titles. Everything else calls public,
// CORS-friendly APIs straight from the browser.
export const STATIC = process.env.NEXT_PUBLIC_BEACONAMP_STATIC === '1';
