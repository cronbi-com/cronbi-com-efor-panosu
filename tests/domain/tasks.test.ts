import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifySize,
  buildMonthlyLedger,
  taskKey,
} from "../../src/domain/tasks.ts";
import { item, snapshot, source, context } from "../fixtures/tasks.ts";

const ledger = (...items: readonly unknown[]) =>
  buildMonthlyLedger(snapshot(...items), "2026-12", context);
const first = (...items: readonly unknown[]) => ledger(...items).people[0]!;
for (const [labels, kind, units] of [
  [["S"], "sized", "300"],
  [["m "], "sized", "600"],
  [["L"], "sized", "900"],
  [["S", "s", " S "], "sized", "300"],
  [["XS", "M", "T5"], "sized", "600"],
  [["S", "M"], "conflict", null],
  [["XL"], "legacy", null],
  [["XXL"], "legacy", null],
  [["toplantı", "person-a"], "missing", null],
  [[], "missing", null],
] as const) {
  test(`boy matrisi: ${labels.join("/")}`, () => {
    const r = classifySize(labels);
    assert.equal(r.kind, kind);
    assert.equal(r.hourUnits, units);
  });
}
for (const old of [
  "XS",
  "SM",
  "MD",
  "LG",
  "XL",
  "XXL",
  "T1",
  "T2",
  "T3",
  "T4",
  "T5",
]) {
  test(`eski etiket yeni boy ister: ${old}`, () => {
    const r = ledger(item("1", { labels: [{ name: old }] }));
    assert.equal(r.people[0]!.hoursUnits, "0");
    assert.deepEqual(r.controls[0]!.reasons, ["legacy_size"]);
    assert.equal(r.controls[0]!.blocking, true);
  });
}
test("S/M/L toplanır ve her atanana tam sayılır; dışlanan hesap yok", () => {
  const r = ledger(
    item("1", { assignees: ["person-a", "person-b", "excluded", "person-a"] }),
    item("2", { labels: ["label-s"] }),
    item("3", { labels: [{ name: "L" }] }),
  );
  assert.deepEqual(
    r.people.map((x) => [x.memberId, x.hoursUnits]),
    [
      ["person-a", "1500"],
      ["person-b", "300"],
    ],
  );
});
test("etiketsiz atanan yalnız çalışan bildirimidir; atamasız görünmez", () => {
  const r = ledger(
    item("1", { labels: [] }),
    item("2", { labels: [], assignees: [] }),
  );
  assert.equal(r.people[0]!.missingSize.length, 1);
  assert.equal(r.people[0]!.hoursUnits, "0");
  assert.deepEqual(r.controls, []);
});
test("süre etiketli atamasız ve boy çakışması tek kontrol satırında", () => {
  const r = ledger(
    item("1", { labels: [{ name: "S" }, { name: "L" }], assignees: [] }),
  );
  assert.equal(r.controls.length, 1);
  assert.deepEqual(r.controls[0]!.reasons, ["size_conflict", "unassigned"]);
  assert.equal(r.controls[0]!.blocking, true);
  assert.equal(r.people.length, 0);
});
for (const month of ["2026-12", "2027-01"] as const)
  test(`${month}: atamasız ve boysuz kayıt kapanış borcu oluşturmaz; bilgi eklenince yeniden değerlendirilir`, () => {
    const task = item("201", {
      assignees: [],
      labels: [],
      target_date: `${month}-05`,
    });
    const inspect = (changes = {}) =>
      buildMonthlyLedger(snapshot({ ...task, ...changes }), month, {
        ...context,
        requireCompletedSizes: true,
      });
    assert.deepEqual(inspect().controls, []);
    assert.deepEqual(inspect().pendingTaskKeys, []);
    assert.equal(inspect().people.length, 0);
    assert.deepEqual(
      inspect({ assignees: ["person-a"] }).controls[0]!.reasons,
      ["missing_size"],
    );
    assert.deepEqual(
      inspect({ labels: [{ name: "S" }] }).controls[0]!.reasons,
      ["unassigned"],
    );
    assert.deepEqual(
      inspect({ labels: [{ name: "T1" }] }).controls[0]!.reasons,
      ["legacy_size", "unassigned"],
    );
    assert.equal(
      inspect({ assignees: ["person-a"], labels: [{ name: "S" }] }).people[0]!
        .hoursUnits,
      "300",
    );
  });
