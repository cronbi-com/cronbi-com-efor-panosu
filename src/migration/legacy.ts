import { validateLegacy, type LegacyArchive } from "../domain/legacy.ts";
import { normalizeSnapshot } from "../domain/tasks.ts";
import { DomainError } from "../domain/validation.ts";

export function legacyImportPlan(archive: unknown, source: unknown) {
  const original = validateLegacy(archive);
  const { tasks } = normalizeSnapshot(source);
  const byCode = new Map(tasks.map((task) => [task.code, task]));
  if (byCode.size !== tasks.length)
    throw new DomainError("ambiguous_legacy_code");
  const paid = new Set<string>(),
    missing = new Set<string>();
  const seen = new Map<
    string,
    { taskKey: string; memberId: string; month: string }
  >();
  for (const [memberId, person] of Object.entries(original.kisiler)) {
    for (const line of [...person.sayilan, ...person.gec, ...person.bos]) {
      const task = byCode.get(line.kod);
      if (!task) {
        missing.add(line.kod);
        continue;
      }
      if (line.efor !== null && !person.bos.includes(line)) paid.add(task.key);
      if (line.efor === null)
        seen.set(JSON.stringify([task.key, memberId]), {
          taskKey: task.key,
          memberId,
          month: original.ay,
        });
    }
  }
  if (missing.size) {
    const error = new DomainError("unresolved_legacy_tasks");
    Object.defineProperty(error, "missingCodes", {
      value: [...missing].sort(),
      enumerable: false,
    });
    throw error;
  }
  return {
    month: original.ay,
    payload: {
      format: "v1",
      legacy: original,
      seenUnrated: [...seen.values()],
    },
    paidTaskKeys: [...paid].sort(),
    peopleCount: Object.keys(original.kisiler).length,
  };
}
export type LegacyImportPlan = ReturnType<typeof legacyImportPlan>;
export type { LegacyArchive };
