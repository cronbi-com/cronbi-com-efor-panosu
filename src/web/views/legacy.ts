import {
  validateLegacy,
  legacyDecimal,
  type LegacyArchive,
  type LegacyLine,
} from "../../domain/legacy.ts";
import { esc, dateTime } from "../format.ts";
const days = (value: string) => legacyDecimal(value).replace(".", ",");
function lines(label: string, entries: LegacyLine[]) {
  if (!entries.length) return "";
  return `<details><summary>${esc(label)} · ${entries.length} görev</summary><div class="table-scroll" role="region" aria-label="${esc(label)}" tabindex="0"><table><thead><tr><th>Kod</th><th>Görev</th><th>Durum / tarih</th><th>Eski boy</th><th>Gün</th></tr></thead><tbody>${entries.map((line) => `<tr><td>${esc(line.kod)}</td><td>${esc(line.ad)}</td><td>${esc(line.durum)}<small class="sub2">${esc(line.bit ?? line.done ?? line.bas ?? "—")}</small></td><td>${esc(line.boy ?? line.etiket ?? "—")}</td><td>${line.efor === null ? "Süresiz" : esc(days(line.efor))}</td></tr>`).join("")}</tbody></table></div></details>`;
}
export function legacyView(input: LegacyArchive, selected: string | null) {
  const archive = validateLegacy(input),
    grid = `repeat(${archive.gunler.length},minmax(0,1fr))`;
  return `<dl class="form"><div><dt>Dönem</dt><dd>Kasım 2026</dd></div><div><dt>Eski hedef</dt><dd>${archive.is_gunu}<small>iş günü</small></dd></div><div><dt>Süre dönüşümü</dt><dd>1 gün<small>8 saat</small></dd></div><div><dt>Kayıt</dt><dd>V1<small>kesin arşiv</small></dd></div></dl><p class="section-pad helper">Kasım'ın özgün kesin dökümüdür. Efor değerleri arşivdeki gün birimiyle korunur; V2 ücret veya 200 saat hesabı bu aya uygulanmaz.</p>${Object.values(
    archive.kisiler,
  )
    .map((person, index) => {
      const expanded = person.id === selected,
        counted = [...person.sayilan, ...person.gec];
      return `<button class="row person" data-person="${esc(person.id)}" aria-expanded="${expanded}" aria-controls="legacy-person-${index}"><span class="who">${esc(person.isim)}<small>Kasım · V1 arşivi</small></span><span class="days" aria-hidden="true" style="grid-template-columns:${grid}">${archive.gunler
        .map(
          (date, day) =>
            `<span class="cell c-gelistirme ${date.hafta_sonu ? "we" : ""}">${counted
              .filter(
                (line) =>
                  line.cizgi &&
                  line.cizgi[0] <= day + 1 &&
                  line.cizgi[1] >= day + 1,
              )
              .map(() => "<i></i>")
              .join("")}</span>`,
        )
        .join(
          "",
        )}</span><span class="sum"><b>${esc(days(person.efor))}<small>gün</small></b><span class="percent">Kesin kayıt</span></span><span class="chev" aria-hidden="true">›</span></button><section class="ledger" id="legacy-person-${index}" ${expanded ? "" : "hidden"} aria-label="${esc(person.isim)} Kasım dökümü"><div class="lg-title"><b>${esc(person.isim)} · Kasım 2026</b><span>Özgün V1 kaydı</span></div>${lines("Sayılan görevler", person.sayilan)}${lines("Geç tamamlanan görevler", person.gec)}${lines("Süre etiketi olmayan görevler", person.bos)}${lines("Arşivdeki açık görevler", person.acik)}<p class="colophon">Arşiv zamanı: ${esc(dateTime(archive.zaman))} · Değişmez kayıt</p></section>`;
    })
    .join(
      "",
    )}${archive.uyarilar.length ? `<section class="section-pad"><details><summary>Arşivdeki kontrol notları · ${archive.uyarilar.length}</summary>${archive.uyarilar.map((row) => `<p>${esc(row.kod)} · ${esc(row.ad)} — ${esc(row.neden)}</p>`).join("")}</details></section>` : ""}`;
}
