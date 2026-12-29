import "server-only";

export type Kobo = bigint;

export function parseKobo(value: string): Kobo {
  if (!/^\d+$/.test(value)) {
    throw new TypeError("Kobo values must be unsigned integer strings.");
  }

  return BigInt(value);
}

export function calculateLineTotalKobo(
  unitPriceKobo: Kobo,
  quantity: number,
): Kobo {
  if (unitPriceKobo < BigInt(0)) {
    throw new RangeError("Unit price cannot be negative.");
  }

  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new RangeError("Quantity must be a positive safe integer.");
  }

  return unitPriceKobo * BigInt(quantity);
}

export function calculateDepositKobo(
  totalKobo: Kobo,
  depositBasisPoints: number,
): Kobo {
  if (totalKobo < BigInt(0)) {
    throw new RangeError("Order total cannot be negative.");
  }

  if (
    !Number.isSafeInteger(depositBasisPoints) ||
    depositBasisPoints < 0 ||
    depositBasisPoints > 10_000
  ) {
    throw new RangeError("Deposit basis points must be between 0 and 10000.");
  }

  return (
    (totalKobo * BigInt(depositBasisPoints) + BigInt(5_000)) /
    BigInt(10_000)
  );
}

export function calculateBalanceKobo(
  totalKobo: Kobo,
  depositKobo: Kobo,
): Kobo {
  if (
    totalKobo < BigInt(0) ||
    depositKobo < BigInt(0) ||
    depositKobo > totalKobo
  ) {
    throw new RangeError("Deposit must be between zero and the order total.");
  }

  return totalKobo - depositKobo;
}
