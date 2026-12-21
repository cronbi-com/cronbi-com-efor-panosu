import type { StoredState } from "../../server/state.ts";
import { closingTasks, isClosePrepared } from "../../server/closing.ts";
import {
  computeReview,
  type ComputedReview,
} from "../../server/calculation.ts";
import {
  esc,
  dateTime,
  money,
  monthName,
  nextMonth,
  units,
} from "../format.ts";
import { invoice, taskParents } from "./board.ts";

export interface ClosingWorkflow {
  status: "idle" | "sync" | "tasks" | "review" | "changed";
  message: string;
  selected: readonly string[];
  taskTab: "pending" | "excluded" | "sized";
  taskQuery?: string;
}
export function filterClosingTasks(
  tasks: ReturnType<typeof closingTasks>,
  query = "",
) {
  const term = query.trim().toLocaleLowerCase("tr-TR");
  return term
    ? tasks.filter((t) =>
        [
          t.code,
          t.name,
          ...t.owners,
          ...t.ancestors.flatMap((a) => [a.code, a.name]),
        ]
          .join(" ")
          .toLocaleLowerCase("tr-TR")
          .includes(term),
      )
    : tasks;
}
export type ClosingReview = {
  reviewId: string;
  revision: string;
  payload: ComputedReview;
};
const defaultWorkflow: ClosingWorkflow = {
  status: "idle",
  message: "",
  selected: [],
  taskTab: "pending",
};
export function closingView(
  s: StoredState,
  month: string,
  review: ClosingReview | null,
  workflow = defaultWorkflow,
  controlText: (code: string) => string,
) {
  const period = s.periods.find((p) => p.month === month);
  if (period?.status === "closed")
    return `<h2>${esc(monthName(month))} · Kesinleşmiş dönem</h2><p class="helper">Dönemin görevleri ve tutarları değişmez. Dökümü çalışan panosundan görüntüleyebilirsiniz.</p>`;
  if (!period)
    return `<h2>${esc(monthName(month))}</h2><p class="helper">Dönem henüz açılmamış.</p>`;
  const ready =
      workflow.status !== "idle" &&
      workflow.status !== "changed" &&
      isClosePrepared(s, month),
    pendingOps = s.sizingOperations ?? [];
  const step = workflow.status === "sync" || !ready ? 0 : review ? 2 : 1;
  const progress = `<ol class="closing-steps" aria-label="Kapanış adımları">${["Verileri güncelle", "Görevleri kontrol et", "Hesabı incele", "Kesinleştir"].map((name, i) => `<li ${i === step ? 'aria-current="step"' : ""} class="${i < step ? "done" : ""}"><span>${i < step ? "✓" : i + 1}</span>${name}</li>`).join("")}</ol>`;
  const heading = `<div class="closing-heading"><div><h2>${esc(monthName(month))} · Kapanış kontrolü</h2><p class="helper">Son başarılı aktarım: ${esc(dateTime(s.sourceSyncedAt))}</p></div><span class="closing-badge">Açık dönem</span></div>${progress}`;
  const changes =
    workflow.status === "changed"
      ? `<div class="closing-notice" role="alert"><b>Hesap hazırlandıktan sonra veriler değişti.</b><p>Güncel bilgileri kontrol ederek ödeme hesabını yeniden oluşturun.</p></div>`
      : "";
  const operations = pendingOps.length
    ? `<div class="alert"><b>Boylandırma işlemi doğrulama bekliyor.</b><p>İşlem durumu doğrulanmadan dönem kesinleştirilemez.</p>${pendingOps.map((op) => `<button class="btn" data-reconcile-sizing="${esc(op.request_key)}">İşlem durumunu kontrol et</button>${Date.now() - Date.parse(op.started_at) >= 180000 ? `<button class="btn" data-accept-sizing="${esc(op.request_key)}">Güncel Plane kaydını esas al</button>` : ""}`).join("")}</div>`
    : "";
  if (workflow.status === "sync")
    return `${heading}<section class="closing-start" aria-busy="true"><h3>Görevler güncelleniyor</h3><p role="status">${esc(workflow.message || "Plane aktarımı ve dönem kontrolleri sürüyor.")}</p><div class="closing-loader" aria-hidden="true"></div></section>`;
  if (!ready)
    return `${heading}${changes}${operations}<section class="closing-start"><h3>${esc(monthName(month))} hesabını hazırlayın</h3><p>Güncel görevler alınır; boylandırmalar, dönem kuralları ve ücretler kontrol edilir. Tutarlar son onaydan sonra kesinleşir.</p><div class="actions"><button class="btn primary" data-action="prepare-close" ${pendingOps.length ? "disabled" : ""}>${esc(monthName(month))} hesabını hazırla</button></div>${workflow.message ? `<p class="form-error" role="alert">${esc(workflow.message)}</p>` : ""}</section>`;
  const candidate = review?.payload ?? computeReview(s, month);
  const tasks = closingTasks(s, month);
  const excluded = tasks.filter((t) => t.exclusion?.enabled || t.settled);
  const unresolved = tasks.filter(
    (t) => !t.exclusion?.enabled && !t.settled && t.reasons.length,
  );
  const sized = tasks.filter(
    (t) => !t.exclusion?.enabled && !t.settled && !t.reasons.length,
  );
  const tabTasks =
    workflow.taskTab === "excluded"
      ? excluded
      : workflow.taskTab === "sized"
        ? sized
        : unresolved;
  const list = filterClosingTasks(tabTasks, workflow.taskQuery);
  const total = candidate.people.reduce(
    (sum, p) => sum + BigInt(p.invoice.totalGrossCents),
    0n,
  );
  const blockers = candidate.blockers;
  const otherBlockers = blockers.filter(
    (reason) =>
      reason !== "month_not_ended" &&
      !tasks.some((t) => reason.startsWith(t.key + ":")),
  );
  const calendar = blockers.includes("month_not_ended")
    ? `<p class="closing-calendar" role="status">${esc(monthName(month))} dönemi, 1 ${esc(monthName(nextMonth(month)))} tarihinde kesinleştirilebilir.</p>`
    : "";
  const controls =
    calendar +
    (unresolved.length
      ? `<div class="closing-notice"><b>${unresolved.length} görev için karar gerekiyor.</b><p>Görevlerin boy ve atama bilgilerini kontrol edin.</p></div>`
      : "") +
    (otherBlockers.length
      ? `<div class="closing-notice"><b>Kesinleştirme öncesi kontroller</b><ul>${otherBlockers.map((reason) => `<li>${esc(controlText(reason))}</li>`).join("")}</ul></div>`
      : "") +
    (!blockers.length
      ? '<p class="closing-ok">Kapanışı engelleyen kayıt bulunmadı.</p>'
      : "");
  const adjustments = s.adjustments.filter((a) => a.target_month === month);
  const correctionList = adjustments.length
    ? `<section class="closing-corrections"><h3>Dönem düzeltmeleri</h3>${adjustments.map((a) => `<div><b>${esc(s.staff.find((p) => p.member_id === a.member_id)?.display_name)}</b><p>${esc(a.reason)}</p><button class="btn" data-edit-adjustment="${esc(a.id)}">Düzenle</button><button class="btn" data-delete-adjustment="${esc(a.id)}">Sil</button></div>`).join("")}</section>`
    : "";
  if (review)
    return `${heading}${changes}${controls}<div class="closing-stats"><div><small>Hesaba dahil çalışan</small><b>${candidate.people.length}</b></div><div><small>Toplam efor</small><b>${units(String(candidate.people.reduce((sum, p) => sum + BigInt(p.tasks.hoursUnits), 0n)))} saat</b></div><div><small>Toplam · KDV dahil</small><b>${money(String(total))}</b></div></div><div class="table-scroll" role="region" aria-label="Kapanış tutarları" tabindex="0"><table class="closure-table"><thead><tr><th>Çalışan</th><th>Saat</th><th>Efor farkı · net</th><th>Toplam · net</th><th>Toplam · KDV dahil</th><th></th></tr></thead><tbody>${candidate.people.map((p) => `<tr><td>${esc(p.displayName)}</td><td>${units(p.invoice.hoursUnits)}</td><td>${money(p.invoice.effortDifferenceCents)}</td><td>${money(p.invoice.totalNetCents)}</td><td>${money(p.invoice.totalGrossCents)}</td><td><button class="btn" data-adjust-person="${esc(p.memberId)}">Düzeltme ekle</button></td></tr>`).join("")}</tbody></table></div>${candidate.people.map((p) => `<details class="closing-person"><summary>${esc(p.displayName)} · Hesap açıklaması</summary>${invoice(p, "review")}</details>`).join("")}${correctionList}<div class="closing-notice"><b>${excluded.length} görev efor hesabı dışında.</b><p><button class="btn" data-action="closing-tasks">Görev kararlarını incele</button></p></div><form data-form="finalize"><label class="check"><input type="checkbox" name="meetingConfirmed" required> Görevler, dışlama kararları ve tutarlar kontrol edildi; çalışanlarla mutabakat tamamlandı.</label><p class="form-error" role="alert"></p><div class="actions"><button type="button" class="btn" data-action="closing-tasks">Görevlere dön</button><button class="btn primary" ${blockers.length ? "disabled" : ""}>Onayla ve ayı kesinleştir</button></div></form>`;
  return `${heading}${changes}${operations}${controls}<div class="closing-heading"><h3>Görev kararları</h3><button class="btn" data-action="new-adjustment">Düzeltme ekle</button></div><nav class="closing-tabs" aria-label="Görev filtreleri">${[
    ["pending", "Karar bekleyen", unresolved.length],
    ["excluded", "Dışlanan", excluded.length],
    ["sized", "Boylandırılan", sized.length],
  ]
    .map(
      ([id, name, n]) =>
        `<button class="btn" data-closing-tab="${id}" aria-pressed="${workflow.taskTab === id}">${name} · ${n}</button>`,
    )
    .join(
      "",
    )}</nav><label class="closing-search">Görev ara<input type="search" data-closing-search maxlength="200" value="${esc(workflow.taskQuery ?? "")}" placeholder="Görev kodu, adı veya çalışan" autocomplete="off"></label><p class="helper" role="status">${list.length} görev${workflow.taskQuery?.trim() ? ` · ${tabTasks.length} kayıt içinde` : ""}</p>${workflow.taskTab === "pending" && list.length ? `<div class="closing-tools"><label class="check"><input type="checkbox" data-closing-all ${list.length && list.every((t) => workflow.selected.includes(t.key)) ? "checked" : ""}> Görünenleri seç</label><span>${workflow.selected.length} seçili</span><button class="btn" data-action="closing-size-selected" ${!workflow.selected.length || !s.planeSizingEnabled ? "disabled" : ""}>Boylandır</button><button class="btn" data-action="closing-exclude-selected" ${!workflow.selected.length ? "disabled" : ""}>Dışla</button></div>` : ""}<div class="table-scroll" role="region" aria-label="Kapanış görevleri" tabindex="0"><table class="closing-task-table"><thead><tr>${workflow.taskTab === "pending" ? "<th>Seç</th>" : ""}<th>Görev</th><th>Çalışan</th><th>Boy / karar</th><th>İşlem</th></tr></thead><tbody>${list.length ? list.map((t) => `<tr>${workflow.taskTab === "pending" ? `<td><input type="checkbox" data-closing-select="${esc(t.key)}" aria-label="${esc(t.code)} seç" ${workflow.selected.includes(t.key) ? "checked" : ""}></td>` : ""}<td><small>${esc(t.code)}</small><b>${esc(t.name)}</b>${taskParents(t.ancestors)}${t.late && t.sourceMonth ? `<small class="closing-carried">${esc(monthName(t.sourceMonth))} döneminden devreden</small>` : ""}</td><td>${t.owners.map(esc).join(", ") || "Atama yok"}</td><td>${t.exclusion?.enabled || t.settled ? `${esc(t.exclusion?.reason ?? "Kesin dönem kararı")}<small>${t.settled ? "Kesinleşmiş dönem" : "Yönetici geri alana kadar geçerli"}</small>` : t.size.size ? `${t.size.size} · ${units(t.size.hourUnits!)} saat` : t.reasons.map((r) => esc(controlText(r))).join(" · ")}</td><td><div class="closing-row-actions">${t.exclusion?.enabled || t.settled ? (t.settled ? '<span class="helper">Kesin dönem kararı</span>' : `<button class="btn" data-task-restore="${esc(t.key)}">Dışlamayı geri al</button>`) : `<button class="btn" data-task-size="${esc(t.key)}" ${s.planeSizingEnabled ? "" : "disabled"}>Boylandır</button><button class="btn" data-task-exclude="${esc(t.key)}">Dışla</button>`}</div></td></tr>`).join("") : `<tr><td colspan="5">${workflow.taskQuery?.trim() ? "Aramanızla eşleşen görev bulunamadı." : "Bu listede görev yok."}</td></tr>`}</tbody></table></div>${!s.planeSizingEnabled ? '<p class="helper">Panelden Plane boylandırması henüz etkin değil. Plane üzerinde yapılan değişiklikler aktarımda alınır.</p>' : ""}<p class="helper">Dışlama Plane görevini silmez. Karar geri alınana kadar sonraki dönemlerde de geçerlidir; kesinleşmiş dökümler değişmez.</p>${correctionList}<div class="actions"><button class="btn" data-action="prepare-close">Görevleri güncelle</button><button class="btn primary" data-action="review">Hesabı incele</button></div>`;
}

