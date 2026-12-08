import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryDatabase } from "./support.ts";
import { bootstrapSql } from "../../src/migration/bootstrap.ts";
import { legacyArchive } from "../fixtures/legacy.ts";
import { snapshot, item } from "../fixtures/tasks.ts";
const staff = [
  {
    memberId: "person-a",
    displayName: "Synthetic ' name $bootstrap$",
    excluded: false,
  },
];
const fees = {
  hourlyRate: "280",
  fixedFee: "72000",
  fixedFeeMode: "net" as const,
  vatPercent: "20",
};
test("Kasım geçişi atomik ve tekrarlanabilirdir; özgün değerler, ücret ve kapalı ay korunur", async () => {
  const db = await memoryDatabase();
  try {
    const archive = legacyArchive(),
      sql = bootstrapSql(archive, snapshot(item("1")), staff, fees);
    await db.exec(sql);
    const saved = (
      await db.query<{ payload: unknown }>(
        "select payload from efor_private.final_snapshots",
      )
    ).rows[0]!.payload;
    assert.deepEqual((saved as { legacy: unknown }).legacy, archive);
    assert.equal(
      (await db.query("select * from efor_private.paid_tasks")).rows.length,
      1,
    );
    assert.equal(
      (await db.query("select * from efor_private.parameter_versions")).rows
        .length,
      2,
    );
    assert.equal(
      (
        await db.query<{ migration_ready: boolean }>(
          "select migration_ready from efor_private.runtime_state",
        )
      ).rows[0]!.migration_ready,
      false,
    );
    const rev = (
      await db.query<{ revision: string }>(
        "select revision from efor_private.runtime_state",
      )
    ).rows[0]!.revision;
    await db.exec(sql);
    assert.equal(
      (
        await db.query<{ revision: string }>(
          "select revision from efor_private.runtime_state",
        )
      ).rows[0]!.revision,
      rev,
    );
    const changed = structuredClone(archive);
    changed.kisiler["person-a"]!.efor = "123";
    await assert.rejects(
      db.exec(bootstrapSql(changed, snapshot(item("1")), staff, fees)),
      /bootstrap_conflict/,
    );
    await db.exec("rollback");
    await assert.rejects(
      db.exec("update efor_private.final_snapshots set payload='{}'"),
      /immutable_record/,
    );
  } finally {
    await db.close();
  }
});
test("dolu ortam değiştirilmez; onaylanmamış ücret uydurulmaz ve yarım geçiş kalmaz", async () => {
  const db = await memoryDatabase();
  try {
    const sql = bootstrapSql(legacyArchive(), snapshot(item("1")), staff);
    await db.exec(
      "insert into efor_private.staff(member_id,display_name,active_from) values('existing','Existing','2026-12')",
    );
    await assert.rejects(db.exec(sql), /bootstrap_requires_empty_application/);
    await db.exec("rollback");
    assert.equal(
      (await db.query("select * from efor_private.periods")).rows.length,
      0,
    );
  } finally {
    await db.close();
  }
  const fresh = await memoryDatabase();
  try {
    await fresh.exec(bootstrapSql(legacyArchive(), snapshot(item("1")), staff));
    assert.equal(
      (
        await fresh.query(
          "select * from efor_private.parameter_versions where scope='default'",
        )
      ).rows.length,
      0,
    );
  } finally {
    await fresh.close();
  }
});
