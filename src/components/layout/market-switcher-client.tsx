"use client";

import { Globe2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setMarketPreference } from "@/app/actions/market";

export type MarketSwitcherOption = {
  code: string;
  name: string;
  baseCurrencyCode: string;
  currencies: {
    code: string;
    name: string;
    symbol: string;
    isDefault: boolean;
  }[];
};

export function MarketSwitcherClient({
  markets,
  currentMarketCode,
  currentCurrencyCode,
}: {
  markets: MarketSwitcherOption[];
  currentMarketCode: string;
  currentCurrencyCode: string;
}) {
  const router = useRouter();
  const [marketCode, setMarketCode] = useState(currentMarketCode);
  const [currencyCode, setCurrencyCode] = useState(currentCurrencyCode);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  const activeMarket = markets.find((m) => m.code === marketCode) ?? markets[0];

  function apply(nextMarket: string, nextCurrency: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await setMarketPreference({
        marketCode: nextMarket,
        currencyCode: nextCurrency,
      });
      if (!result.ok) {
        setMessage(result.message ?? "Unable to update market.");
        return;
      }
      router.refresh();
    });
  }

  function handleMarketChange(nextMarketCode: string) {
    const nextMarket = markets.find((m) => m.code === nextMarketCode);
    if (!nextMarket) return;
    const nextCurrency =
      nextMarket.currencies.find((c) => c.code === currencyCode) ??
      nextMarket.currencies.find((c) => c.code === nextMarket.baseCurrencyCode) ??
      nextMarket.currencies[0];
    setMarketCode(nextMarket.code);
    setCurrencyCode(nextCurrency.code);
    apply(nextMarket.code, nextCurrency.code);
  }

  function handleCurrencyChange(nextCurrencyCode: string) {
    setCurrencyCode(nextCurrencyCode);
    apply(marketCode, nextCurrencyCode);
  }

  const selectClass =
    "h-10 cursor-pointer bg-transparent pr-1 text-[12px] font-semibold tracking-[0.02em] text-pure focus:outline-none disabled:opacity-60 [&_option]:bg-onyx [&_option]:text-pure";

  return (
    <div className="flex items-center gap-2">
      <div className="inline-flex h-10 items-center gap-1 rounded-full border border-champagne/35 bg-white/[0.04] pl-3 transition-colors hover:border-champagne/60">
        <Globe2 className="h-4 w-4 shrink-0 text-goldlight" strokeWidth={1.7} />
        <label className="sr-only" htmlFor="market-switcher-country">
          Shopping market
        </label>
        <select
          id="market-switcher-country"
          aria-label="Shopping market"
          value={marketCode}
          disabled={pending}
          onChange={(event) => handleMarketChange(event.target.value)}
          className={`${selectClass} max-w-[105px]`}
        >
          {markets.map((market) => (
            <option key={market.code} value={market.code}>
              {market.name}
            </option>
          ))}
        </select>

        <span aria-hidden="true" className="h-4 w-px bg-pure/20" />

        <label className="sr-only" htmlFor="market-switcher-currency">
          Display currency
        </label>
        <select
          id="market-switcher-currency"
          aria-label="Display currency"
          value={currencyCode}
          disabled={pending}
          onChange={(event) => handleCurrencyChange(event.target.value)}
          className={`${selectClass} max-w-[76px] pr-2`}
        >
          {(activeMarket?.currencies ?? []).map((currency) => (
            <option key={currency.code} value={currency.code}>
              {currency.code} {currency.symbol}
            </option>
          ))}
        </select>
      </div>

      <span aria-live="polite" className={message ? "text-[10px] text-red-300" : "sr-only"}>
        {message ?? (pending ? "Updating market..." : "")}
      </span>
    </div>
  );
}
