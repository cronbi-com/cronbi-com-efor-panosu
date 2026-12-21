import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../fixtures/server-state.ts";
import { snapshot, item } from "../fixtures/tasks.ts";
import { computeReview, boardResponse } from "../../src/server/calculation.ts";
import { boardView, invoice } from "../../src/web/views/board.ts";
import { calculatePayment } from "../../src/domain/payment.ts";
import { exampleParameters } from "../fixtures/payment-cases.ts";
import { previewHtml } from "../../src/web/views/preview.ts";
import {
  feeForm,
  adjustmentForm,
  closureView,
} from "../../src/web/views/admin.ts";

test("sıfır saatli açık ayda fatura varmış gibi toplam veya kesinti gösterilmez", () => {
  const s = state();
  s.source = snapshot();
  const b = boardResponse(computeReview(s, "2026-12"), "ongoing");
  const html = invoice(b.people[0]!, "ongoing");
  assert.match(html, /Henüz|henüz/);
  assert.match(html, /hizmet bedeli 0 TL/);
  assert.doesNotMatch(html, /21.600|Kesin fatura|Toplam · KDV dahil/);
  const final = invoice(
    boardResponse(computeReview(s, "2026-12"), "final").people[0]!,
    "final",
  );
  assert.match(final, /0,00 TL/);
  assert.match(final, /Eksik efor formülü uygulanmadı/);
});

for (const [hours, tone] of [
  ["0", "zero"],
  ["150", "low"],
  ["179.99", "low"],
  ["180", "within"],
  ["200", "within"],
  ["220", "within"],
  ["220.01", "high"],
  ["230", "high"],
  ["500", "high"],
])
  test(`${hours} saat göstergesi doğru aralıkta; ön hesap ve kesin ücret aynı formüle dayanır`, () => {
    const review = computeReview(state(), "2026-12");
    review.people[0]!.invoice = calculatePayment(hours!, exampleParameters);
    const person = boardResponse(review, "review").people[0]!;
    const html = invoice(person, "review");
    assert.match(html, new RegExp(`effort-chart ${tone}`));
    assert.match(
      html,
      new RegExp(
        `aria-valuenow="${hours === "179.99" ? "179.99" : hours === "220.01" ? "220.01" : hours}"`,
      ),
    );
    assert.match(html, /role="meter"/);
    assert.match(html, /180–220 saat/);
    assert.doesNotMatch(html, /Çizgili bölüm|aştınız|gösterir/);
    if (Number(hours) > 220) assert.match(html, /class="effort-excess"/);
    if (hours === "0") assert.match(html, /Eksik efor formülü uygulanmadı/);
  });
