import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../fixtures/server-state.ts";
import { snapshot, item } from "../fixtures/tasks.ts";
import { computeReview, boardResponse } from "../../src/server/calculation.ts";
import { boardView, invoice } from "../../src/web/views/board.ts";
import { calculatePayment } from "../../src/domain/payment.ts";
import { exampleParameters } from "../fixtures/payment-cases.ts";
import { closingTasks } from "../../src/server/closing.ts";
import {
  closingView,
  filterClosingTasks,
} from "../../src/web/views/closing.ts";
import { controlText } from "../../src/web/views/admin.ts";
import { taskKey } from "../../src/domain/tasks.ts";
import { previewHtml } from "../../src/web/views/preview.ts";
import {
  feeForm,
  adjustmentForm,
  closureView,
} from "../../src/web/views/admin.ts";

test("kapanış sekmesi kayıtlı hazırlık ve önizleme olsa da güncelleme adımıyla açılır; açık akış ilerleyebilir", () => {
  const s = state();
  s.closePreparations = [
    {
      month: "2026-12",
      sourceRunId: s.sourceRunId!,
      startedAt: "2027-02-01T00:00:00Z",
    },
  ];
  const review = {
    reviewId: "example",
    revision: s.revision,
    payload: computeReview(s, "2026-12"),
  };
  const start = closingView(s, "2026-12", review, undefined, controlText);
  assert.match(
    start,
    /aria-current="step"[^>]*><span>1<\/span>Verileri güncelle/,
  );
  assert.match(start, /data-action="prepare-close"/);
  assert.doesNotMatch(
    start,
    /data-closing-tab|data-form="finalize"|Toplam · KDV dahil/,
  );
  const workflow = {
    status: "tasks" as const,
    message: "",
    selected: [],
    taskTab: "pending" as const,
  };
  const tasks = closingView(s, "2026-12", null, workflow, controlText);
  assert.match(tasks, /data-closing-tab/);
  assert.match(
    closingView(
      s,
      "2026-12",
      review,
      { ...workflow, status: "review" },
      controlText,
    ),
    /data-form="finalize"/,
  );
});

test("başlangıca dönüş belirsiz Plane işlemini gizlemez; hazırlık kilitli ve doğrulama erişilebilir kalır", () => {
  const s = state();
  s.sizingOperations = [
    {
      request_key: "pending",
      actor_id: "admin",
      month: "2026-12",
      task_key: taskKey("project-example", "1"),
      size: "S",
      expected_labels: [],
      target_labels: ["label-s"],
      status: "uncertain",
      started_at: new Date().toISOString(),
      finished_at: null,
    },
  ];
  const html = closingView(s, "2026-12", null, undefined, controlText);
  assert.match(html, /Boylandırma işlemi doğrulama bekliyor/);
  assert.match(html, /data-reconcile-sizing="pending"/);
  assert.match(html, /data-action="prepare-close" disabled/);
  assert.doesNotMatch(html, /data-form="finalize"/);
  s.periods[1] = { ...s.periods[1]!, status: "closed" };
  assert.match(
    closingView(s, "2026-12", null, undefined, controlText),
    /Kesinleşmiş dönem/,
  );
});

