import type { Preview } from "../api.ts";
import { esc, money, units, monthName } from "../format.ts";
import { parseDecimal } from "../../domain/money.ts";

function impactTables(preview: Preview): string {
  const impacts =
    preview.impacts ??
    (preview.impact ? [{ month: preview.month, ...preview.impact }] : []);
  if (!impacts.length)
    return '<p class="helper">Bu ayın fatura etkisi henüz hesaplanamıyor. Ayar değerleri kaydedilecek; kayıt sonrasında görev ve dönem kontrolü yapılmalı.</p>';
  return (
    '<h3>Hesap etkisi</h3><p class="muted">Kesinleşmemiş hesap karşılaştırmasıdır.</p>' +
    impacts
      .map((impact) => {
        const ids = [
          ...new Set([
            ...impact.before.map((p) => p.memberId),
            ...impact.after.map((p) => p.memberId),
          ]),
        ];
        return `<h4>${esc(monthName(impact.month))}</h4><div class="table-scroll" role="region" aria-label="${esc(monthName(impact.month))} değişiklik etkisi" tabindex="0"><table><thead><tr><th>Çalışan</th><th>Önce · KDV dahil</th><th>Sonra · KDV dahil</th></tr></thead><tbody>${ids
          .map((id) => {
            const before = impact.before.find((p) => p.memberId === id),
              after = impact.after.find((p) => p.memberId === id);
            return `<tr><td>${esc(after?.displayName ?? before!.displayName)}</td><td>${before ? money(before.invoice.totalGrossCents) : "Yeni hesap"}</td><td>${after ? money(after.invoice.totalGrossCents) : "Hesap dışı"}</td></tr>`;
          })
          .join("")}</tbody></table></div>`;
      })
      .join("")
  );
}

export function previewHtml(preview: Preview): string {
  const c = preview.command;
  const names: Record<string, string> = {
    hourlyRate: "Saatlik fark bedeli · KDV hariç",
    fixedFee: "Sabit hizmet bedeli",
    vatPercent: "KDV oranı",
    fixedFeeMode: "Sabit bedelin giriş biçimi",
    targetHours: "Aylık hedef",
    lowerTolerancePercent: "Alt tolerans",
    upperTolerancePercent: "Üst tolerans",
  };
  const values = c.values as Record<string, string> | undefined;
  return `<h2 id="confirm-title">Değişikliği incele</h2><p>${c.type === "save_staff" ? "Çalışan tanımı açık dönemlere uygulanacak; kesinleşmiş dökümler korunur." : `${esc(monthName(preview.month))} itibarıyla geçerli olacak.`}</p>${typeof c.name === "string" ? `<p>Title: <b>${esc(c.name)}</b></p>` : ""}${
    values
      ? `<dl class="preview-values">${
          Object.entries(values)
            .map(
              ([key, value]) =>
                `<div><dt>${esc(names[key] ?? "Ayar")}</dt><dd>${esc(key === "fixedFeeMode" ? (value === "net" ? "KDV hariç" : "KDV dahil") : key === "hourlyRate" || key === "fixedFee" ? money(String(parseDecimal(value))) : units(String(parseDecimal(value))))}</dd></div>`,
            )
            .join("") ||
          "<p>Kişisel istisnalar kaldırılacak; title ve varsayılan değerler kullanılacak.</p>"
        }</dl>`
      : ""
  }${Array.isArray(c.memberIds) ? `<p>${c.memberIds.length} kişiye ${c.titleId ? "seçilen title atanacak" : "title ataması kaldırılacak"}.</p>` : ""}${c.type === "save_staff" ? `<p>Çalışan: ${esc(c.displayName)} · Başlangıç ${esc(c.activeFrom)}${c.inactiveFrom ? ` · Ayrılma ${esc(c.inactiveFrom)}` : ""}${c.excluded ? " · Hesap dışı" : ""}</p>` : ""}${c.type === "save_adjustment" ? `<p>${c.direction === "credit" ? "Ek ödeme" : "İndirim"}: <b>${money(String(parseDecimal(String(c.amountNet))))}</b> · KDV hariç</p><p>${esc(c.reason)}</p>` : ""}${impactTables(preview)}`;
}
