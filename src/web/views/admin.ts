import type { StoredState } from "../../server/state.ts";
import { configurationFromState } from "../../server/state.ts";
import { resolveParameters } from "../../domain/parameters.ts";
import { parseDecimal } from "../../domain/money.ts";
import {
  esc,
  monthName,
  money,
  units,
  moneyInput,
  dateTime,
  nextMonth,
} from "../format.ts";
import { invoice } from "./board.ts";
import type { ComputedReview } from "../../server/calculation.ts";

export const tabs = {
  fees: "Ücret ayarları",
  staff: "Çalışanlar",
  rules: "Hesap kuralları",
  close: "Kontrol ve kesinleştirme",
  audit: "Değişiklik geçmişi",
} as const;
export type AdminTab = keyof typeof tabs;
export type Scope =
  | "default"
  | "new"
  | `title:${string}`
  | `personal:${string}`;
const feeKeys = ["hourlyRate", "fixedFee", "vatPercent"] as const;
function latest(s: StoredState, scope: string, ref: string, month: string) {
  return (
    s.parameters
      .filter(
        (p) =>
          p.scope === scope &&
          p.scope_ref === ref &&
          p.effective_month <= month,
      )
      .sort(
        (a, b) =>
          b.effective_month.localeCompare(a.effective_month) ||
          b.revision - a.revision,
      )[0]?.values ?? {}
  );
}
export function field(
  name: string,
  label: string,
  value: string,
  options: {
    type?: string;
    hint?: string;
    prefix?: string;
    required?: boolean;
    disabled?: boolean;
  } = {},
): string {
  const id = `${options.prefix ?? "f"}-${name}`;
  return `<label class="field" for="${esc(id)}"><span id="${esc(id)}-label">${esc(label)}</span><input aria-labelledby="${esc(id)}-label" id="${esc(id)}" name="${esc(name)}" type="${esc(options.type ?? "text")}" value="${esc(value)}" ${options.required === false ? "" : "required"} ${options.disabled ? "disabled" : ""} ${options.type === "month" ? `min="${["sourceMonth", "activeFrom", "inactiveFrom"].includes(name) ? "1900-01" : "2026-12"}"` : options.hint ? "" : 'maxlength="200"'} ${options.hint ? `aria-describedby="${esc(id)}-hint" inputmode="decimal" data-money` : ""}><small id="${esc(id)}-hint" class="money-format">${esc(options.hint ?? "")}</small></label>`;
}
export function periodField(
  month: string,
  name = "effectiveMonth",
  prefix = "period",
): string {
  return field(name, "Geçerlilik başlangıcı", month, { type: "month", prefix });
}
export function feeForm(
  s: StoredState,
  scope: Scope,
  month: string,
  modal = false,
): string {
  const separator = scope.indexOf(":");
  const kind = separator < 0 ? scope : scope.slice(0, separator);
  const reference = separator < 0 ? "" : scope.slice(separator + 1);
  const isTitle = kind === "title" || scope === "new",
    personal = kind === "personal";
  const base = latest(s, "default", "", month),
    custom =
      personal || kind === "title"
        ? latest(s, kind!, reference, month)
        : scope === "default"
          ? base
          : {};
  let values = { ...base, ...custom };
  let origins: Record<string, string> = {};
  if (personal) {
    try {
      const resolved = resolveParameters(
        configurationFromState(s),
        reference,
        month,
      );
      values = resolved.parameters;
      origins = Object.fromEntries(
        Object.entries(resolved.origins).map(([key, origin]) => [
          key,
          origin.scope === "personal"
            ? "Kişisel istisna"
            : origin.scope === "title"
              ? "Title bedeli"
              : "Ortak varsayılan",
        ]),
      );
    } catch {
      /* İlk kurulumda boş alanlar yönetici tarafından doldurulur. */
    }
  }
  const closed = s.periods.some(
    (p) => p.status === "closed" && p.month >= month,
  );
  const title = s.titles.find((t) => t.id === reference);
  const person = s.staff.find((p) => p.member_id === reference);
  const label =
    scope === "default"
      ? "Ortak varsayılan"
      : scope === "new"
        ? "Yeni title"
        : personal
          ? (person?.display_name ?? "Kişi")
          : (title?.name ?? "Title");
  const prefix = modal ? "new" : "fee";
  const mode = Object.hasOwn(custom, "fixedFee")
    ? (custom.fixedFeeMode ?? "net")
    : (values.fixedFeeMode ?? "net");
  const labels = {
    hourlyRate: "Saatlik bedel · KDV hariç (TL)",
    fixedFee: "Sabit hizmet bedeli (TL)",
    vatPercent: "KDV oranı (%)",
  };
  return `<form data-form="fees" data-scope="${esc(scope)}" data-dirty="false" id="${prefix}-form"><div class="scope-heading"><div><p class="eyebrow">Düzenlenen kapsam</p><h2>${esc(label)}</h2></div>${periodField(month, "effectiveMonth", prefix)}</div><p class="helper">${scope === "default" ? "Alt kapsamda özel değer tanımlanmamış alanların varsayılan bedellerini düzenliyorsunuz. Title ve kişisel alanlar kendi tanımlı değerlerini korur." : personal ? `${esc(label)} için alan bazında istisna belirleyebilirsiniz. İşaretlenmeyen alan title veya ortak varsayılandan alınır.` : "Bu title'a bağlı çalışanlar, kişisel istisna tanımlanmayan alanlarda bu bedelleri kullanır."}</p>${closed ? '<p class="alert">Bu ay kapalı döneme etki ediyor. Düzenlemek için daha ileri bir geçerlilik ayı seçin.</p>' : ""}<fieldset ${closed ? "disabled" : ""}><legend class="sr-only">${esc(label)} bedelleri</legend>${isTitle ? field("name", "Title adı", scope === "new" ? "" : (title?.name ?? ""), { prefix }) : ""}<div class="field-grid">${feeKeys
    .map((key) => {
      const enabled = !personal || Object.hasOwn(custom, key);
      const formatted =
        values[key] === undefined
          ? ""
          : key === "vatPercent"
            ? units(String(parseDecimal(values[key]!)))
            : moneyInput(String(parseDecimal(values[key]!)));
      return `<div class="field-group">${personal ? `<label class="check"><input type="checkbox" name="override-${key}" aria-label="${esc(labels[key])} için kişisel değer kullan" data-override="${key}" ${enabled ? "checked" : ""}> Kişisel değer kullan</label>` : ""}${field(key, labels[key], formatted, { prefix, disabled: !enabled, hint: key === "vatPercent" ? "Örnek: 20 veya 10,50" : "Örnek: 1.250,50 veya 1250.50" })}${origins[key] ? `<small>Geçerli kaynak: ${esc(origins[key])}</small>` : ""}</div>`;
    })
    .join(
      "",
    )}</div><label class="field mode-field" for="${prefix}-mode"><span>Sabit hizmet bedelinin giriş biçimi</span><select id="${prefix}-mode" name="fixedFeeMode" ${personal && !Object.hasOwn(custom, "fixedFee") ? "disabled" : ""}><option value="net" ${mode === "net" ? "selected" : ""}>KDV hariç</option><option value="gross" ${mode === "gross" ? "selected" : ""}>KDV dahil</option></select></label><p class="helper" data-price-total aria-live="polite">Tutarlar kayıttan önce sunucuda incelenecek.</p><p class="form-error" role="alert"></p><div class="actions fee-actions"><button class="btn primary" type="submit">Değişikliği incele</button>${scope !== "new" ? '<button class="btn" type="button" data-action="new-title">Title oluştur</button>' : '<button class="btn" type="button" data-action="close-dialog">Vazgeç</button>'}</div></fieldset></form>`;
}
export function feeScopeNav(s: StoredState, scope: Scope): string {
  return `<div class="scope-nav"><button class="btn ${scope === "default" ? "active" : ""}" data-scope="default" aria-pressed="${scope === "default"}">Ortak varsayılan</button><label class="field">Title<select data-scope-select="title"><option value="">Title seç</option>${s.titles.map((t) => `<option value="${esc(t.id)}" ${scope === `title:${t.id}` ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label><label class="field">Kişi<select data-scope-select="personal"><option value="">Kişi seç</option>${s.staff.map((p) => `<option value="${esc(p.member_id)}" ${scope === `personal:${p.member_id}` ? "selected" : ""}>${esc(p.display_name)}</option>`).join("")}</select></label></div>`;
}
export function rulesForm(s: StoredState, month: string): string {
  const values = latest(s, "rules", "", month);
  const closed = s.periods.some(
    (p) => p.status === "closed" && p.month >= month,
  );
  return `<form data-form="rules" data-dirty="false">${periodField(month, "effectiveMonth", "rules")}<fieldset ${closed ? "disabled" : ""}><legend class="sr-only">Hesap kuralları</legend><p class="helper">Bu hedef ve tolerans bütün çalışanlar için geçerlidir. Ücret birimleri Ücret ayarları bölümündedir.</p><div class="field-grid">${field("targetHours", "Aylık hedef (saat)", values.targetHours ?? "200", { hint: "Örnek: 200", prefix: "rules" })}${field("lowerTolerancePercent", "Alt tolerans (%)", values.lowerTolerancePercent ?? "10", { hint: "0–100 arası", prefix: "rules" })}${field("upperTolerancePercent", "Üst tolerans (%)", values.upperTolerancePercent ?? "10", { hint: "Örnek: 10", prefix: "rules" })}</div><p class="helper" data-rule-bounds aria-live="polite"></p><p class="form-error" role="alert"></p><div class="actions"><button class="btn primary">Değişikliği incele</button></div></fieldset>${closed ? '<p class="alert">Kapalı döneme etki eden kurallar değiştirilemez. İleri bir geçerlilik ayı seçin.</p>' : ""}</form>`;
}
export function staffView(s: StoredState, month: string): string {
  return `<div class="table-scroll" role="region" aria-label="Çalışanlar" tabindex="0"><table><thead><tr><th>Seç</th><th>Çalışan</th><th>Geçerli title</th><th>Durum</th><th>İşlem</th></tr></thead><tbody>${s.staff
    .map((p, i) => {
      let titleName = "Ortak varsayılan";
      try {
        const resolved = resolveParameters(
          configurationFromState(s),
          p.member_id,
          month,
        );
        titleName =
          s.titles.find((t) => t.id === resolved.titleId)?.name ?? titleName;
      } catch {
        /* Kurulum eksik. */
      }
      return `<tr><td><input type="checkbox" name="staff-selected" value="${esc(p.member_id)}" aria-label="${esc(p.display_name)} seç"></td><td>${esc(p.display_name)}</td><td>${esc(titleName)}</td><td>${p.excluded ? "Hesap dışı" : p.inactive_from && p.inactive_from <= month ? "Ayrılmış" : p.active_from > month ? "Henüz başlamadı" : "Aktif"}</td><td><button class="btn" data-edit-staff="${i}">Düzenle</button></td></tr>`;
    })
    .join(
      "",
    )}</tbody></table></div><form data-form="assign" data-dirty="false"><h3>Seçili kişilere title ata</h3><div class="field-grid">${periodField(month, "effectiveMonth", "assign")}<label class="field">Title<select name="titleId"><option value="">Ortak varsayılan · title atamasını kaldır</option>${s.titles.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select></label></div><p class="form-error" role="alert"></p><div class="actions"><button class="btn primary">Atamayı incele</button><button class="btn" type="button" data-action="new-staff">Çalışan ekle</button></div></form>`;
}
export function staffForm(person?: StoredState["staff"][number]): string {
  return `<form data-form="staff" data-dirty="false"><h2 id="dialog-title">${person ? "Çalışanı düzenle" : "Çalışan ekle"}</h2><p>Plane üzerindeki kalıcı kişi kimliğini kullanın.</p>${field("memberId", "Plane kişi kimliği", person?.member_id ?? "", { prefix: "staff" })}${field("displayName", "Görünen ad", person?.display_name ?? "", { prefix: "staff" })}<div class="field-grid">${field("activeFrom", "Başlangıç ayı", person?.active_from ?? "2026-12", { type: "month", prefix: "staff" })}${field("inactiveFrom", "Ayrılma ayı (isteğe bağlı)", person?.inactive_from ?? "", { type: "month", required: false, prefix: "staff" })}</div><label class="check"><input type="checkbox" name="excluded" ${person?.excluded ? "checked" : ""}> Efor hesabının dışında tut</label><p class="form-error" role="alert"></p><div class="actions"><button class="btn primary">Değişikliği incele</button><button class="btn" type="button" data-action="close-dialog">Vazgeç</button></div></form>`;
}
export const controlNames: Record<string, string> = {
  source_not_ready: "Görev kaynağı hazır değil",
  migration_not_ready: "Geçmiş görev aktarımı doğrulanmadı",
  month_not_ended: "Takvim ayı henüz bitmedi",
  older_open_period: "Önce daha eski açık dönem kapanmalı",
  empty_staff: "Hesaba dahil çalışan yok",
  legacy_size: "Yeni S/M/L boylandırması gerekli",
  size_conflict: "Birden fazla süre etiketi var",
  unassigned: "Görev bir kişiye atanmamış",
  unknown_member: "Görevde kadro dışı/tanınmayan kişi var",
  missing_completion_date: "Tamamlanma tarihi eksik",
  parent_other_assignee: "Üst görev farklı kişide; süresi ayrıca sayılmadı",
  negative_total: "Hesap sonucu negatif; mutabakat gerekiyor",
  fixed_conversion_rounding: "KDV dahil tutarın dönüşümünde kuruş farkı var",
  adjustment_member_not_active:
    "Düzeltme sahibi bu dönemin hesap kadrosunda değil",
};
export const controlText = (code: string): string =>
  controlNames[code.split(":").at(-1)!] ?? "Kayıt kontrol edilmeli";
export function closureView(
  s: StoredState,
  month: string,
  review: {
    reviewId: string;
    payload: ComputedReview;
    revision: string;
  } | null,
): string {
  const closed = s.periods.find((p) => p.month === month)?.status === "closed";
  const isOpen = s.periods.some(
    (p) => p.month === month && p.status === "open",
  );
  const newPeriod = s.periods.length
    ? nextMonth(
        [...s.periods].sort((a, b) => a.month.localeCompare(b.month)).at(-1)!
          .month,
      )
    : "2026-12";
  const blockerLabel = (code: string) => {
    const owner = s.staff.find((p) => code.startsWith(p.member_id + ":"));
    const correction = s.adjustments.find((a) => code.startsWith(a.id + ":"));
    const task = review?.payload.ledger.controls.find((c) =>
      code.startsWith(c.taskKey + ":"),
    );
    const label =
      owner?.display_name ??
      (correction
        ? s.staff.find((p) => p.member_id === correction.member_id)
            ?.display_name
        : null) ??
      task?.code;
    return (label ? label + " · " : "") + controlText(code);
  };
  return `<h2>${esc(monthName(month))} · Kapanış kontrolü</h2><p>Son başarılı aktarım: ${esc(dateTime(s.sourceSyncedAt))}</p>${closed ? '<p class="helper">Bu dönem kesinleşmiş. Dökümü çalışan panosundan görüntüleyebilirsiniz. Geçmiş dönem farkı için açık bir hedef ayda parasal düzeltme ekleyin.</p>' : !isOpen ? '<p class="helper">Bu dönem henüz açılmamış. Aşağıdaki yeni dönem alanından açabilirsiniz.</p>' : `<div class="actions"><button class="btn primary" data-action="review">Kontrol dökümünü oluştur</button><button class="btn" data-action="new-adjustment">Düzeltme ekle</button></div>`}${
    s.adjustments.filter((a) => a.target_month === month).length
      ? `<h3 class="spacer">Dönem düzeltmeleri</h3><div class="adjustment-list">${s.adjustments
          .filter((a) => a.target_month === month)
          .map(
            (a) =>
              `<div><b>${esc(s.staff.find((p) => p.member_id === a.member_id)?.display_name ?? "Kişi")}</b><p>${esc(a.source_month)} dönemi · ${a.direction === "credit" ? "Ek ödeme" : "İndirim"} · ${money(String(parseDecimal(a.amount_net)))} · KDV hariç</p><p>${esc(a.reason)}</p>${closed ? "" : `<div class="actions"><button class="btn" data-edit-adjustment="${esc(a.id)}">Düzenle</button><button class="btn" data-delete-adjustment="${esc(a.id)}">Sil</button></div>`}</div>`,
          )
          .join("")}</div>`
      : ""
  }${review && isOpen ? `<section class="spacer"><h3>Kontrol sonucu</h3>${review.payload.blockers.length ? `<div class="alert"><b>Kesinleştirmeden önce çözülmesi gerekenler</b><ul>${review.payload.blockers.map((b) => `<li>${esc(blockerLabel(b))}</li>`).join("")}</ul></div>` : '<p class="helper">Hesapta kapanışı engelleyen kayıt bulunmadı. Toplantı mutabakatını doğrulayın.</p>'}${review.payload.ledger.controls.length ? `<div class="table-scroll" role="region" aria-label="Görev kontrolleri" tabindex="0"><table><thead><tr><th>Görev</th><th>Kontrol</th></tr></thead><tbody>${review.payload.ledger.controls.map((c) => `<tr><td>${esc(c.code)}</td><td>${c.reasons.map((r) => esc(controlText(r))).join(" · ")}</td></tr>`).join("")}</tbody></table></div>` : ""}<div class="table-scroll closure-scroll" role="region" aria-label="Kapanış tutarları" tabindex="0"><table class="closure-table"><thead><tr><th>Çalışan</th><th>Saat</th><th>Efor farkı · KDV hariç</th><th>Toplam · KDV dahil</th><th>Düzeltme</th></tr></thead><tbody>${review.payload.people.map((p) => `<tr><td>${esc(p.displayName)}</td><td>${units(p.invoice.hoursUnits)}</td><td>${BigInt(p.invoice.effortDifferenceCents) === 0n ? "Fark yok" : money(p.invoice.effortDifferenceCents)}</td><td>${money(p.invoice.totalGrossCents)}</td><td><button class="btn" data-adjust-person="${esc(p.memberId)}">Düzeltme ekle</button></td></tr>`).join("")}</tbody></table></div>${review.payload.people.map((p) => `<details><summary>${esc(p.displayName)} · Hesap açıklaması</summary>${invoice(p, "review")}</details>`).join("")}<form data-form="finalize"><label class="check"><input type="checkbox" name="meetingConfirmed" required> Toplantıda görevler ve tutarlar kontrol edildi; çalışanlarla mutabakat tamamlandı.</label><p class="form-error" role="alert"></p><div class="actions"><button class="btn primary" ${review.payload.blockers.length ? "disabled" : ""}>Ayı kesinleştir</button></div></form></section>` : ""}<details class="spacer"><summary>Yeni dönem aç</summary><form data-form="period" data-dirty="false">${field("month", "Yeni dönem", newPeriod, { type: "month", prefix: "open" })}<p class="form-error" role="alert"></p><div class="actions"><button class="btn">Dönemi incele</button></div></form></details>`;
}
export function adjustmentForm(
  s: StoredState,
  month: string,
  member = "",
  current?: StoredState["adjustments"][number],
): string {
  return `<form data-form="adjustment" data-id="${esc(current?.id ?? "")}" data-dirty="false"><h2 id="dialog-title">${current ? "Düzeltmeyi düzenle" : "Geçmiş dönem düzeltmesi"}</h2><label class="field">Çalışan<select name="memberId" required><option value="">Kişi seç</option>${s.staff.map((p) => `<option value="${esc(p.member_id)}" ${(current?.member_id ?? member) === p.member_id ? "selected" : ""}>${esc(p.display_name)}</option>`).join("")}</select></label><div class="field-grid">${field("sourceMonth", "Farkın ait olduğu ay", current?.source_month ?? "", { type: "month", prefix: "adjust" })}${field("targetMonth", "Yansıtılacağı açık ay", current?.target_month ?? month, { type: "month", prefix: "adjust" })}</div><label class="field">İşlem<select name="direction"><option value="credit" ${current?.direction === "credit" ? "selected" : ""}>Ek ödeme</option><option value="debit" ${current?.direction === "debit" ? "selected" : ""}>İndirim</option></select></label>${field("amountNet", "Düzeltme tutarı · KDV hariç (TL)", current ? moneyInput(String(parseDecimal(current.amount_net))) : "", { hint: "Pozitif tutar girin. Örnek: 1.250,50", prefix: "adjust" })}<label class="field">Gerekçe<textarea name="reason" required maxlength="2000">${esc(current?.reason ?? "")}</textarea></label><label class="check"><input type="checkbox" name="agreed" required ${current?.agreed ? "checked" : ""}> Bu fark için çalışanla mutabakat sağlandı.</label><p class="helper">Saat ve ilerleme değişmez. Hedef ayın KDV oranı uygulanır; kapalı dönem yeniden hesaplanmaz.</p><p class="form-error" role="alert"></p><div class="actions"><button class="btn primary">Düzeltmeyi incele</button><button class="btn" type="button" data-action="close-dialog">Vazgeç</button></div></form>`;
}
const events: Record<string, string> = {
  save_title: "Title adı değiştirildi",
  save_title_with_fees: "Title adı ve bedelleri kaydedildi",
  save_staff: "Çalışan tanımı kaydedildi",
  save_parameter: "Ücret veya hesap kuralı kaydedildi",
  assign_title: "Title ataması yapıldı",
  assign_titles: "Toplu title ataması yapıldı",
  save_adjustment: "Parasal düzeltme kaydedildi",
  delete_adjustment: "Parasal düzeltme silindi",
  open_period: "Dönem açıldı",
  period_finalized: "Dönem kesinleştirildi",
  import_started: "Görev aktarımı başladı",
  import_succeeded: "Görev aktarımı tamamlandı",
  import_failed: "Görev aktarımı başarısız",
  import_interrupted: "Kesilen aktarım sonlandırıldı",
  account_changed: "Hesap erişimi değiştirildi",
};
export function auditView(
  rows: {
    id: number;
    event: string;
    detail: Record<string, unknown>;
    created_at: string;
  }[],
): string {
  return `<h2>Değişiklik geçmişi</h2><p>Son 200 işlem gösterilir.</p>${rows.length ? `<div class="table-scroll" role="region" aria-label="Değişiklik geçmişi" tabindex="0"><table><thead><tr><th>Zaman</th><th>İşlem</th><th>Açıklama</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(dateTime(r.created_at))}</td><td>${esc(events[r.event] ?? "Yönetim kaydı")}</td><td>${esc(r.detail.name ?? r.detail.month ?? r.detail.effectiveMonth ?? r.detail.targetMonth ?? "")}</td></tr>`).join("")}</tbody></table></div>` : '<p class="helper">Henüz yönetim kaydı yok.</p>'}`;
}