test("kapanışta 101 ilgisiz kayıt çıkartılır; ana listede yalnız 10 karar ve ayrı sekmede 45 boylandırılmış görev görünür", () => {
  const s = state();
  s.currentMonth = "2026-12";
  s.planeSizingEnabled = true;
  s.closePreparations = [
    {
      month: "2026-12",
      sourceRunId: s.sourceRunId!,
      startedAt: "2026-12-22T00:00:00Z",
    },
  ];
  s.source = {
    ...snapshot(
      ...Array.from({ length: 10 }, (_, i) =>
        item(String(i + 1), { labels: ["legacy-label"] }),
      ),
      ...Array.from({ length: 45 }, (_, i) => item(String(i + 11))),
      ...Array.from({ length: 101 }, (_, i) =>
        item(String(i + 56), {
          labels: [],
          assignees: [],
          target_date: i < 95 ? "2026-11-27" : "2026-12-09",
        }),
      ),
    ),
    labels: { "label-s": "S", "legacy-label": "LG" },
  };
  const tasks = closingTasks(s, "2026-12");
  assert.equal(tasks.length, 55);
  assert.equal(tasks.filter((t) => t.reasons.length).length, 10);
  const workflow = {
    status: "tasks" as const,
    message: "",
    selected: [],
    taskTab: "pending" as const,
  };
  const html = closingView(s, "2026-12", null, workflow, controlText);
  assert.equal((html.match(/data-task-size=/g) ?? []).length, 10);
  assert.match(html, /10 görev için karar gerekiyor/);
  assert.match(html, /Boylandırılan · 45/);
  assert.match(html, /1 Ocak 2027 tarihinde kesinleştirilebilir/);
  assert.doesNotMatch(
    html,
    /TASK-11\b|TASK-56\b|Görev bir kişiye atanmamış|<ul>/,
  );
  assert.match(html, /data-action="review">Hesabı incele/);
  const sized = closingView(
    s,
    "2026-12",
    null,
    { ...workflow, taskTab: "sized" },
    controlText,
  );
  assert.equal((sized.match(/data-task-size=/g) ?? []).length, 45);
  assert.match(sized, /TASK-11\b/);
  const filtered = closingView(
    s,
    "2026-12",
    null,
    { ...workflow, taskQuery: "TASK-10" },
    controlText,
  );
  assert.equal((filtered.match(/data-task-size=/g) ?? []).length, 1);
  assert.match(filtered, /1 görev · 10 kayıt içinde/);
  assert.deepEqual(filterClosingTasks(tasks, "TASK-156"), []);
  const review = computeReview(s, "2026-12");
  const preview = closingView(
    s,
    "2026-12",
    { reviewId: "example", revision: s.revision, payload: review },
    workflow,
    controlText,
  );
  assert.match(
    preview,
    /<button class="btn primary" disabled>Onayla ve ayı kesinleştir/,
  );
});

test("kapanış kapsamı seçilen aya göre değişir; ödenmiş ve kesin dışlanmış işler dönmez, geçerli devir açıkça gösterilir", () => {
  const s = state();
  s.periods.push({ month: "2027-01", status: "open", format: "v2" });
  s.closePreparations = [
    {
      month: "2026-12",
      sourceRunId: s.sourceRunId!,
      startedAt: "2027-02-01T00:00:00Z",
    },
  ];
  s.source = snapshot(
    item("1", { target_date: "2026-11-05" }),
    item("2", { target_date: "2026-12-05" }),
    item("3", { target_date: "2027-01-05" }),
    item("4", { target_date: "2026-11-05" }),
    item("5", { target_date: "2026-11-05" }),
  );
  s.paidTaskKeys = [taskKey("project-example", "4")];
  s.settledExcludedTaskKeys = [taskKey("project-example", "5")];
  s.taskExclusions = ["1", "3", "4", "5"].map((id) => ({
    task_key: taskKey("project-example", id),
    reason: "Örnek karar",
    enabled: true,
    actor_id: "admin",
    updated_at: "2026-12-01T00:00:00Z",
  }));
  assert.deepEqual(
    closingTasks(s, "2026-12").map((t) => t.code),
    ["TASK-1", "TASK-2"],
  );
  assert.deepEqual(
    closingTasks(s, "2027-01").map((t) => t.code),
    ["TASK-3"],
  );
  const html = closingView(
    s,
    "2026-12",
    null,
    { status: "tasks", message: "", selected: [], taskTab: "excluded" },
    controlText,
  );
  assert.match(html, /Kasım 2026 döneminden devreden/);
  assert.doesNotMatch(html, /TASK-3\b|TASK-4\b|TASK-5\b/);
  assert.equal(
    filterClosingTasks(closingTasks(s, "2026-12"), "örnek çalışan").length,
    2,
  );
});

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
