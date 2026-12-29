import { io } from "next/cache";
import { MarketSwitcherClient } from "@/components/layout/market-switcher-client";
import { getActiveMarkets, getMarketContext } from "@/lib/server/services/markets";

export function MarketSwitcherFallback() {
  return (
    <span className="inline-flex h-10 items-center gap-1.5 rounded-full border border-champagne/35 bg-white/[0.04] px-3.5 text-[11px] font-semibold tracking-[0.04em] text-pure/85">
      Market · Currency
    </span>
  );
}

export async function MarketSwitcher() {
  await io();
  const [markets, context] = await Promise.all([
    getActiveMarkets(),
    getMarketContext(),
  ]);

  if (markets.length === 0) {
    return (
      <span className="inline-flex h-10 items-center rounded-full border border-champagne/35 bg-white/[0.04] px-3.5 text-[11px] font-semibold tracking-[0.04em] text-pure">
        {context.market.name} · {context.currency.code}
      </span>
    );
  }

  return (
    <MarketSwitcherClient
      markets={markets.map((market) => ({
        code: market.code,
        name: market.name,
        baseCurrencyCode: market.baseCurrencyCode,
        currencies: market.currencies.map((currency) => ({
          code: currency.code,
          name: currency.name,
          symbol: currency.symbol,
          isDefault: currency.isDefault,
        })),
      }))}
      currentMarketCode={context.market.code}
      currentCurrencyCode={context.currency.code}
    />
  );
}
