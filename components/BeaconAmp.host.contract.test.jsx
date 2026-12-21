// @vitest-environment node
// The host prop: without it the player is the public demo; with it, only what the host set changes.
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import BeaconAmp from './BeaconAmp';

const html = (props) => renderToString(<BeaconAmp {...props} />);

describe('BeaconAmp host prop', () => {
  it('renders the public page layout by default', () => {
    const out = html();
    expect(out).toContain('data-amp-layout="page"');
    expect(out).toContain('overflow-y:auto');
    expect(out).not.toContain('data-amp="sp-heart"');
  });

  it('a window host gets the window layout and its bottom spacer', () => {
    const out = html({ host: { layout: 'window' } });
    expect(out).toContain('data-amp-layout="window"');
    expect(out).toContain('calc(100vh - 120px)');
    expect(out).not.toContain('overflow-y:auto');
  });

  it('a host that sets only some keys keeps the defaults for the rest', () => {
    const out = html({ host: { desktop: true } });
    expect(out).toContain('data-amp-layout="page"');
  });
});
