import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Client } from "pg";
import { snapshot, item } from "../tests/fixtures/tasks.ts";

const root = new URL("../", import.meta.url);
const local = new URL(".local/", root);
await mkdir(local, { recursive: true, mode: 0o700 });
type Settings = {
  API_URL: string;
  DB_URL: string;
  ANON_KEY: string;
  SERVICE_ROLE_KEY: string;
};
type Identity = { email: string; password: string; id: string | null };
type Fixture = {
  version: 1;
  project: "local-ui-fixture";
  employee: Identity;
  admin: Identity;
  salt: string;
  ingestSecret: string;
  ready: boolean;
};
const settings: Settings = JSON.parse(
  await readFile(new URL("supabase-status.json", local), "utf8"),
);
const apiUrl = new URL(settings.API_URL),
  dbUrl = new URL(settings.DB_URL);
if (
  apiUrl.hostname !== "127.0.0.1" ||
  apiUrl.port !== "58321" ||
  dbUrl.hostname !== "127.0.0.1" ||
  dbUrl.port !== "58322"
)
  throw new Error("Yalnız bu projenin yerel portlarında çalışılabilir.");
const db = new Client({ connectionString: settings.DB_URL });
await db.connect();
const fixtureUrl = new URL("web-fixture.json", local);
const save = async (data: Fixture) =>
  writeFile(fixtureUrl, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
const headers = {
  apikey: settings.SERVICE_ROLE_KEY,
  Authorization: `Bearer ${settings.SERVICE_ROLE_KEY}`,
  "content-type": "application/json",
};
try {
  const counts = (
    await db.query(
      "select (select count(*) from efor_private.staff)::int as staff, (select count(*) from efor_private.periods)::int as periods, (select count(*) from efor_private.parameter_versions)::int as parameters",
    )
  ).rows[0];
  let fixture: Fixture | null = null;
  try {
    fixture = JSON.parse(await readFile(fixtureUrl, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if ((counts.staff || counts.periods || counts.parameters) && !fixture?.ready)
    throw new Error(
      "Yerel veritabanında mevcut veri var. Korunması için kurulum durduruldu; otomatik reset yapılmadı.",
    );
  if (
    fixture &&
    (fixture.version !== 1 || fixture.project !== "local-ui-fixture")
  )
    throw new Error("Yerel test kaydı beklenen projeye ait değil.");
  if (!fixture) {
    const identity = (): Identity => ({
      email: `local-ui-${crypto.randomUUID()}@example.test`,
      password: crypto.randomUUID() + "Aa1!",
      id: null,
    });
    fixture = {
      version: 1,
      project: "local-ui-fixture",
      employee: identity(),
      admin: identity(),
      salt: crypto.randomUUID() + crypto.randomUUID(),
      ingestSecret: crypto.randomUUID() + crypto.randomUUID(),
      ready: false,
    };
    await save(fixture);
  }
  if (!fixture.ready) {
    for (const user of [fixture.employee, fixture.admin]) {
      if (user.id) continue;
      const response = await fetch(`${settings.API_URL}/auth/v1/admin/users`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          email: user.email,
          password: user.password,
          email_confirm: true,
        }),
      });
      if (!response.ok)
        throw new Error(
          `Yerel örnek hesap oluşturulamadı (HTTP ${response.status}).`,
        );
      user.id = String((await response.json()).id);
      await save(fixture);
    }
    const version = await db.query(
      "select pg_get_functiondef('public.efor_admin_command(uuid,text,jsonb)'::regprocedure) as body",
    );
    if (!String(version.rows[0].body).includes("save_title_with_fees"))
      throw new Error("Ekran migration'ı henüz uygulanmamış.");
    await db.query("begin");
    await db.query(
      "insert into efor_private.app_accounts(user_id,app_role) values($1,'employee'),($2,'admin')",
      [fixture.employee.id, fixture.admin.id],
    );
    await db.query(
      "insert into efor_private.periods(month) values('2026-12'),('2027-01')",
    );
    for (const [id, name] of [
      ["person-a", "Örnek Çalışan A"],
      ["person-b", "Örnek Çalışan B"],
      ["person-c", "Örnek Çalışan C"],
      ["person-d", "Örnek Çalışan D"],
      ["person-e", "Örnek Çalışan E"],
    ])
      await db.query(
        "insert into efor_private.staff(member_id,display_name,active_from) values($1,$2,'2026-12')",
        [id, name],
      );
    await db.query(
      'insert into efor_private.parameter_versions(scope,effective_month,revision,"values") values($1,$2,1,$3)',
      [
        "default",
        "2026-12",
        JSON.stringify({
          hourlyRate: "280",
          fixedFee: "72000",
          fixedFeeMode: "net",
          vatPercent: "20",
        }),
      ],
    );
    await db.query(
      'insert into efor_private.parameter_versions(scope,effective_month,revision,"values") values($1,$2,1,$3)',
      [
        "rules",
        "2026-12",
        JSON.stringify({
          targetHours: "200",
          lowerTolerancePercent: "10",
          upperTolerancePercent: "10",
        }),
      ],
    );
    // The controlled calendar is local fixture data, never a production migration or HTTP switch.
    await db.query(
      "create or replace function efor_private.current_month() returns text language sql stable set search_path='' as $$select '2027-01'::text$$",
    );
    const items: unknown[] = [];
    let sequence = 0;
    function task(
      member: string,
      size: string | null,
      month: string,
      extra: Record<string, unknown> = {},
    ) {
      const id = String(++sequence);
      const day = String((sequence % 20) + 1).padStart(2, "0");
      const row = item(id, {
        name: `Yerel örnek görev ${sequence}`,
        assignees: [member],
        labels: size ? [{ name: size }] : [],
        start_date: `${month}-${day}`,
        target_date: `${month}-${day}`,
        completed_at: `${month}-${day}T12:00:00Z`,
        ...extra,
      });
      items.push(row);
      return id;
    }
    for (const [member, count] of [
      ["person-a", 26],
      ["person-b", 22],
      ["person-c", 19],
      ["person-d", 24],
    ] as const)
      for (let i = 0; i < count; i++) task(member, "L", "2026-12");
    const parent = task("person-a", "L", "2026-12", {
      name: "Alt görevli üst görev · ayrıca sayılmaz",
    });
    task("person-a", "L", "2026-12", { parent });
    task("person-d", "M", "2026-12");
    task("person-a", null, "2026-12", {
      name: "Süre etiketi olmayan örnek · bildirim",
    });
    task("person-a", "S", "2027-01");
    task("person-b", "L", "2027-01");
    task("person-a", "XS", "2027-01");
    task("person-b", "S", "2027-01", {
      labels: [{ name: "S" }, { name: "M" }],
    });
    task("person-a", "S", "2027-01", { assignees: [] });
    task("person-a", null, "2027-01", { assignees: [] });
    task("person-a", "M", "2027-01", { state: "progress", completed_at: null });
    const source = {
      ...snapshot(...items),
      projectId: fixture.project,
      members: ["person-a", "person-b", "person-c", "person-d", "person-e"],
    };
    const run = (
      await db.query("select public.efor_begin_import($1) as result", [
        crypto.randomUUID(),
      ])
    ).rows[0].result;
    await db.query("select public.efor_finish_import($1,$2,null)", [
      run.id,
      JSON.stringify(source),
    ]);
    await db.query(
      "update efor_private.runtime_state set migration_ready=true where singleton",
    );
    await db.query("commit");
    fixture.ready = true;
    await save(fixture);
  } else {
    const existing = await db.query(
      "select user_id from efor_private.app_accounts where user_id=any($1::uuid[]) and enabled",
      [[fixture.employee.id, fixture.admin.id]],
    );
    if (existing.rowCount !== 2)
      throw new Error(
        "Örnek hesap kaydı değişmiş. Otomatik veri değiştirmeden duruldu.",
      );
  }
  const environment = `EFOR_EMPLOYEE_ALIAS=cronbi-ekip\nEFOR_EMPLOYEE_EMAIL=${fixture.employee.email}\nEFOR_ADMIN_ALIAS=cronbi-yonetici\nEFOR_ADMIN_EMAIL=${fixture.admin.email}\nEFOR_LOGIN_SALT=${fixture.salt}\nEFOR_INGEST_SECRET=${fixture.ingestSecret}\nEFOR_ALLOWED_ORIGIN=http://127.0.0.1:58300\n`;
  await writeFile(new URL("functions.env", local), environment, {
    mode: 0o600,
  });
  await writeFile(
    new URL(".env.local", root),
    `VITE_SUPABASE_URL=${settings.API_URL}\nVITE_SUPABASE_PUBLISHABLE_KEY=${settings.ANON_KEY}\nVITE_EFOR_API_URL=${settings.API_URL}/functions/v1/efor-api\n`,
    { mode: 0o600 },
  );
  await writeFile(
    new URL("web-login.txt", local),
    `Yalnız yerel örnek hesaplar\n\nÇalışan: cronbi-ekip\nŞifre: ${fixture.employee.password}\n\nYönetici: cronbi-yonetici\nŞifre: ${fixture.admin.password}\n\nBu dosya git dışındadır ve proje sonu temizliğine dahildir.\n`,
    { mode: 0o600 },
  );
  console.log(
    "Yerel ekran verileri hazır: Aralık 2026 kontrol, Ocak 2027 devam eden ay. Gerçek şirket verisi yok.",
  );
  console.log(
    "Yerel giriş bilgileri yalnız .local/web-login.txt içinde tutuldu; çıktıya yazılmadı.",
  );
} catch (error) {
  await db.query("rollback").catch(() => {});
  throw error;
} finally {
  await db.end();
}
