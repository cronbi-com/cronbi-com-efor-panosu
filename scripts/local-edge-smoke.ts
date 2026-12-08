import { mkdir, writeFile, open } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
await mkdir(new URL("../.local/", import.meta.url), {
  recursive: true,
  mode: 0o700,
});
const envFile = fileURLToPath(
  new URL("../.local/functions.env", import.meta.url),
);
await writeFile(
  envFile,
  `EFOR_EMPLOYEE_ALIAS=cronbi-ekip\nEFOR_EMPLOYEE_EMAIL=employee@example.test\nEFOR_ADMIN_ALIAS=cronbi-yonetici\nEFOR_ADMIN_EMAIL=admin@example.test\nEFOR_LOGIN_SALT=${crypto.randomUUID() + crypto.randomUUID()}\nEFOR_INGEST_SECRET=${crypto.randomUUID() + crypto.randomUUID()}\nEFOR_ALLOWED_ORIGIN=http://127.0.0.1:58300\n`,
  { mode: 0o600 },
);
const log = await open(
  new URL("../.local/functions-serve.log", import.meta.url),
  "w",
  0o600,
);
const child = spawn(
  "supabase",
  ["functions", "serve", "efor-api", "--env-file", envFile, "--workdir", root],
  { cwd: root, stdio: ["ignore", log.fd, log.fd] },
);
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(
        "http://127.0.0.1:58321/functions/v1/efor-api/board",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ month: "2026-12" }),
        },
      );
      if (
        response.status === 401 &&
        (await response.json()).error === "unauthorized"
      ) {
        ready = true;
        break;
      }
    } catch {
      /* Yerel worker henüz ayağa kalkmamış olabilir. */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!ready)
    throw new Error(
      "Yerel Edge worker doğrulanamadı; .local/functions-serve.log dosyasını inceleyin.",
    );
  console.log(
    "Edge worker smoke testi: TypeScript çekirdeği paketlendi; girişsiz istek 401 ile reddedildi.",
  );
} finally {
  child.kill("SIGTERM");
  await log.close();
}
