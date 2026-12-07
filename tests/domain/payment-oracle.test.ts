import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calculatePayment } from "../../src/domain/payment.ts";
import type { PaymentParameters } from "../../src/domain/types.ts";

// Python Decimal/ROUND_HALF_UP ile üretilmiş bağımsız beklenenler; seed 271828.
const cases = JSON.parse(
  readFileSync(
    new URL("../fixtures/payment-oracle.json", import.meta.url),
    "utf8",
  ),
) as {
  hours: string;
  parameters: PaymentParameters;
  expected: {
    totalNetCents: string;
    vatCents: string;
    totalGrossCents: string;
    lowerHourUnits: string;
    upperHourUnits: string;
  };
}[];
for (const [index, scenario] of cases.entries()) {
  test(`bağımsız Decimal örneği ${index + 1}`, () => {
    const actual = calculatePayment(scenario.hours, scenario.parameters);
    for (const [key, value] of Object.entries(scenario.expected))
      assert.equal(actual[key as keyof typeof scenario.expected], value);
  });
}
