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

  it('a window host fills its window and its sized sections give way to fit it', () => {
    const out = html({ host: { layout: 'window' } });
    expect(out).toContain('data-amp-layout="window"');
    expect(out).toContain('height:calc(100% + 12px)');
    expect(out).not.toContain('100vh');
    expect(out).not.toContain('overflow-y:auto');
    // The visualizer's default height beside the playlist is a basis that shrinks, with a floor.
    expect(out).toMatch(/flex:0 1 144px;min-height:48px/);
  });

  it('the page layout keeps fixed section heights', () => {
    const out = html();
    expect(out).not.toMatch(/flex:0 1 144px/);
    expect(out).toContain('height:144px');
  });

  it('a host that sets only some keys keeps the defaults for the rest', () => {
    const out = html({ host: { desktop: true } });
    expect(out).toContain('data-amp-layout="page"');
  });
});
