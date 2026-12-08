import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseDecimal,
  parseMoneyInput,
  divideRounded,
  decimalFromUnits,
} from "../../src/domain/money.ts";

test("decimal sözleşmesi iki basamağa kadar kesin çözülür", () => {
  assert.equal(parseDecimal("241.8"), 24180n);
  assert.equal(parseDecimal("0"), 0n);
  assert.equal(
    parseDecimal("1234567890123456789012.34"),
    123456789012345678901234n,
  );
  assert.equal(decimalFromUnits(-125050n), "-1250.50");
});
for (const input of [
  "-1",
  "NaN",
  "Infinity",
  "1e3",
  "1.001",
  "",
  " 1",
  "1,50",
  "1.",
  "12345678901234567890123.00",
]) {
  test(`geçersiz decimal reddedilir: ${input}`, () =>
    assert.throws(() => parseDecimal(input)));
}
for (const [input, cents] of [
  ["1250.50", 125050n],
  ["1250,50", 125050n],
  ["1.250,50", 125050n],
  ["1.250", 125000n],
  ["0", 0n],
] as const) {
  test(`para girişi ${input}`, () =>
    assert.equal(parseMoneyInput(input), cents));
}
for (const input of [
  "1,250.50",
  "12.50.00",
  "1.23,45",
  "1,234",
  "-1",
  "1.2345",
]) {
  test(`belirsiz para girişi reddedilir: ${input}`, () =>
    assert.throws(() => parseMoneyInput(input)));
}
test("yarımlar iki yönde sıfırdan uzağa, ara değerler en yakın kuruşa", () => {
  assert.equal(divideRounded(1n, 2n), 1n);
  assert.equal(divideRounded(-1n, 2n), -1n);
  assert.equal(divideRounded(149n, 100n), 1n);
  assert.equal(divideRounded(-149n, 100n), -1n);
  assert.throws(() => divideRounded(1n, 0n));
});
