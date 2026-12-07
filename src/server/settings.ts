import type { StoredState } from "./state.ts";
import { configurationFromState } from "./state.ts";
import { resolveParameters } from "../domain/parameters.ts";
import { DomainError } from "../domain/validation.ts";
import { computeReview } from "./calculation.ts";

export interface SettingPreview {
  revision: string;
  before: StoredState;
  after: StoredState;
  proposed: { id: string | null; revision: string };
}
export function describeSettingPreview(
  preview: SettingPreview,
  command: Record<string, unknown>,
) {
  const month = String(
    command.effectiveMonth ??
      command.targetMonth ??
      command.month ??
      preview.after.currentMonth,
  );
  const configuration = configurationFromState(preview.after);
  if (
    (command.type === "assign_title" || command.type === "assign_titles") &&
    command.titleId !== null
  ) {
    const title = configuration.titles.find(
      (title) => title.titleId === command.titleId,
    );
    if (!title?.versions.some((version) => version.effectiveMonth <= month))
      throw new DomainError("title_not_effective");
  }
  // İlk kurulumda varsayılan ve kural ayrı kaydedilebilir; hazır olduktan sonra tüm etkileneni denetle.
  if (
    configuration.defaults.some((version) => version.effectiveMonth <= month) &&
    configuration.rules.some((version) => version.effectiveMonth <= month)
  ) {
    for (const person of preview.after.staff.filter(
      (person) =>
        !person.excluded &&
        person.active_from <= month &&
        (!person.inactive_from || person.inactive_from > month),
    ))
      resolveParameters(configuration, person.member_id, month);
  }
  let impact: {
    before: ReturnType<typeof computeReview>["people"];
    after: ReturnType<typeof computeReview>["people"];
  } | null = null;
  if (
    preview.before.source &&
    preview.after.source &&
    preview.after.periods.some(
      (period) => period.month === month && period.status === "open",
    )
  ) {
    try {
      impact = {
        before: computeReview(preview.before, month).people,
        after: computeReview(preview.after, month).people,
      };
    } catch {
      /* Kurulum eksikse fiyat alanları yine açıkça gösterilir; fatura etkisi uydurulmaz. */
    }
  }
  return {
    revision: preview.revision,
    command,
    month,
    proposed: preview.proposed,
    configurationAfter: configuration,
    impact,
    impactStatus: impact ? "calculated" : "unavailable",
  };
}
