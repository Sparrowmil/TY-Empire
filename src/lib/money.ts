/**
 * Safe NGN integer-kobo formatting and conversion utilities.
 * Never perform floating-point arithmetic on monetary values.
 */

export function formatNgn(kobo: bigint | number, options?: { showDecimals?: boolean }): string {
  const value = typeof kobo === "bigint" ? kobo : BigInt(Math.trunc(kobo));
  const isNegative = value < BigInt(0);
  const abs = isNegative ? -value : value;
  const naira = abs / BigInt(100);
  const remainder = abs % BigInt(100);
  const nairaStr = naira.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const showDecimals = options?.showDecimals ?? remainder !== BigInt(0);
  const suffix = showDecimals ? `.${remainder.toString().padStart(2, "0")}` : "";
  return `${isNegative ? "-" : ""}₦${nairaStr}${suffix}`;
}

/**
 * Parses a decimal Naira input string (e.g. "12500.50") into integer kobo bigint.
 */
export function nairaStringToKobo(input: string): bigint {
  const cleaned = input.trim().replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) {
    throw new TypeError("Enter a valid Naira amount with at most two decimal places.");
  }
  const nairaPart = BigInt(match[1]);
  const koboPart = BigInt((match[2] ?? "").padEnd(2, "0"));
  return nairaPart * BigInt(100) + koboPart;
}

export function sumKobo(values: readonly bigint[]): bigint {
  return values.reduce((acc, v) => acc + v, BigInt(0));
}

export function applyBasisPoints(amountKobo: bigint, basisPoints: number): bigint {
  if (amountKobo < BigInt(0)) {
    throw new RangeError("Amount cannot be negative.");
  }
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 0 || basisPoints > 10_000) {
    throw new RangeError("Basis points must be between 0 and 10000.");
  }
  return (amountKobo * BigInt(basisPoints) + BigInt(5_000)) / BigInt(10_000);
}