test("saat göstergesi kişiye ait hedef/toleransları kullanır; 180–220 sabit kodlanmaz", () => {
  const review = computeReview(state(), "2026-12");
  review.people[0]!.invoice = calculatePayment("120", {
    ...exampleParameters,
    targetHours: "100",
  });
  const html = invoice(boardResponse(review, "review").people[0]!, "review");
  assert.match(html, /90–110 saat/);
  assert.match(html, /Fazla efor: 10 saat/);
  assert.doesNotMatch(html, /180–220/);
});
test("ücret açıklaması sunucunun yeni oran ve bedellerini kullanır", () => {
  const s = state();
  s.parameters[0]!.values = {
    hourlyRate: "300",
    fixedFee: "80000",
    fixedFeeMode: "net",
    vatPercent: "10",
  };
  s.source = snapshot(
    ...Array.from({ length: 26 }, (_, i) =>
      item(String(i + 1), { labels: [{ name: "L" }] }),
    ),
  );
  const b = boardResponse(computeReview(s, "2026-12"), "review");
  const html = invoice(b.people[0]!, "review");
  assert.match(html, /14 × 300,00 TL = 4.200,00 TL/);
  assert.match(html, /92.620,00 TL/);
  assert.doesNotMatch(html, /280,00 TL/);
});
test("görev ve kişi metni HTML olarak işlenmez; tamamlanmış etiketsiz görev kapanışı engeller", () => {
  const s = state();
  s.staff[0]!.display_name = '<img src=x onerror="bad">';
  s.source = snapshot(
    item("1", { labels: [], name: "<script>bad()</script>" }),
  );
  const result = computeReview(s, "2026-12");
  const html = boardView(boardResponse(result, "review"), "person-a");
  assert.doesNotMatch(html, /<img|<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /Süre etiketi olmayan görevler/);
  assert.equal(result.ledger.controls.length, 1);
  assert.deepEqual(result.ledger.controls[0]!.reasons, ["missing_size"]);
  const closure = closureView(s, "2026-12", {
    reviewId: "r",
    revision: s.revision,
    payload: result,
  });
  assert.doesNotMatch(closure, /Süre etiketi olmayan görevler|bad\(\)/);
});
test("çalışan dökümünde alt görevin üst görev kodu ve adı güvenli gösterilir", () => {
  const s = state();
  s.source = snapshot(
    item("1", { name: "<img src=x onerror=bad>" }),
    item("2", { name: "Takip kaydı", parent: "1" }),
    item("3", { name: "Alt görev", parent: "2" }),
  );
  const review = computeReview(s, "2026-12");
  const html = boardView(boardResponse(review, "review"), "person-a");
  assert.match(html, /Üst görevler:/);
  assert.match(html, /TASK-1 · &lt;img/);
  assert.match(html, /TASK-2 · Takip kaydı/);
  assert.doesNotMatch(html, /<img/);
  assert.equal(review.people[0]!.invoice.hoursUnits, "300");
});
test("ücret formu kapsamı okunur gösterir, kapalı ayı kilitler; Kasım fark kaynağı seçilebilir", () => {
  const s = state();
  s.periods[1] = { month: "2026-12", format: "v2", status: "closed" };
  const html = feeForm(s, "default", "2026-12");
  assert.match(html, /Düzenlenen kapsam/);
  assert.match(html, /Ortak varsayılan/);
  assert.match(html, /<fieldset disabled>/);
  const adjustment = adjustmentForm(s, "2027-01");
  assert.match(adjustment, /name="sourceMonth"[^>]*min="1900-01"/);
});
test("açılmamış dönemde kapanış düğmesi yok; yeni dönem ilk eksik aydan önerilir", () => {
  const s = state();
  s.periods = [];
  const html = closureView(s, "2027-01", null);
  assert.doesNotMatch(html, /data-action="review"/);
  assert.match(html, /name="month"[^>]*value="2026-12"/);
});
test("yeni title modalı ve ana ücret formunda alan kimlikleri çakışmaz", () => {
  const s = state();
  const main = feeForm(s, "default", "2027-01");
  const modal = feeForm(s, "new", "2027-01", true);
  const ids = [...(main + modal).matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
});
test("hesaptan çıkarılan kişi önizlemeden kaybolmaz; bütün açık aylar adlarıyla görünür", () => {
  const before = [
    {
      memberId: "a",
      displayName: "Çalışan A",
      invoice: { totalGrossCents: "9412800" },
    },
  ];
  const html = previewHtml({
    revision: "1",
    command: {
      type: "save_staff",
      displayName: "Çalışan A",
      activeFrom: "2026-12",
      excluded: true,
    },
    month: "2026-12",
    proposed: { id: null },
    configurationAfter: {},
    impact: { before, after: [] },
    impacts: [
      { month: "2026-12", before, after: [] },
      { month: "2027-01", before, after: [] },
    ],
  });
  assert.equal([...html.matchAll(/Hesap dışı/g)].length, 3);
  assert.match(html, /94.128,00 TL/);
  assert.match(html, /Aralık 2026/);
  assert.match(html, /Ocak 2027/);
  assert.doesNotMatch(html, /Ocak 2027 itibarıyla/);
});
