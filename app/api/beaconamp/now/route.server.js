// The latest song title the relay saw on a station: ?url=<station url> → { name?, title?, at?, info? }.
import { nowFor } from '../../../../lib/beaconamp/server-state';
import { refuse } from '../../../../lib/beaconamp/request-guard';

export const dynamic = 'force-dynamic';

export function GET(request) {
  const denied = refuse(request);
  if (denied) return denied;
  const url = new URL(request.url).searchParams.get('url') || '';
  return Response.json(nowFor(url), { headers: { 'Cache-Control': 'no-store' } });
}
