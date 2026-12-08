import { rolldown } from "rolldown";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

export async function dashboardBundle(): Promise<string> {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const bundle = await rolldown({
    cwd: root,
    input: "supabase/functions/efor-api/index.ts",
    platform: "neutral",
    onwarn(warning) {
      throw new Error(`Dashboard bundle warning: ${warning.code}`);
    },
  });
  try {
    const generated = await bundle.generate({
      format: "esm",
      sourcemap: false,
      minify: false,
      codeSplitting: false,
    });
    const only = generated.output[0];
    if (
      generated.output.length !== 1 ||
      only?.type !== "chunk" ||
      only.imports.length ||
      only.dynamicImports.length ||
      only.exports.length
    )
      throw new Error(
        "Dashboard requires one standalone entry without imports.",
      );
    return (
      "// Generated from repository sources. Regenerate with npm run bundle:dashboard.\n" +
      only.code
    );
  } finally {
    await bundle.close();
  }
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const output = new URL("../.local/dashboard/", import.meta.url);
  const code = await dashboardBundle();
  await mkdir(output, { recursive: true, mode: 0o700 });
  await writeFile(new URL("efor-api.js", output), code, { mode: 0o600 });
  const sha256 = createHash("sha256").update(code).digest("hex");
  await writeFile(
    new URL("manifest.json", output),
    JSON.stringify(
      { file: "efor-api.js", bytes: Buffer.byteLength(code), sha256 },
      null,
      2,
    ) + "\n",
    { mode: 0o600 },
  );
  console.log("Dashboard paketi hazır: .local/dashboard/efor-api.js");
  console.log(`Tek dosya; dış import yok. SHA-256: ${sha256}`);
}
