type ReadEnvironment = (name: string) => string | undefined;

/** Dashboard injects named key collections; local stacks still provide legacy keys. */
export function supabaseRuntimeKey(
  read: ReadEnvironment,
  kind: "publishable" | "secret",
): string {
  const collection =
    kind === "publishable"
      ? "SUPABASE_PUBLISHABLE_KEYS"
      : "SUPABASE_SECRET_KEYS";
  const legacy =
    kind === "publishable" ? "SUPABASE_ANON_KEY" : "SUPABASE_SERVICE_ROLE_KEY";
  const raw = read(collection);
  if (raw) {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new Error(`Invalid server key collection: ${collection}`);
    }
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error(`Invalid server key collection: ${collection}`);
    const entries = Object.values(value);
    if (entries.some((entry) => typeof entry !== "string" || !entry.trim()))
      throw new Error(`Invalid server key collection: ${collection}`);
    if (Object.hasOwn(value, "default"))
      return (value as Record<string, string>).default!;
    if (entries.length === 1) return entries[0] as string;
    if (entries.length > 1)
      throw new Error(`Default server key is missing: ${collection}`);
  }
  const fallback = read(legacy);
  if (!fallback) throw new Error(`Missing server configuration: ${legacy}`);
  return fallback;
}
