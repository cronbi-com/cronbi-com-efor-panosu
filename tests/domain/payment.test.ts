import { test } from "node:test";
import assert from "node:assert/strict";
import { calculatePayment } from "../../src/domain/payment.ts";
import {
  paymentCases,
  exampleParameters as parameters,
} from "../fixtures/payment-cases.ts";

for (const [hours, net, gross] of paymentCases) {
  test(`${hours} saat onaylı ücret örneği`, () => {
    const result = calculatePayment(hours, parameters);
    assert.equal(result.totalNetCents, net);
    assert.equal(result.totalGrossCents, gross);
    assert.deepEqual(result.blockers, []);
    assert.doesNotThrow(() => JSON.stringify(result));
  });
}
test("0 saat özel istisnadır, kesinti formülü uygulanmaz", () => {
  const result = calculatePayment("0", parameters);
  assert.equal(result.status, "zero");
  assert.equal(result.appliedFixedNetCents, "0");
  assert.equal(result.effortDifferenceCents, "0");
  assert.equal(result.contractedFixedNetCents, "7200000");
});
test("değişken hedef, asimetrik tolerans ve ücret", () => {
  const result = calculatePayment("250", {
    ...parameters,
    targetHours: "160",
    lowerTolerancePercent: "5",
    upperTolerancePercent: "25",
    hourlyRate: "300",
    fixedFee: "80000",
    vatPercent: "10",
  });
  assert.equal(result.lowerHourUnits, "15200");
  assert.equal(result.upperHourUnits, "20000");
  assert.equal(result.totalNetCents, "9500000");
  assert.equal(result.totalGrossCents, "10450000");
});
test("KDV dahil sabit girişten onaylı karşılık", () => {
  assert.equal(
    calculatePayment("200", {
      ...parameters,
      fixedFee: "86400",
      fixedFeeMode: "gross",
    }).totalNetCents,
    "7200000",
  );
});
test("ondalık oran, ücret, sınır ve kuruş hassasiyeti", () => {
  const r = calculatePayment("1.01", {
    ...parameters,
    targetHours: "1.01",
    lowerTolerancePercent: "0.5",
    upperTolerancePercent: "0.5",
    fixedFee: "0.05",
    vatPercent: "10",
  });
  assert.equal(r.lowerHourUnits, "100");
  assert.equal(r.upperHourUnits, "102");
  assert.equal(r.vatCents, "1");
  const excess = calculatePayment("220.01", {
    ...parameters,
    hourlyRate: "280.50",
  });
  assert.equal(excess.effortDifferenceCents, "281");
  const below = calculatePayment("179.99", {
    ...parameters,
    hourlyRate: "280.50",
  });
  assert.equal(below.effortDifferenceCents, "-281");
});
test("negatif toplam sıfırlanmaz, engel döner", () => {
  const r = calculatePayment("1", { ...parameters, hourlyRate: "500" });
  assert.equal(r.totalNetCents, "-1750000");
  assert.deepEqual(r.blockers, ["negative_total"]);
});
test("sıfır bedeller varsayılan ile değiştirilmez", () => {
  const r = calculatePayment("230", {
    ...parameters,
    hourlyRate: "0",
    fixedFee: "0",
    vatPercent: "0",
  });
  assert.equal(r.totalGrossCents, "0");
});
test("düzeltmeler para kalemidir, hedef ayın KDVsi toplama uygulanır", () => {
  const adjustments = [
    {
      id: "a",
      sourceMonth: "2026-11",
      targetMonth: "2026-12",
      amountNet: "100.01",
      direction: "credit",
      reason: "Mutabakat farkı",
      agreed: true,
    },
    {
      id: "b",
      sourceMonth: "2026-10",
      targetMonth: "2026-12",
      amountNet: "20.01",
      direction: "debit",
      reason: "Önceki fark",
      agreed: true,
    },
  ] as const;
  const r = calculatePayment("200", parameters, {
    month: "2026-12",
    adjustments,
  });
  assert.equal(r.adjustmentNetCents, "8000");
  assert.equal(r.totalNetCents, "7208000");
  assert.equal(r.totalGrossCents, "8649600");
  assert.equal(r.hoursUnits, "20000");
  assert.equal(r.completionBasisPoints, "10000");
  assert.equal(
    calculatePayment("0", parameters, { month: "2026-12", adjustments })
      .totalNetCents,
    "8000",
  );
  for (const change of [
    { agreed: false },
    { reason: "" },
    { amountNet: "0" },
    { sourceMonth: "2026-12" },
    { targetMonth: "2027-01" },
    { direction: "other" },
  ]) {
    assert.throws(() =>
      calculatePayment("200", parameters, {
        month: "2026-12",
        adjustments: [{ ...adjustments[0], ...change }] as never,
      }),
    );
  }
  assert.throws(() =>
    calculatePayment("200", parameters, {
      month: "2026-12",
      adjustments: [adjustments[0], adjustments[0]],
    }),
  );
  assert.throws(() => calculatePayment("200", parameters, { adjustments }));
});
test("hatalı parametreler sessizce hesaplanmaz", () => {
  for (const change of [
    { targetHours: "0" },
    { lowerTolerancePercent: "100.01" },
    { fixedFee: "-1" },
    { hourlyRate: "NaN" },
    { vatPercent: "-1" },
    { fixedFeeMode: "other" },
  ]) {
    assert.throws(() =>
      calculatePayment("200", { ...parameters, ...change } as never),
    );
  }
  assert.throws(() => calculatePayment("-1", parameters));
});

test("KDV dahil girdide dönüşüm kuruş farkı açıkça raporlanır", () => {
  const r = calculatePayment("200", {
    ...parameters,
    fixedFee: "72000.03",
    fixedFeeMode: "gross",
  });
  assert.equal(r.contractedFixedNetCents, "6000003");
  assert.equal(r.requestedFixedGrossCents, "7200003");
  assert.equal(r.fixedConversionRoundingCents, "1");
  assert.equal(r.totalGrossCents, "7200004");
  assert.deepEqual(r.blockers, ["fixed_conversion_rounding"]);
});
