import { test } from "node:test";
import assert from "node:assert/strict";
import { legacyImportPlan } from "../../src/migration/legacy.ts";
import { validateLegacy } from "../../src/domain/legacy.ts";
import { legacyView } from "../../src/web/views/legacy.ts";
import { legacyArchive, legacyLine } from "../fixtures/legacy.ts";
import { snapshot, item } from "../fixtures/tasks.ts";

test("Kasım günleri ve özgün ondalıklar değişmez; bir görev global bir kere ödenmiş sayılır", () => {
  const archive = legacyArchive();
  archive.kisiler["person-b"] = {
    ...structuredClone(archive.kisiler["person-a"]!),
    id: "person-b",
  };
  const original = JSON.stringify(archive);
  const result = legacyImportPlan(archive, snapshot(item("one")));
  assert.equal(result.payload.legacy, archive);
  assert.equal(result.paidTaskKeys.length, 1);
  assert.equal(
    result.paidTaskKeys[0],
    JSON.stringify(["project-example", "one"]),
  );
  assert.equal(result.payload.legacy.kisiler["person-a"]!.efor, "0.375000");
  assert.equal(JSON.stringify(archive), original);
});
test("süresiz kayıt sonradan boy kazanabilir; açık görevler ödenmiş sayılmaz", () => {
  const archive = legacyArchive();
  archive.kisiler["person-a"]!.sayilan = [];
  archive.kisiler["person-a"]!.bos = [legacyLine({ efor: null })];
  archive.kisiler["person-a"]!.acik = [legacyLine({ kod: "TASK-2" })];
  const plan = legacyImportPlan(archive, snapshot(item("one")));
  assert.equal(plan.paidTaskKeys.length, 0);
  assert.deepEqual(plan.payload.seenUnrated, [
    {
      taskKey: JSON.stringify(["project-example", "one"]),
      memberId: "person-a",
      month: "2026-11",
    },
  ]);
});
test("arşiv kodunun kalıcı kimliği çözülemezse aktarım durur; sıfır süre de ödenmiştir", () => {
  const archive = legacyArchive();
  archive.kisiler["person-a"]!.sayilan[0]!.efor = "0";
  assert.equal(
    legacyImportPlan(archive, snapshot(item("one"))).paidTaskKeys.length,
    1,
  );
  assert.throws(() => legacyImportPlan(archive, snapshot()), {
    message: "unresolved_legacy_tasks",
  });
  assert.throws(
    () => legacyImportPlan(archive, snapshot(item("one"), item("two"))),
    { message: "ambiguous_legacy_code" },
  );
});
test("bozuk arşiv ve takvim kabul edilmez; HTML metinleri kaçırılır", () => {
  const archive = legacyArchive();
  archive.kisiler["person-a"]!.isim = "<img src=x onerror=alert(1)>";
  const html = legacyView(archive, "person-a");
  assert.match(html, /0,375000/);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /aria-expanded="true"/);
  for (const bad of [
    { ...archive, ay: "2026-12" },
    { ...archive, durum: "acik" },
    { ...archive, gunler: archive.gunler.slice(1) },
    {
      ...archive,
      kisiler: { x: { ...archive.kisiler["person-a"], id: "x", efor: "1e3" } },
    },
  ])
    assert.throws(() => validateLegacy(bad));
});
