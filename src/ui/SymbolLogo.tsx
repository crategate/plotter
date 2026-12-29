import { useEffect, useState } from 'react';
import { applyFavicon, monogramDataUrl, resolveSymbolLogo } from './symbolLogo';

export function useSymbolLogoUrl(symbol: string): string {
  const [url, setUrl] = useState(() => monogramDataUrl(symbol));

  useEffect(() => {
    let cancelled = false;
    setUrl(monogramDataUrl(symbol));
    void resolveSymbolLogo(symbol).then((resolved) => {
      if (!cancelled) setUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [symbol]);

  return url;
}

export function useSymbolFavicon(symbol: string): void {
  useEffect(() => {
    let cancelled = false;
    applyFavicon(monogramDataUrl(symbol));
    void resolveSymbolLogo(symbol).then((resolved) => {
      if (!cancelled) applyFavicon(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [symbol]);
}

export function SymbolLogo({ symbol, className = '' }: { symbol: string; className?: string }) {
  const src = useSymbolLogoUrl(symbol);
  return (
    <img
      src={src}
      alt={`${symbol} logo`}
      title={`${symbol} logo`}
      className={`shrink-0 rounded-soft object-contain ${className}`}
    />
  );
}
