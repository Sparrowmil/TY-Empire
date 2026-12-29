import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  calculateBalanceKobo,
  calculateDepositKobo,
  calculateLineTotalKobo,
  parseKobo,
} from "./pricing";

describe("pricing service", () => {
  it("parses unsigned integer kobo strings", () => {
    expect(parseKobo("125000")).toBe(BigInt(125_000));
  });

  it("rejects malformed kobo strings", () => {
    expect(() => parseKobo("12.50")).toThrow(TypeError);
  });

  it("calculates a line total using integer arithmetic", () => {
    expect(
      calculateLineTotalKobo(parseKobo("125000"), 3),
    ).toBe(BigInt(375_000));
  });

  it("rounds deposit basis points to the nearest kobo", () => {
    expect(
      calculateDepositKobo(parseKobo("10001"), 5_000),
    ).toBe(BigInt(5_001));
  });

  it("calculates a balance without allowing an overpayment", () => {
    expect(
      calculateBalanceKobo(parseKobo("100000"), parseKobo("30000")),
    ).toBe(BigInt(70_000));
    expect(() =>
      calculateBalanceKobo(parseKobo("100000"), parseKobo("100001")),
    ).toThrow(RangeError);
  });
});
