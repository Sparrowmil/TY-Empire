/**
 * Multi-currency helpers using integer minor units and decimal-string exchange
 * rates. Never performs floating-point arithmetic on monetary values.
 */

export type CurrencyMeta = {
  code: string;
  name: string;
  symbol: string;
  minorUnitExponent: number;
};

export function assertMinorUnitExponent(exponent: number): void {
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 4) {
    throw new RangeError("Currency minor unit exponent must be an integer between 0 and 4.");
  }
}

export function minorUnitsToDecimalString(
  amountMinor: bigint,
  exponent: number,
): string {
  assertMinorUnitExponent(exponent);
  const isNegative = amountMinor < BigInt(0);
  const abs = isNegative ? -amountMinor : amountMinor;

  if (exponent === 0) {
    return `${isNegative ? "-" : ""}${abs.toString()}`;
  }

  const divisor = BigInt(10) ** BigInt(exponent);
  const major = abs / divisor;
  const fraction = (abs % divisor).toString().padStart(exponent, "0");
  return `${isNegative ? "-" : ""}${major.toString()}.${fraction}`;
}

export function formatMoney(
  amountMinor: bigint | number,
  currency: CurrencyMeta,
  options?: { showDecimals?: boolean },
): string {
  const value =
    typeof amountMinor === "bigint"
      ? amountMinor
      : BigInt(Math.trunc(amountMinor));
  const exponent = currency.minorUnitExponent;
  assertMinorUnitExponent(exponent);

  const isNegative = value < BigInt(0);
  const abs = isNegative ? -value : value;
  const divisor = BigInt(10) ** BigInt(exponent);
  const major = (abs / divisor).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const remainder = abs % divisor;
  const showDecimals =
    exponent > 0 && (options?.showDecimals ?? remainder !== BigInt(0));
  let fraction = "";
  if (showDecimals && exponent > 0) {
    let digits = remainder.toString().padStart(exponent, "0");
    if (!options?.showDecimals) {
      digits = digits.replace(/0+$/, "");
    }
    if (digits.length > 0) {
      fraction = `.${digits}`;
    }
  }

  const symbol = currency.symbol;
  const needsSpace =
    /^[A-Za-z]+$/.test(symbol) || /[\u0600-\u06FF]/.test(symbol);
  const prefix = needsSpace ? `${symbol} ` : symbol;

  return `${isNegative ? "-" : ""}${prefix}${major}${fraction}`;
}

/**
 * Parses a decimal major-unit string (e.g. "125.50") into integer minor units.
 */
export function decimalStringToMinor(input: string, exponent: number): bigint {
  assertMinorUnitExponent(exponent);
  const cleaned = input.trim().replace(/,/g, "");
  const pattern =
    exponent === 0
      ? /^\d+$/
      : new RegExp(`^\\d+(?:\\.\\d{1,${exponent}})?$`);

  if (!pattern.test(cleaned)) {
    throw new TypeError(
      exponent === 0
        ? "Enter a valid whole-unit amount."
        : `Enter a valid amount with at most ${exponent} decimal places.`,
    );
  }

  const [majorPart, fractionPart = ""] = cleaned.split(".");
  const major = BigInt(majorPart);
  const fraction = BigInt(fractionPart.padEnd(exponent, "0") || "0");
  return major * BigInt(10) ** BigInt(exponent) + fraction;
}

export function parseDecimalRate(rate: string): {
  numerator: bigint;
  scale: number;
} {
  const cleaned = rate.trim();
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
    throw new TypeError("Exchange rate must be a positive decimal string.");
  }

  const [whole, fraction = ""] = cleaned.split(".");
  const numerator = BigInt(`${whole}${fraction}`);
  if (numerator <= BigInt(0)) {
    throw new RangeError("Exchange rate must be greater than zero.");
  }
  return { numerator, scale: fraction.length };
}

/**
 * Converts an amount in minor units of one currency to minor units of another
 * using a decimal-string rate (target major units per 1 source major unit).
 * Rounds half away from zero at the target minor unit.
 */
export function convertMinorUnits(input: {
  amountMinor: bigint;
  fromExponent: number;
  toExponent: number;
  rate: string;
}): bigint {
  const { amountMinor, fromExponent, toExponent, rate } = input;
  assertMinorUnitExponent(fromExponent);
  assertMinorUnitExponent(toExponent);

  const { numerator, scale } = parseDecimalRate(rate);
  const isNegative = amountMinor < BigInt(0);
  const abs = isNegative ? -amountMinor : amountMinor;
  if (abs === BigInt(0)) {
    return BigInt(0);
  }

  const product = abs * numerator;
  const shift = fromExponent + scale - toExponent;

  let converted: bigint;
  if (shift <= 0) {
    converted = product * BigInt(10) ** BigInt(-shift);
  } else {
    const divisor = BigInt(10) ** BigInt(shift);
    const quotient = product / divisor;
    const remainder = product % divisor;
    converted = remainder * BigInt(2) >= divisor ? quotient + BigInt(1) : quotient;
  }

  return isNegative ? -converted : converted;
}
