import { pathToFileURL } from "node:url";

/** The scheduler only triggers server-side ingestion. It never receives task data or the Plane key. */
export async function triggerPlaneSync(
  api: string,
  secret: string,
  fetcher: typeof fetch = fetch,
  requestKey = crypto.randomUUID(),
) {
  const url = new URL(api);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.endsWith("/functions/v1/efor-api")
  )
    throw new Error("invalid_sync_url");
  if (secret.length < 32) throw new Error("invalid_sync_configuration");
  // The same key is reused after a lost response; a new key is never invented on retry.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetcher(`${url.href}/ingest-refresh`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-efor-ingest-key": secret,
        },
        body: JSON.stringify({ requestKey }),
        redirect: "error",
        signal: AbortSignal.timeout(120000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`sync_http_${response.status}`);
      }
      const result: unknown = await response.json();
      if (
        typeof result !== "object" ||
        result === null ||
        !("status" in result) ||
        result.status !== "success"
      )
        throw new Error("sync_invalid_response");
      return;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("sync_"))
        throw error;
      if (attempt === 1) throw new Error("sync_connection_failed");
    }
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await triggerPlaneSync(
      process.env.VITE_EFOR_API_URL ?? "",
      process.env.EFOR_INGEST_SECRET ?? "",
    );
    console.log(
      "Plane aktarımı tamamlandı. Görev verisi veya anahtar loglanmadı.",
    );
  } catch (error) {
    const code =
      error instanceof Error &&
      /^(sync_(http_\d{3}|invalid_response|connection_failed)|invalid_sync_(url|configuration))$/.test(
        error.message,
      )
        ? error.message
        : "sync_failed";
    console.error(
      `Plane aktarımı tamamlanamadı: ${code}. Son başarılı kaynak korunur.`,
    );
    process.exitCode = 1;
  }
}
