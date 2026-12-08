import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../fixtures/server-state.ts";
import { snapshot, item } from "../fixtures/tasks.ts";
import { computeReview, boardResponse } from "../../src/server/calculation.ts";
import { boardView, invoice } from "../../src/web/views/board.ts";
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
test("görev ve kişi metni HTML olarak işlenmez; etiketsiz görev yalnız kişi dökümündedir", () => {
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
  assert.equal(result.ledger.controls.length, 0);
  const closure = closureView(s, "2026-12", {
    reviewId: "r",
    revision: s.revision,
    payload: result,
  });
  assert.doesNotMatch(closure, /Süre etiketi olmayan görevler|bad\(\)/);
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