test("tüm atananlar dışlanmışsa yönetici uyarısı oluşmaz", () => {
  const r = ledger(
    item("1", { assignees: ["excluded"], labels: [{ name: "XL" }] }),
  );
  assert.deepEqual(r.people, []);
  assert.deepEqual(r.controls, []);
});
test("bilinmeyen kişi kaybolmaz, süreli görev kontrol ister", () => {
  const r = ledger(item("1", { assignees: ["unknown"] }));
  assert.equal(r.people[0]!.memberId, "unknown");
  assert.equal(r.people[0]!.hoursUnits, "300");
  assert.deepEqual(r.controls[0]!.reasons, ["unknown_member"]);
});
test("iptal ve Icebox görünmez; açık ve sprint görevleri sayılmaz", () => {
  const r = ledger(
    item("1", { state: "cancelled" }),
    item("2", { state: "ice" }),
    item("3", { state: "progress" }),
    item("4", { state: "sprint" }),
  );
  assert.equal(r.people[0]!.hoursUnits, "0");
  assert.equal(r.people[0]!.open.length, 2);
});
test("gecikmiş açık görev görünür; etiketsiz açık görev bildirime gider", () => {
  const r = ledger(
    item("1", { state: "progress", target_date: "2026-11-15" }),
    item("2", { state: "todo", labels: [] }),
  );
  assert.equal(r.people[0]!.open.length, 1);
  assert.equal(r.people[0]!.missingSize.length, 1);
});
test("aktif çocuk varsa üst aynı kişide olsa da ayrıca sayılmaz", () => {
  const r = first(
    item("1", { labels: [{ name: "L" }] }),
    item("2", { parent: "1" }),
  );
  assert.equal(r.hoursUnits, "300");
  assert.equal(r.parents.length, 1);
});
test("çocuk henüz bitmemişken de üst sayılmaz", () => {
  const r = first(
    item("1", { labels: [{ name: "L" }] }),
    item("2", { parent: "1", state: "progress" }),
  );
  assert.equal(r.hoursUnits, "0");
  assert.equal(r.open.length, 1);
});
test("yalnız cancelled/backlog çocuk üst süreyi düşürmez", () => {
  for (const state of ["cancelled", "ice", "sprint"]) {
    assert.equal(
      first(
        item("1", { labels: [{ name: "L" }] }),
        item("2", { parent: "1", state }),
      ).hoursUnits,
      "900",
    );
  }
});
test("farklı kişideki üst süre dışıdır; boylandırma istemez", () => {
  const r = ledger(
    item("1", { labels: [{ name: "XL" }] }),
    item("2", { parent: "1", assignees: ["person-b"] }),
  );
  assert.deepEqual(r.controls[0]!.reasons, ["parent_other_assignee"]);
  assert.equal(r.controls[0]!.blocking, false);
  assert.equal(
    r.people.find((x) => x.memberId === "person-a")!.needsSizing.length,
    0,
  );
  assert.equal(
    r.people.find((x) => x.memberId === "person-b")!.hoursUnits,
    "300",
  );
});
test("etiketsiz üst görev için gereksiz eksik boy bildirimi yok", () => {
  const r = first(item("1", { labels: [] }), item("2", { parent: "1" }));
  assert.equal(r.missingSize.length, 0);
  assert.equal(r.hoursUnits, "300");
});
test("çok seviyeli hiyerarşide yalnız yaprak sayılır", () => {
  assert.equal(
    first(item("1"), item("2", { parent: "1" }), item("3", { parent: "2" }))
      .hoursUnits,
    "300",
  );
});
test("alt görev üst görevlerin kod ve adlarını taşır; saatler ayrıca artmaz", () => {
  const result = first(
    item("1", { name: "Ana iş", labels: [{ name: "L" }] }),
    item("2", { name: "Takip", parent: "1" }),
    item("3", { name: "Alt çalışma", parent: "2" }),
  );
  assert.equal(result.hoursUnits, "300");
  assert.deepEqual(result.counted[0]!.ancestors, [
    { code: "TASK-1", name: "Ana iş" },
    { code: "TASK-2", name: "Takip" },
  ]);
  assert.deepEqual(result.parents[0]!.ancestors, []);
});
test("eksik veya döngülü hiyerarşi reddedilir", () => {
  assert.throws(() => ledger(item("1", { parent: "missing" })));
  assert.throws(() =>
    ledger(item("1", { parent: "2" }), item("2", { parent: "1" })),
  );
});
test("aynı kimliğin tekrarı çift sayılmaz; çelişen kayıt reddedilir", () => {
  assert.equal(first(item("1"), item("1")).hoursUnits, "300");
  assert.throws(() =>
    ledger(item("1"), item("1", { labels: [{ name: "L" }] })),
  );
});
test("görünen kod/ad kimlik değildir; kalıcı kimlik ve proje kullanılır", () => {
  assert.notEqual(taskKey("a", "1"), taskKey("b", "1"));
  assert.equal(
    first(
      item("1", { sequence_id: 5 }),
      item("2", { sequence_id: 5, name: "Aynı kod" }),
    ).hoursUnits,
    "600",
  );
});
test("arşivde ödenmiş iş değişse veya yeni kişi eklense yeniden sayılmaz", () => {
  const c = { ...context, paidTaskKeys: [taskKey(source.projectId, "1")] };
  const r = buildMonthlyLedger(
    snapshot(
      item("1", {
        assignees: ["person-a", "person-b"],
        labels: [{ name: "L" }],
      }),
    ),
    "2026-12",
    c,
  );
  assert.deepEqual(r.people, []);
  assert.deepEqual(r.controls, []);
});
test("geç iş iki açık ayda yalnız Aralıkta sayılır", () => {
  const s = snapshot(item("1", { target_date: "2026-11-05" }));
  const dec = buildMonthlyLedger(s, "2026-12", context);
  const jan = buildMonthlyLedger(s, "2027-01", context);
  assert.equal(dec.people[0]!.hoursUnits, "300");
  assert.equal(dec.people[0]!.counted[0]!.late, true);
  assert.equal(jan.people.length, 0);
});
test("kesinleşmemiş kaynak ayın işi sonraki aya taşınmaz", () => {
  assert.equal(
    buildMonthlyLedger(snapshot(item("1")), "2027-01", context).people.length,
    0,
  );
});
test("geçmişte süresiz görülmüş iş boy kazanırsa sayılır, etiketsizken tekrar bildirilmez", () => {
  const key = taskKey(source.projectId, "1");
  const c = {
    ...context,
    seenUnrated: [{ taskKey: key, memberId: "person-a", month: "2026-11" }],
  };
  const empty = buildMonthlyLedger(
    snapshot(item("1", { labels: [], target_date: "2026-11-05" })),
    "2026-12",
    c,
  );
  assert.equal(empty.people.length, 0);
  const sized = buildMonthlyLedger(
    snapshot(item("1", { target_date: "2026-11-05" })),
    "2026-12",
    c,
  );
  assert.equal(sized.people[0]!.hoursUnits, "300");
});
test("target_date önceliği ve completed_at İstanbul dönüşümü", () => {
  const r = first(
    item("1", { target_date: null, completed_at: "2026-11-30T21:00:00Z" }),
    item("2", {
      target_date: "2026-12-05",
      completed_at: "2027-01-05T00:00:00Z",
      state: "released",
    }),
  );
  assert.equal(r.hoursUnits, "600");
});
test("tamamen tarihsiz tamamlanmış iş yalnız ilk açık ayda kontrol ister", () => {
  const input = snapshot(
    item("1", { start_date: null, target_date: null, completed_at: null }),
  );
  const first = buildMonthlyLedger(input, "2026-12", {
    ...context,
    staffMemberIds: ["person-a"],
  });
  assert.equal(first.controls.length, 1);
  assert.deepEqual(first.controls[0]!.reasons, ["missing_completion_date"]);
  assert.equal(first.controls[0]!.blocking, true);
  assert.equal(first.people[0]!.hoursUnits, "0");
  assert.equal(
    buildMonthlyLedger(input, "2027-01", context).controls.length,
    0,
  );
});
test("tarihsiz tamamlanmış süreli iş kontrol ister; etiketsiz iş yöneticiye eklenmez", () => {
  const r = ledger(
    item("1", { target_date: null, completed_at: null }),
    item("2", { labels: [], target_date: null, completed_at: null }),
  );
  assert.equal(r.controls.length, 1);
  assert.deepEqual(r.controls[0]!.reasons, ["missing_completion_date"]);
  assert.equal(r.controls[0]!.blocking, true);
  assert.equal(r.people[0]!.missingSize.length, 1);
});
test("kapalı ay yeniden hesaplanmaz; uygun dönem bulunmayan kayıt bekler", () => {
  assert.throws(() =>
    buildMonthlyLedger(snapshot(item("1")), "2026-11", context),
  );
  const r = ledger(item("1", { target_date: "2027-02-01" }));
  assert.equal(r.pendingTaskKeys.length, 1);
  assert.equal(r.people.length, 0);
});
for (const change of [
  { state: "unknown" },
  { labels: ["unknown-label"] },
  { target_date: "2026-02-30" },
  { assignees: "person-a" },
  { labels: [{}] },
  { completed_at: "2026-12-01T10:00:00" },
]) {
  test(`bozuk veri yanlış toplama dönüşmez ${JSON.stringify(change)}`, () =>
    assert.throws(() => ledger(item("1", change))));
}
test("girdi değiştirilmez ve sonuç JSON uyumludur", () => {
  const s = snapshot(item("1"));
  const original = JSON.stringify(s);
  assert.doesNotThrow(() =>
    JSON.stringify(buildMonthlyLedger(s, "2026-12", context)),
  );
  assert.equal(JSON.stringify(s), original);
});

test("çalışan listesi sağlandığında hiç görevi olmayanlar 0 saat görünür", () => {
  const r = buildMonthlyLedger(snapshot(), "2026-12", {
    ...context,
    staffMemberIds: ["person-a", "person-b", "excluded"],
  });
  assert.deepEqual(
    r.people.map((row) => [row.memberId, row.hoursUnits]),
    [
      ["person-a", "0"],
      ["person-b", "0"],
    ],
  );
});
test("sayılmayan üst görevin atama uyarısı ödeme kapanışını engellemez", () => {
  const r = ledger(item("1", { assignees: [] }), item("2", { parent: "1" }));
  assert.equal(r.people[0]!.hoursUnits, "300");
  assert.equal(r.controls[0]!.blocking, false);
});
