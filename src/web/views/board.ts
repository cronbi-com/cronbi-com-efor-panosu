import type { Board, Person } from "../api.ts";
import { esc, units, money, monthName, dateTime } from "../format.ts";
import type { TaskLine } from "../../domain/task-types.ts";

export function status(
  person: Person,
  phase: Board["phase"],
): { text: string; css: string } {
  const i = person.invoice;
  if (BigInt(i.hoursUnits) === 0n)
    return {
      text:
        phase === "ongoing"
          ? "Henüz çalışma yok"
          : "Çalışma yok · 0 TL hizmet bedeli",
      css: "progress",
    };
  if (BigInt(i.hoursUnits) < BigInt(i.lowerHourUnits))
    return phase === "ongoing"
      ? { text: "Hedefe ilerliyor", css: "progress" }
      : { text: "Eksik efor", css: "low" };
  return BigInt(i.hoursUnits) > BigInt(i.upperHourUnits)
    ? { text: "Fazla efor", css: "high" }
    : { text: "Sabit bedel aralığında", css: "normal" };
}
function entry(label: string, value: string, css = ""): string {
  return `<div class="${css}"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
}
export function invoice(person: Person, phase: Board["phase"]): string {
  const i = person.invoice;
  const agreed = `<p>Anlaşılan sabit hizmet: <b>${money(i.contractedFixedNetCents)}</b> · KDV hariç. Saatlik efor farkı bedeli: <b>${money(i.hourlyRateCents)}</b> · KDV hariç.</p>`;
  const bounds = `<p>Aylık hedef ${units(i.targetHourUnits)} saat. Sabit bedel aralığı ${units(i.lowerHourUnits)}–${units(i.upperHourUnits)} saat (sınırlar dahil).</p>`;
  if ("excessDraftNetCents" in i) {
    return `<div class="invoice"><section class="basis"><h3>Ay devam ediyor</h3>${agreed}${bounds}<p>Şu ana kadar <b>${units(i.hoursUnits)} saat</b> tamamlandı. Ay sonu kontrolü ve yönetici kesinleştirmesi sonrasında fatura tutarı netleşir.</p>${BigInt(i.hoursUnits) === 0n ? "<p>Hiç çalışma olmadan kapanan ayın hizmet bedeli 0 TL olur.</p>" : ""}</section><section><h3>Anlaşma bilgisi</h3><dl>${entry("Sabit bedel · KDV hariç", money(i.contractedFixedNetCents))}${entry("Sabit bedel · KDV dahil", money(i.contractedFixedGrossCents))}</dl><p class="muted">Bu bilgi henüz kesilecek fatura değildir.</p>${BigInt(i.excessDraftNetCents) > 0n ? `<h3>Fazla efor taslağı</h3><dl>${entry("Ek efor · KDV hariç", money(i.excessDraftNetCents))}${entry(`KDV · %${units(i.vatBasisPoints)}`, money(i.excessDraftVatCents))}${entry("Ek efor · KDV dahil", money(i.excessDraftGrossCents))}</dl>` : "<p>Şu anda fazla efor taslağı bulunmuyor.</p>"}</section></div>`;
  }
  const diffHours = BigInt(i.differenceHourUnits),
    difference = BigInt(i.effortDifferenceCents);
  const explanation =
    BigInt(i.hoursUnits) === 0n
      ? "Hiç çalışma olmadığı için hizmet bedeli 0 TL. Eksik efor formülü uygulanmadı."
      : diffHours < 0n
        ? `${units(i.lowerHourUnits)} − ${units(i.hoursUnits)} = ${units(String(-diffHours))} saat eksik. ${units(String(-diffHours))} × ${money(i.hourlyRateCents)} = ${money(String(-difference))} indirim.`
        : diffHours > 0n
          ? `${units(i.hoursUnits)} − ${units(i.upperHourUnits)} = ${units(i.differenceHourUnits)} saat fazla. ${units(i.differenceHourUnits)} × ${money(i.hourlyRateCents)} = ${money(i.effortDifferenceCents)} ek ücret.`
          : "Çalışma sabit bedel aralığında. Efor farkı yok.";
  return `<div class="invoice"><section class="basis"><h3>Hesap nasıl yapıldı?</h3>${agreed}${bounds}<p>${esc(explanation)}</p><p>${money(i.appliedFixedNetCents)} ${difference < 0n ? "−" : "+"} ${money(String(difference < 0n ? -difference : difference))} = <b>${money(i.serviceNetCents)}</b> hizmet bedeli.</p>${BigInt(i.adjustmentNetCents) !== 0n ? `<p>Geçmiş dönem düzeltmesi ayrıca ${money(i.adjustmentNetCents)}. Saat ve ilerleme yüzdesini değiştirmez.</p>` : ""}<p>Toplam nete %${units(i.vatBasisPoints)} KDV uygulandı. ${phase === "final" ? "Bu tutarlar kesinleşmiş kayıttır." : "Bu tutarlar yönetici kontrolünü bekliyor."}</p></section><section><h3>${phase === "final" ? "Kesin fatura dökümü" : "Ay sonu ön hesabı"}</h3><dl>${entry("Uygulanan sabit bedel", money(i.appliedFixedNetCents))}${entry("Efor farkı · KDV hariç", difference === 0n ? "Fark yok" : money(i.effortDifferenceCents))}${entry("Geçmiş dönem düzeltmesi · KDV hariç", money(i.adjustmentNetCents))}${entry("Toplam · KDV hariç", money(i.totalNetCents))}${entry(`KDV · %${units(i.vatBasisPoints)}`, money(i.vatCents))}${entry("Toplam · KDV dahil", money(i.totalGrossCents), "grand")}</dl>${i.blockers.length ? '<p class="alert">Hesap kontrol gerektiriyor; kesinleştirilemez.</p>' : ""}</section></div>`;
}
function taskTable(
  title: string,
  tasks: readonly TaskLine[],
  note = "",
): string {
  if (!tasks.length) return "";
  return `<details class="task-list"><summary>${esc(title)} · ${tasks.length} görev</summary>${note ? `<p>${esc(note)}</p>` : ""}<div class="table-scroll" role="region" aria-label="${esc(title)}" tabindex="0"><table><thead><tr><th>Kod</th><th>Görev</th><th>Tarih / durum</th><th>Boy</th><th class="r">Saat</th></tr></thead><tbody>${tasks.map((t) => `<tr><td class="code">${esc(t.code)}</td><td>${esc(t.name)}${t.late ? '<small class="sub2">Geçmiş dönemden geldi</small>' : ""}</td><td>${esc(t.targetDate ?? t.doneDate ?? "Tarih eksik")}<small class="sub2">${esc(t.stateName)}</small></td><td>${esc(t.size ?? (t.sizeKind === "legacy" ? "Yeni boy gerekli" : t.sizeKind === "conflict" ? "Çakışan boy" : "Etiket yok"))}</td><td class="r">${t.hourUnits ? units(t.hourUnits) : "Sayılmadı"}</td></tr>`).join("")}</tbody></table></div></details>`;
}
export function boardView(board: Board, openPerson: string | null): string {
  const month = board.month;
  const count = new Date(
    Number(month.slice(0, 4)),
    Number(month.slice(5, 7)),
    0,
  ).getDate();
  const days = Array.from({ length: count }, (_, i) =>
    String(i + 1).padStart(2, "0"),
  );
  const weekend = (day: string) =>
    [0, 6].includes(new Date(`${month}-${day}T12:00:00Z`).getUTCDay());
  const grid = days
    .map((day) => (weekend(day) ? "minmax(0,.55fr)" : "minmax(0,1fr)"))
    .join(" ");
  const dateOf = (task: TaskLine) => task.targetDate ?? task.doneDate;
  const first = board.people[0]?.invoice;
  return `<dl class="form"><div><dt>Dönem</dt><dd>1–${count}<small>${esc(monthName(month))}</small></dd></div><div><dt>Kişi başı hedef</dt><dd>${first ? units(first.targetHourUnits) : "—"}<small>saat</small></dd></div><div><dt>Ekip toplamı</dt><dd>${units(String(board.people.reduce((sum, p) => sum + BigInt(p.invoice.hoursUnits), 0n)))}<small>saat</small></dd></div><div><dt>Sabit bedel aralığı</dt><dd>${first ? `${units(first.lowerHourUnits)}–${units(first.upperHourUnits)}` : "—"}<small>saat</small></dd></div></dl><div class="row head"><span>Kişi</span><div class="days" style="grid-template-columns:${grid}">${days.map((day) => `<span class="dh ${weekend(day) ? "we" : ""}">${Number(day)}</span>`).join("")}</div><span>Efor / hedef</span><span></span></div><div class="row load" aria-hidden="true"><span class="lbl">Ekip yoğunluğu</span><span class="days" style="grid-template-columns:${grid}">${days.map((day) => `<span class="bar"><i style="height:${board.people.length ? Math.round((board.people.filter((p) => p.tasks.counted.some((t) => dateOf(t) === `${month}-${day}`)).length / board.people.length) * 100) : 0}%"></i></span>`).join("")}</span><span></span><span></span></div>${
    board.people.length
      ? board.people
          .map((p, index) => {
            const s = status(p, board.phase),
              expanded = p.memberId === openPerson;
            const percent =
              Number(
                BigInt(p.invoice.completionBasisPoints) > 10000n
                  ? 10000n
                  : BigInt(p.invoice.completionBasisPoints),
              ) / 100;
            const difference =
              "effortDifferenceCents" in p.invoice
                ? p.invoice.effortDifferenceCents
                : p.invoice.excessDraftNetCents;
            const moneyLabel =
              BigInt(difference) !== 0n
                ? `<small class="money ${s.css}">${BigInt(difference) > 0n ? "+" : ""}${money(difference)} <span class="muted">· KDV hariç${board.phase === "ongoing" ? " · taslak" : ""}</span></small>`
                : "";
            const calendarTasks = [...p.tasks.counted, ...p.tasks.open];
            return `<button class="row person" data-person="${esc(p.memberId)}" aria-expanded="${expanded}" aria-controls="person-${index}"><span class="who">${esc(p.displayName)}<small>${esc(p.titleName ?? "Ortak varsayılan")}</small><span class="status ${s.css}">${esc(s.text)}</span>${moneyLabel}</span><span class="days" aria-hidden="true" style="grid-template-columns:${grid}">${days
              .map((day) => {
                const date = `${month}-${day}`;
                const matches = calendarTasks.filter((t) => dateOf(t) === date);
                return `<span class="cell c-gelistirme ${weekend(day) ? "we" : ""}">${matches.map((t) => `<i class="${t.stateGroup === "completed" ? "" : "out"}"></i>`).join("")}</span>`;
              })
              .join(
                "",
              )}</span><span class="sum ${s.css}"><b>${units(p.invoice.hoursUnits)}<small>/ ${units(p.invoice.targetHourUnits)} sa</small></b><span class="meter"><i style="width:${percent}%"></i></span><span class="percent">%${units(p.invoice.completionBasisPoints)}</span></span><span class="chev" aria-hidden="true">›</span></button><section class="ledger" id="person-${index}" ${expanded ? "" : "hidden"} aria-label="${esc(p.displayName)} dökümü"><div class="lg-title"><b>${esc(p.displayName)} · ${esc(monthName(month))}</b><span>${board.phase === "final" ? "Kesinleşmiş döküm" : "Görev ve ücret dökümü"}</span></div>${invoice(p, board.phase)}${taskTable("Sayılan görevler", p.tasks.counted)}${taskTable("Açık görevler · henüz sayılmadı", p.tasks.open)}${taskTable("Yeni boylandırma gerekli", p.tasks.needsSizing)}${taskTable("Süre etiketi olmayan görevler", p.tasks.missingSize, "Bu görevler toplamda sayılmadı. Efor kapsamındaysa Plane üzerinde S/M/L etiketi ekleyin.")}${taskTable("Alt görevleri nedeniyle ayrıca sayılmayan üst görevler", p.tasks.parents)}<p class="colophon">Son başarılı aktarım: ${esc(dateTime(board.sourceSyncedAt))} · ${board.phase === "final" ? "Kesinleşmiş kayıt" : "Kesinleşmemiş kayıt"}</p></section>`;
          })
          .join("")
      : '<p class="bos-ay">Bu dönemde hesaba dahil çalışan yok. Yönetici çalışan tanımlarını kontrol edebilir.</p>'
  }<div class="legend"><span class="c-gelistirme">Tamamlanan görev</span><span class="hatch">Açık görev · süreye dahil değil</span></div><section class="rules"><div><h2>Yeni süreler</h2><p>S → 3 saat<br>M → 6 saat<br>L → 9 saat<br>1 gün = 9 saat</p></div><div><h2>Dönem kontrolü</h2><p>${board.phase === "ongoing" ? "Ay devam ederken nihai fatura gösterilmez." : board.phase === "review" ? "Görevler ve tutarlar toplantıda kontrol edildikten sonra yönetici dönemi kesinleştirir." : "Kesinleşmiş dönemin görevleri ve tutarları değişmez."}</p></div><div><h2>Hesap açıklaması</h2><p>Saatlik bedel yalnız alt sınırın altındaki eksik veya üst sınırın üzerindeki fazla efora uygulanır. Hiç çalışılmamış ayın hizmet bedeli 0 TL olur.</p></div></section>`;
}
