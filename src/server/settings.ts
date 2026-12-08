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
  const openMonths = preview.after.periods
    .filter((period) => period.status === "open")
    .map((period) => period.month)
    .sort();
  const oldAdjustment = preview.before.adjustments.find(
    (row) => row.id === command.id,
  );
  const month =
    command.type === "save_staff" && openMonths.length
      ? openMonths[0]!
      : String(
          command.effectiveMonth ??
            command.targetMonth ??
            command.month ??
            (command.type === "delete_adjustment"
              ? oldAdjustment?.target_month
              : undefined) ??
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
  const impacts: {
    month: string;
    before: ReturnType<typeof computeReview>["people"];
    after: ReturnType<typeof computeReview>["people"];
  }[] = [];
  if (preview.before.source && preview.after.source) {
    const affectedMonths =
      command.type === "save_staff"
        ? openMonths
        : command.type === "save_adjustment" ||
            command.type === "delete_adjustment"
          ? openMonths.filter(
              (value) =>
                value === month || value === oldAdjustment?.target_month,
            )
          : openMonths.filter((value) => value === month);
    for (const affectedMonth of affectedMonths) {
      try {
        impacts.push({
          month: affectedMonth,
          before: computeReview(preview.before, affectedMonth).people,
          after: computeReview(preview.after, affectedMonth).people,
        });
      } catch {
        /* Kurulum eksikse fiyat alanları yine açıkça gösterilir; fatura etkisi uydurulmaz. */
      }
    }
  }
  const impact = impacts.find((entry) => entry.month === month) ?? null;
  return {
    revision: preview.revision,
    command,
    month,
    proposed: preview.proposed,
    configurationAfter: configuration,
    impact,
    impacts,
    impactStatus: impact ? "calculated" : "unavailable",
  };
}
