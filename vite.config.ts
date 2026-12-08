import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const key =
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    "";
  let role = "";
  if (key.split(".").length === 3) {
    try {
      role = String(
        JSON.parse(
          Buffer.from(key.split(".")[1]!, "base64url").toString("utf8"),
        ).role ?? "",
      );
    } catch {
      throw new Error("Publishable key format is invalid; value omitted.");
    }
  }
  if (key.startsWith("sb_secret_") || (role && role !== "anon"))
    throw new Error(
      "A server key cannot be included in the browser build; value omitted.",
    );
  for (const name of ["VITE_SUPABASE_URL", "VITE_EFOR_API_URL"]) {
    const value = process.env[name] ?? env[name];
    if (!value) continue;
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash)
      throw new Error(
        "Public connection URLs cannot contain credentials or query parameters; value omitted.",
      );
  }
  return {
    base: "./",
    build: { target: "es2022", sourcemap: false },
    server: { host: "127.0.0.1", port: 58300, strictPort: true },
  };
});
