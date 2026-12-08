import { test } from "node:test";
import assert from "node:assert/strict";
import {
  money,
  units,
  decimalInput,
  csv,
  esc,
  nextMonth,
  monthName,
  dateTime,
} from "../../src/web/format.ts";

test("para gösterimi büyük tutarlarda ve negatif kuruşlarda hassasiyet kaybetmez", () => {
  assert.equal(money("9372480"), "93.724,80 TL");
  assert.equal(money("-1"), "−0,01 TL");
  assert.equal(
    money("12345678901234567890123"),
    "123.456.789.012.345.678.901,23 TL",
  );
  assert.equal(units("24180"), "241,8");
  assert.equal(units("-1"), "−0,01");
  for (const input of ["1250.50", "1250,50", "1.250,50"])
    assert.equal(decimalInput(input), "1250.50");
});
test("dönem ve son aktarım gösterimi sabit Türkiye takvimini kullanır", () => {
  assert.equal(nextMonth("2026-12"), "2027-01");
  assert.equal(monthName("2026-12"), "Aralık 2026");
  assert.match(dateTime("2026-12-31T22:15:00Z"), /1 Oca 2027.*01:15/);
  assert.equal(dateTime(null), "Henüz başarılı aktarım yok");
});
test("CSV ve HTML metinleri formül/etiket olarak çalıştırılamaz", () => {
  const result = csv([
    ["=SUM(1;1)", " \t@x", 'a"b', "satır\nmetni", "−2.800,00 TL"],
  ]);
  assert.equal(
    result,
    '\uFEFF"\'=SUM(1;1)";"\' \t@x";"a""b";"satır\nmetni";"−2.800,00 TL"',
  );
  assert.equal(
    esc('<img src=x onerror="x">'),
    "&lt;img src=x onerror=&quot;x&quot;&gt;",
  );
});
