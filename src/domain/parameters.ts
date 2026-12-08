import { calculatePayment } from "./payment.ts";
import type { PaymentParameters } from "./types.ts";
import { DomainError, requireText, validateMonth } from "./validation.ts";

type FeeKey = "hourlyRate" | "fixedFee" | "fixedFeeMode" | "vatPercent";
type RuleKey =
  | "targetHours"
  | "lowerTolerancePercent"
  | "upperTolerancePercent";
type FeeValues = Partial<Pick<PaymentParameters, FeeKey>>;
type RuleValues = Pick<PaymentParameters, RuleKey>;
interface Version<T> {
  readonly id: string;
  readonly effectiveMonth: string;
  readonly revision: number;
  readonly values: T;
}
interface AssignmentVersion {
  readonly id: string;
  readonly effectiveMonth: string;
  readonly revision: number;
  readonly titleId: string | null;
}
export interface ParameterConfiguration {
  readonly defaults: readonly Version<FeeValues | PaymentParameters>[];
  readonly rules: readonly Version<RuleValues>[];
  readonly titles: readonly {
    readonly titleId: string;
    readonly versions: readonly Version<FeeValues>[];
  }[];
  readonly assignments: readonly {
    readonly memberId: string;
    readonly versions: readonly AssignmentVersion[];
  }[];
  readonly personal: readonly {
    readonly memberId: string;
    readonly versions: readonly Version<FeeValues>[];
  }[];
}
interface Origin {
  readonly scope: "default" | "title" | "personal" | "rules";
  readonly versionId: string;
}
export interface ResolvedParameters {
  readonly parameters: PaymentParameters;
  readonly origins: Readonly<Record<keyof PaymentParameters, Origin>>;
  readonly assignmentVersionId: string | null;
  readonly titleId: string | null;
}
const FEE_KEYS: readonly FeeKey[] = [
  "hourlyRate",
  "fixedFee",
  "fixedFeeMode",
  "vatPercent",
];
const RULE_KEYS: readonly RuleKey[] = [
  "targetHours",
  "lowerTolerancePercent",
  "upperTolerancePercent",
];

function latest<
  T extends {
    readonly id: string;
    readonly effectiveMonth: string;
    readonly revision: number;
  },
>(versions: readonly T[], month: string): T | undefined {
  const seen = new Set<string>();
  const ids = new Set<string>();
  for (const version of versions) {
    requireText(version.id);
    validateMonth(version.effectiveMonth);
    if (!Number.isSafeInteger(version.revision) || version.revision < 1)
      throw new DomainError("invalid_revision");
    const key = JSON.stringify([version.effectiveMonth, version.revision]);
    if (seen.has(key) || ids.has(version.id))
      throw new DomainError("ambiguous_version");
    seen.add(key);
    ids.add(version.id);
  }
  return [...versions]
    .filter((version) => version.effectiveMonth <= month)
    .sort(
      (a, b) =>
        b.effectiveMonth.localeCompare(a.effectiveMonth) ||
        b.revision - a.revision,
    )[0];
}
function index<T>(rows: readonly T[], key: (row: T) => string): Map<string, T> {
  const result = new Map<string, T>();
  for (const row of rows) {
    const id = requireText(key(row));
    if (result.has(id)) throw new DomainError("duplicate_parameter_scope");
    result.set(id, row);
  }
  return result;
}
function checkFee(values: FeeValues, allowRules = false): void {
  for (const key of Object.keys(values))
    if (
      !FEE_KEYS.includes(key as FeeKey) &&
      !(allowRules && RULE_KEYS.includes(key as RuleKey))
    )
      throw new DomainError("invalid_fee_override");
  if (
    Object.hasOwn(values, "fixedFeeMode") &&
    !Object.hasOwn(values, "fixedFee")
  )
    throw new DomainError("fee_mode_without_amount");
}

/** Her sürüm kendi kapsamının TAM override haritasıdır; boş harita istisnaları kaldırır. */
export function resolveParameters(
  configuration: ParameterConfiguration,
  memberId: string,
  month: string,
): ResolvedParameters {
  requireText(memberId);
  validateMonth(month);
  const titles = index(configuration.titles, (row) => row.titleId);
  const assignments = index(configuration.assignments, (row) => row.memberId);
  const personal = index(configuration.personal, (row) => row.memberId);
  for (const version of configuration.defaults) checkFee(version.values, true);
  for (const version of configuration.rules) {
    if (
      Object.keys(version.values).length !== RULE_KEYS.length ||
      RULE_KEYS.some((key) => !Object.hasOwn(version.values, key))
    )
      throw new DomainError("invalid_rules");
  }
  for (const row of configuration.titles) {
    latest(row.versions, month);
    for (const version of row.versions) checkFee(version.values);
  }
  for (const row of configuration.personal) {
    latest(row.versions, month);
    for (const version of row.versions) checkFee(version.values);
  }
  for (const row of configuration.assignments) {
    latest(row.versions, month);
    for (const version of row.versions)
      if (version.titleId !== null && !titles.has(requireText(version.titleId)))
        throw new DomainError("unknown_title");
  }
  const base = latest(configuration.defaults, month);
  const rules = latest(configuration.rules, month);
  if (!base || !rules) throw new DomainError("missing_effective_parameters");
  const assignment = latest(assignments.get(memberId)?.versions ?? [], month);
  const titleId = assignment?.titleId ?? null;
  const title =
    titleId === null ? undefined : latest(titles.get(titleId)!.versions, month);
  if (titleId !== null && !title) throw new DomainError("title_not_effective");
  const custom = latest(personal.get(memberId)?.versions ?? [], month);
  const values: Record<string, unknown> = { ...rules.values };
  const origins = {} as Record<keyof PaymentParameters, Origin>;
  for (const key of RULE_KEYS)
    origins[key] = { scope: "rules", versionId: rules.id };
  for (const key of FEE_KEYS) {
    // Giriş biçimi tutarın kaynağına aittir; farklı kapsamdan ödünç alınmaz.
    const lookup = key === "fixedFeeMode" ? "fixedFee" : key;
    const chosen =
      custom && Object.hasOwn(custom.values, lookup)
        ? { version: custom, scope: "personal" as const }
        : title && Object.hasOwn(title.values, lookup)
          ? { version: title, scope: "title" as const }
          : { version: base, scope: "default" as const };
    values[key] =
      key === "fixedFeeMode"
        ? (chosen.version.values.fixedFeeMode ?? "net")
        : chosen.version.values[key];
    origins[key] = { scope: chosen.scope, versionId: chosen.version.id };
  }
  const parameters = values as unknown as PaymentParameters;
  // Aynı doğrulayıcı, sıfırları varsayılana çevirmeden seçilmiş parametreleri denetler.
  calculatePayment("0", parameters);
  return {
    parameters,
    origins,
    assignmentVersionId: assignment?.id ?? null,
    titleId,
  };
}
