import { pathToFileURL } from "node:url";
export function checkPublicConfiguration(
  env: Record<string, string | undefined>,
) {
  const base = new URL(env.VITE_SUPABASE_URL ?? "");
  const api = new URL(env.VITE_EFOR_API_URL ?? "");
  for (const url of [base, api])
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error("invalid_public_urls");
  if (
    base.pathname !== "/" ||
    api.origin !== base.origin ||
    api.pathname !== "/functions/v1/efor-api"
  )
    throw new Error("invalid_public_urls");
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "";
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))
    throw new Error("invalid_public_key");
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    checkPublicConfiguration(process.env);
    console.log("Üç genel bağlantı ayarı doğrulandı.");
  } catch {
    console.error("Yayın ayarları eksik veya hatalı; değerler loglanmadı.");
    process.exitCode = 1;
  }
}
