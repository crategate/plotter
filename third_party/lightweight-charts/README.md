# TradingView Lightweight Charts

This app depends on `lightweight-charts` (npm), licensed under the Apache License, Version 2.0.

- `LICENSE` is the license text shipped inside the npm package.
- `NOTICE` is the attribution notice from the upstream repository:
  https://github.com/tradingview/lightweight-charts/blob/master/NOTICE

## Attribution requirement

The package README states:

> This license requires specifying TradingView as the product creator.
> You shall add the "attribution notice" from the NOTICE file and a link to <https://www.tradingview.com/> to the page of your website or mobile application that is available to your users.

The app satisfies the link requirement in two places:

- The library's own attribution logo on the chart (`layout.attributionLogo`, on by default in 5.3.0).
- A text link in the app footer (`src/App.tsx`).

Either one is enough on its own. Do not remove both.