export function taskSizingForm(tasks: ReturnType<typeof closingTasks>) {
  return `<form data-form="task-sizing" data-dirty="false"><h2 id="dialog-title">Görev boylandırması</h2><p>Boy Plane üzerinde güncellenir, ardından panel verileri otomatik alınır. Diğer etiketler korunur.</p>${tasks.map((t) => `<label class="field">${esc(t.code)} · ${esc(t.name)}${taskParents(t.ancestors)}<select name="size:${esc(t.key)}" required><option value="">Boy seç</option>${["S", "M", "L"].map((size) => `<option value="${size}" ${t.size.size === size ? "selected" : ""}>${size} · ${{ S: 3, M: 6, L: 9 }[size as "S"]} saat</option>`).join("")}</select></label>`).join("")}<p class="helper">Süre, görevin atandığı her çalışana tam olarak yazılır.</p><p class="form-error" role="alert"></p><div class="actions"><button class="btn primary">Kaydet ve güncelle</button><button class="btn" type="button" data-action="close-dialog">Vazgeç</button></div></form>`;
}
export function taskExclusionForm(keys: readonly string[]) {
  return `<form data-form="task-exclusion" data-dirty="false"><h2 id="dialog-title">Efor hesabı dışında bırak</h2><p>${keys.length} görev için yönetici kararı kaydedilecek. Plane kayıtları korunur.</p><label class="field">Gerekçe<select name="exclusionReason" required><option value="">Gerekçe seç</option><option>Operasyonel kontrol kaydı</option><option>Aynı işin tekrar takip kaydı</option><option>Ana görevde değerlendirilen iş</option><option>Diğer</option></select></label><label class="field">Açıklama<textarea name="exclusionNote" maxlength="1500"></textarea></label><p class="helper">“Diğer” seçildiğinde açıklama zorunludur. Yönetici geri alana kadar görev sonraki dönemlerde de hesap dışında kalır.</p><p class="form-error" role="alert"></p><div class="actions"><button class="btn primary">${keys.length} görevi dışla</button><button class="btn" type="button" data-action="close-dialog">Vazgeç</button></div></form>`;
}
