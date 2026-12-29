import { INSTRUMENTS } from '../data/instruments';

const LOGOAPI = 'https://logoapi.sh';
const SPOTHQ_ICONS = 'https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/svg/color';
const FAVICON_SIZE = 64;
const CACHE_TTL_MS = 1000 * 60 * 60 * 6;

const PALETTE = [
  '#f7931a', '#2962ff', '#26a69a', '#7c4dff', '#ec407a', '#ef5350',
  '#5c6bc0', '#00897b', '#d81b60', '#6d4c41', '#546e7a', '#c0ca33',
];

function assetClassOf(symbol: string): string | undefined {
  const upper = symbol.toUpperCase();
  const found = INSTRUMENTS.find((item) => item.symbol === upper);
  if (found) return found.assetClass;
  return upper.endsWith('USD') ? 'crypto' : 'stock';
}

export function cryptoBase(symbol: string): string {
  const upper = symbol.toUpperCase();
  return upper.endsWith('USD') ? upper.slice(0, -3) : upper;
}

/** Ordered remote logo URLs (all CORS-enabled) to try before falling back to a monogram tile. */
export function logoCandidates(symbol: string): string[] {
  const upper = symbol.toUpperCase();
  if (assetClassOf(upper) === 'crypto') {
    const base = cryptoBase(upper);
    return [
      `${LOGOAPI}/crypto/${encodeURIComponent(base)}.png?size=128`,
      `${SPOTHQ_ICONS}/${encodeURIComponent(base.toLowerCase())}.svg`,
    ];
  }
  if (assetClassOf(upper) === 'fx' || assetClassOf(upper) === 'bond') return [];
  return [`${LOGOAPI}/ticker/${encodeURIComponent(upper)}.png?size=128`];
}

export function monogramText(symbol: string): string {
  const upper = symbol.toUpperCase();
  const yieldMatch = /^US(\d+)Y$/.exec(upper);
  if (yieldMatch) return `${yieldMatch[1]}Y`;
  if (upper === 'USDJPY') return 'UJ';
  return cryptoBase(upper).slice(0, 4);
}

export function monogramColor(symbol: string): string {
  let hash = 0;
  for (const ch of symbol) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length] ?? PALETTE[0];
}

/** Distinct data URI per symbol so Firefox never serves a stale cached tab icon. */
export function monogramDataUrl(symbol: string): string {
  const label = monogramText(symbol);
  const bg = monogramColor(symbol);
  const fontSize = label.length >= 4 ? 22 : label.length === 3 ? 26 : 30;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><rect width="64" height="64" rx="14" fill="${bg}"/><text x="32" y="32" dominant-baseline="central" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="${fontSize}" fill="#ffffff">${label}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function drawTile(source: HTMLImageElement): string {
  const canvas = document.createElement('canvas');
  canvas.width = FAVICON_SIZE;
  canvas.height = FAVICON_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(0, 0, FAVICON_SIZE, FAVICON_SIZE, 14);
  ctx.fill();
  const pad = 8;
  const inner = FAVICON_SIZE - pad * 2;
  const scale = Math.min(inner / source.naturalWidth, inner / source.naturalHeight);
  const w = source.naturalWidth * scale;
  const h = source.naturalHeight * scale;
  ctx.drawImage(source, (FAVICON_SIZE - w) / 2, (FAVICON_SIZE - h) / 2, w, h);
  return canvas.toDataURL('image/png');
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (img.naturalWidth === 0 || img.naturalHeight === 0) reject(new Error(`Empty image: ${url}`));
      else resolve(img);
    };
    img.onerror = () => reject(new Error(`Failed to load logo: ${url}`));
    img.src = url;
  });
}

const cache = new Map<string, { url: string; expiresAt: number }>();
const pending = new Map<string, Promise<string>>();

/** Resolves to a self-contained PNG data URI (or monogram SVG data URI) for favicon + UI use. */
export function resolveSymbolLogo(symbol: string): Promise<string> {
  const key = symbol.toUpperCase();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.url);
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;

  const run = (async (): Promise<string> => {
    for (const candidate of logoCandidates(key)) {
      try {
        const img = await loadImage(candidate);
        const png = drawTile(img);
        cache.set(key, { url: png, expiresAt: Date.now() + CACHE_TTL_MS });
        return png;
      } catch {
        // Try the next source, then the local monogram badge.
      }
    }
    const fallback = monogramDataUrl(key);
    cache.set(key, { url: fallback, expiresAt: Date.now() + 60_000 });
    return fallback;
  })().finally(() => pending.delete(key));

  pending.set(key, run);
  return run;
}

export function applyFavicon(href: string, doc: Document = document): void {
  let link = doc.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) {
    link = doc.createElement('link');
    link.rel = 'icon';
    doc.head.appendChild(link);
  }
  link.type = href.startsWith('data:image/svg+xml') ? 'image/svg+xml' : 'image/png';
  if (link.getAttribute('href') !== href) link.setAttribute('href', href);
}
