import { describe, expect, it } from 'vitest';
import { applyFavicon, logoCandidates, monogramDataUrl, monogramText } from './symbolLogo';

describe('symbolLogo', () => {
  it('builds ticker and crypto logo URLs from symbols', () => {
    expect(logoCandidates('AAPL')).toEqual(['https://logoapi.sh/ticker/AAPL.png?size=128']);
    expect(logoCandidates('BTCUSD')[0]).toBe('https://logoapi.sh/crypto/BTC.png?size=128');
    expect(logoCandidates('LTCUSD')[1]).toContain('/ltc.svg');
  });

  it('uses monograms directly for FX and bond yields', () => {
    expect(logoCandidates('USDJPY')).toEqual([]);
    expect(logoCandidates('US10Y')).toEqual([]);
    expect(monogramText('US10Y')).toBe('10Y');
    expect(monogramText('BTCUSD')).toBe('BTC');
  });

  it('produces distinct, URL-encoded SVG data URIs per symbol for cache busting', () => {
    const btc = monogramDataUrl('BTCUSD');
    const eth = monogramDataUrl('ETHUSD');
    expect(btc).not.toBe(eth);
    expect(btc.startsWith('data:image/svg+xml,')).toBe(true);
    expect(decodeURIComponent(btc)).toContain('BTC');
  });

  it('updates an existing favicon link in place', () => {
    const attrs: Record<string, string> = { href: 'old.svg' };
    const link = {
      rel: 'icon',
      type: '',
      getAttribute: (name: string) => attrs[name] ?? null,
      setAttribute: (name: string, value: string) => { attrs[name] = value; },
    };
    const doc = {
      querySelector: () => link,
      createElement: () => link,
      head: { appendChild: () => {} },
    } as unknown as Document;
    applyFavicon('data:image/png;base64,aaa', doc);
    applyFavicon('data:image/svg+xml,bbb', doc);
    expect(attrs.href).toBe('data:image/svg+xml,bbb');
    expect(link.type).toBe('image/svg+xml');
  });
});
