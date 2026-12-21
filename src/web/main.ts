import "./styles/base.css";
import "./styles/app.css";
import "./styles/closing.css";
import { previewHtml } from "./views/preview.ts";
import { hydrateControls, syncControls, closeControls } from "./controls.ts";
import { validateForm, FormValidationError } from "./validation.ts";
import {
  clients,
  ApiError,
  errorText,
  type Bootstrap,
  type Board,
  type Preview,
} from "./api.ts";
import {
  esc,
  money,
  moneyInput,
  units,
  decimalInput,
  monthName,
  nextMonth,
  dateTime,
  csv,
} from "./format.ts";
import { validateLegacy, type LegacyArchive } from "../domain/legacy.ts";
import { legacyView } from "./views/legacy.ts";
import { boardView } from "./views/board.ts";
import {
  tabs,
  feeForm,
  feeScopeNav,
  rulesForm,
  staffView,
  staffForm,
  closureView,
  adjustmentForm,
  auditView,
  type AdminTab,
  type Scope,
} from "./views/admin.ts";
import { closingTasks, isClosePrepared } from "../server/closing.ts";
import {
  taskSizingForm,
  taskExclusionForm,
  filterClosingTasks,
  type ClosingWorkflow,
} from "./views/closing.ts";
import type { SizeEdit } from "../ingest/sizing.ts";
import type { StoredState } from "../server/state.ts";
import type { ComputedReview } from "../server/calculation.ts";
import {
  parseMoneyInput,
  parseDecimal,
  divideRounded,
} from "../domain/money.ts";
import { validateMonth } from "../domain/validation.ts";
import { configurationFromState } from "../server/state.ts";
import { resolveParameters } from "../domain/parameters.ts";

const main = document.querySelector<HTMLElement>("#main")!;
const dialog = document.querySelector<HTMLDialogElement>("#dialog")!;
let client: ReturnType<typeof clients>;
let boot: Bootstrap | null = null;
let board: Board | null = null;
let legacy: LegacyArchive | null = null;
let admin: StoredState | null = null;
let month = "",
  effectiveMonth = "",
  scope: Scope = "default",
  tab: AdminTab = "fees";
let openPerson: string | null = null;
let review: {
  reviewId: string;
  revision: string;
  payload: ComputedReview;
} | null = null;
let closing: ClosingWorkflow = {
  status: "idle",
  message: "",
  selected: [],
  taskTab: "pending",
};
let closingMonth = "";
let modalTaskKeys: string[] = [];
let modalSizeEdits: SizeEdit[] = [];
let finalizeKey = "",
  lastHash = location.hash || "#pano",
  loadingId = 0,
  toastTimer = 0;
let dialogOpener: HTMLElement | null = null;
let mutationBusy = false;
const dirty = () => !!document.querySelector('form[data-dirty="true"]');
const inform = (message: string) => {
  const notice = document.querySelector<HTMLElement>("#notice")!;
  notice.textContent = message;
  notice.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => notice.classList.remove("show"), 6000);
};
function themeToggle() {
  const dark =
    document.documentElement.dataset.theme === "dark" ||
    (!document.documentElement.dataset.theme &&
      matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "light" : "dark";
  try {
    localStorage.setItem("cronbi-efor-theme", dark ? "light" : "dark");
  } catch {
    /* Tercih kaydı zorunlu değildir. */
  }
  document
    .querySelectorAll('[data-action="theme"]')
    .forEach((b) => (b.textContent = dark ? "Koyu tema" : "Açık tema"));
}
try {
  const theme = localStorage.getItem("cronbi-efor-theme");
  if (theme === "light" || theme === "dark")
    document.documentElement.dataset.theme = theme;
} catch {
  /* Özel tarayıcı depolaması kapalı olabilir. */
}
function modal(content: string) {
  dialogOpener =
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body
      ? document.activeElement
      : null;
  dialog.innerHTML = content;
  dialog.showModal();
  hydrateForms(dialog);
  const immutable = dialog.querySelector<HTMLInputElement>(
    'form[data-form="staff"] input[name="memberId"]',
  );
  if (immutable?.value) immutable.readOnly = true;
  [...dialog.querySelectorAll<HTMLElement>("input,button,select")]
    .find(
      (element) =>
        !element.matches(":disabled") && element.getClientRects().length > 0,
    )
    ?.focus();
}
function dismissModal() {
  closeControls();
  dialog.close();
  dialog.innerHTML = "";
  if (dialogOpener?.isConnected) dialogOpener.focus();
  else
    (
      main.querySelector<HTMLElement>('[data-action="new-title"]') ??
      main.querySelector<HTMLElement>('[data-action="new-staff"]') ??
      main.querySelector<HTMLElement>(".admin-nav [aria-current]")
    )?.focus();
}
function ask(content: string, confirmLabel = "Kaydet"): Promise<boolean> {
  if (document.querySelector("dialog.confirmation"))
    return Promise.resolve(false);
  const node = document.createElement("dialog");
  node.className = "modal confirmation";
  node.setAttribute("aria-labelledby", "confirm-title");
  node.innerHTML = `${content}<div class="actions"><button class="btn primary" data-answer="yes">${esc(confirmLabel)}</button><button class="btn" data-answer="no">Düzenlemeye dön</button></div>`;
  const previous = document.activeElement;
  document.body.append(node);
  node.showModal();
  return new Promise((resolve) => {
    const finish = (answer: boolean) => {
      node.close();
      node.remove();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
      resolve(answer);
    };
    node.addEventListener(
      "cancel",
      (event) => {
        event.preventDefault();
        finish(false);
      },
      { once: true },
    );
    node.addEventListener("click", (event) => {
      const choice = (event.target as Element).closest<HTMLElement>(
        "[data-answer]",
      );
      if (choice) finish(choice.dataset.answer === "yes");
    });
    node.querySelector<HTMLElement>('[data-answer="no"]')?.focus();
  });
}
async function mayLeave(): Promise<boolean> {
  return (
    !dirty() ||
    ask(
      '<h2 id="confirm-title">Kaydedilmemiş değişiklikler var</h2><p>Bu ekrandaki değişiklikleri bırakıp devam etmek istiyor musunuz?</p>',
      "Değişiklikleri bırak",
    )
  );
}
async function go(hash: string) {
  if (!(await mayLeave())) return;
  if (dialog.open) dismissModal();
  history.pushState(null, "", hash);
  lastHash = hash;
  await loadRoute();
}
function shell(content: string, isAdmin: boolean): void {
  closeControls();
  const dark =
    document.documentElement.dataset.theme === "dark" ||
    (!document.documentElement.dataset.theme &&
      matchMedia("(prefers-color-scheme: dark)").matches);
  main.className = "wrap";
  const phase =
    board?.phase ??
    (boot!.periods.find((p) => p.month === month)?.status === "closed"
      ? "final"
      : month < boot!.currentMonth
        ? "review"
        : "ongoing");
  const periodOptions = boot!.periods
    .map(
      (p) =>
        `<option value="${esc(p.month)}" ${p.month === month ? "selected" : ""}>${esc(monthName(p.month))}${p.status === "closed" ? " · Kesin" : ""}</option>`,
    )
    .join("");
  main.innerHTML = `<article class="doc"><header class="doc-head"><div><div class="eyebrow">CronBI · ${isAdmin ? "Yönetici" : "Ekip puantajı · Hak ediş dökümü"}</div><h1>${isAdmin ? "Dönem <span>yönetimi</span>" : `${esc(monthName(month).split(" ")[0])} <span>${esc(month.slice(0, 4))}</span>`}</h1><div class="tools"><label class="sr-only" for="board-month">Dönem</label><select id="board-month" data-month ${!periodOptions ? "disabled" : ""}>${periodOptions || "<option>Henüz dönem yok</option>"}</select>${isAdmin ? '<button class="btn" data-action="board">Çalışan panosu</button>' : `${board || legacy ? '<button class="btn" data-action="csv">Excel’e aktar</button>' : ""}${boot!.role === "admin" ? '<button class="btn" data-action="admin">Yönetim</button>' : ""}`}${isAdmin ? '<button class="btn" data-action="refresh-source">Plane’den güncelle</button>' : ""}<button class="btn" data-action="refresh">Görünümü yenile</button><button class="btn tema" data-action="theme">${dark ? "Açık tema" : "Koyu tema"}</button><button class="btn cikis" data-action="logout">Çıkış</button></div></div>${isAdmin ? "" : `<div class="stamp ${phase !== "final" ? "live" : ""}"><small>CronBI · Puantaj</small><b>${phase === "final" ? "Kesinleşti" : phase === "review" ? "Kontrol bekliyor" : "Ay devam ediyor"}</b><small>${phase === "final" ? "Döküm değişmez" : "Henüz kesinleşmedi"}</small></div>`}</header>${boot!.sourceStatus !== "success" ? `<div class="source-status" role="status">${boot!.sourceStatus === "running" ? "Yeni görev aktarımı sürüyor. Son başarılı kaydı görüntülüyorsunuz." : boot!.sourceStatus === "failed" ? "Son görev aktarımı başarısız. Görünen kayıt son başarılı aktarıma aittir." : "Görev kaynağı henüz hazır değil."} Son başarılı aktarım: ${esc(dateTime(boot!.sourceSyncedAt))}</div>` : ""}${
    isAdmin
      ? `<nav class="subnav admin-nav" aria-label="Yönetim bölümleri">${Object.entries(
          tabs,
        )
          .map(
            ([id, label]) =>
              `<button class="btn ${tab === id ? "active" : ""}" data-tab="${id}" ${tab === id ? 'aria-current="page"' : ""}>${label}</button>`,
          )
          .join("")}</nav>`
      : ""
  }<div id="content" ${isAdmin ? 'class="section-pad"' : ""}>${content}</div></article><p class="colophon">${isAdmin ? "Yönetici hesabı" : "Ortak ekip görünümü"} · Son başarılı görev aktarımı: ${esc(dateTime(boot!.sourceSyncedAt))} · Türkiye saati</p>`;
  hydrateForms(main);
}
function renderAdmin() {
  if (!admin) return;
  const content =
    tab === "fees"
      ? feeScopeNav(admin, scope) + feeForm(admin, scope, effectiveMonth)
      : tab === "staff"
        ? staffView(admin, effectiveMonth)
        : tab === "rules"
          ? rulesForm(admin, effectiveMonth)
          : tab === "close"
            ? closureView(admin, month, review, closing)
            : '<p role="status">Geçmiş yükleniyor…</p>';
  shell(content, true);
}
function loginView(message = "") {
  closeControls();
  boot = null;
  board = null;
  legacy = null;
  admin = null;
  review = null;
  closing = { status: "idle", message: "", selected: [], taskTab: "pending" };
  main.className = "giris";
  main.innerHTML = `<form class="doc" data-form="login"><div><div class="eyebrow">CronBI · Ekip puantajı</div><h1>Hak ediş<br><span>dökümü</span></h1></div><label for="username">Kullanıcı adı veya e-posta<input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="254"></label><label for="password">Şifre<input id="password" name="password" type="password" autocomplete="current-password" required maxlength="1024"></label><button class="primary">Giriş</button><p class="form-error hata" role="alert">${esc(message)}</p><p class="not">Ekip veya yönetici hesabınızla giriş yapın.</p></form>`;
  hydrateForms(main);
}
async function loadRoute() {
  closeControls();
  const id = ++loadingId;
  board = null;
  legacy = null;
  main.className = "wrap";
  main.innerHTML = '<p class="loading" role="status">Dönem yükleniyor…</p>';
  try {
    const session = await client.request<Bootstrap>("session");
    if (id !== loadingId) return;
    boot = session;
    const [path = "pano", query = ""] = location.hash.slice(1).split("?");
    const selected = new URLSearchParams(query).get("ay");
    month =
      boot.periods.find((p) => p.month === selected)?.month ??
      boot.periods.find((p) => p.month === boot!.currentMonth)?.month ??
      boot.periods.at(-1)?.month ??
      boot.currentMonth;
    effectiveMonth ||= nextMonth(boot.currentMonth);
    if (path.startsWith("yonetim")) {
      if (boot.role !== "admin") {
        shell(
          '<p class="section-pad alert">Yönetici ekranı için erişiminiz bulunmuyor.</p><button class="btn" data-action="board">Çalışan panosuna dön</button>',
          false,
        );
        return;
      }
      const requested = path.split("/")[1];
      tab =
        requested && Object.hasOwn(tabs, requested)
          ? (requested as AdminTab)
          : "fees";
      const s = await client.request<StoredState>("admin-state");
      if (id !== loadingId) return;
      admin = s;
      if (closingMonth !== month || tab === "close") {
        closingMonth = month;
        closing = {
          status: "idle",
          message: "",
          selected: [],
          taskTab: "pending",
        };
        review = null;
      }
      if (
        review &&
        (review.payload.month !== month || review.revision !== s.revision)
      ) {
        review = null;
        closing.status = "changed";
      }
      renderAdmin();
      if (tab === "audit") {
        const audit =
          await client.request<Parameters<typeof auditView>[0]>("audit");
        if (id === loadingId)
          document.querySelector("#content")!.innerHTML = auditView(audit);
      }
    } else if (!boot.periods.length) {
      shell(
        '<p class="bos-ay">Henüz bir dönem açılmamış. Yönetici dönem tanımını tamamladığında pano görüntülenebilir.</p>',
        false,
      );
    } else {
      const data = await client.request<
        Board | { format: "v1"; legacy: unknown }
      >("board", {
        month,
      });
      if (id !== loadingId) return;
      if ("format" in data) {
        legacy = validateLegacy(data.legacy);
        shell(legacyView(legacy, openPerson), false);
        return;
      }
      board = data;
      shell(boardView(data, openPerson), false);
    }
  } catch (error) {
    if (id !== loadingId) return;
    if (error instanceof ApiError && error.status === 401) {
      loginView(errorText(error));
      return;
    }
    if (boot)
      shell(
        `<div class="section-pad"><p class="alert" role="alert">${esc(errorText(error))}</p><button class="btn" data-action="refresh">Tekrar dene</button></div>`,
        location.hash.startsWith("#yonetim") && boot.role === "admin",
      );
    else {
      main.innerHTML = `<article class="doc section-pad"><h1>Bağlantı <span>kurulamadı</span></h1><p class="alert" role="alert">${esc(errorText(error))}</p><button class="btn" data-action="refresh">Tekrar dene</button><button class="btn" data-action="logout">Çıkış</button></article>`;
    }
  }
}
async function saveCommand(
  command: Record<string, unknown>,
  form?: HTMLFormElement,
) {
  if (!admin) throw new ApiError("forbidden", 403);
  const preview = await client.request<Preview>("preview-command", {
    revision: admin.revision,
    command,
  });
  if (!(await ask(previewHtml(preview)))) return;
  const saved = await client.request<{ id: string | null }>("command", {
    revision: preview.revision,
    command: preview.command,
  });
  if (command.type === "save_title_with_fees" && saved.id) {
    scope = `title:${saved.id}`;
    effectiveMonth = String(command.effectiveMonth);
  }
  if (form) form.dataset.dirty = "false";
  document
    .querySelectorAll<HTMLFormElement>("form[data-dirty]")
    .forEach((f) => (f.dataset.dirty = "false"));
  if (dialog.open) dismissModal();
  review = null;
  inform("Değişiklik kaydedildi.");
  await loadRoute();
}
function adoptClosingState(state: StoredState) {
  admin = state;
  review = null;
  closing = { status: "tasks", message: "", selected: [], taskTab: "pending" };
  if (boot)
    Object.assign(boot, {
      revision: state.revision,
      sourceStatus: state.sourceStatus,
      sourceSyncedAt: state.sourceSyncedAt,
    });
  renderAdmin();
}
async function prepareClose() {
  if (!admin) return;
  review = null;
  closing = {
    ...closing,
    status: "sync",
    message: "Plane görevleri ve dönem bilgileri kontrol ediliyor.",
  };
  renderAdmin();
  const deadline = Date.now() + 150000;
  try {
    for (;;) {
      try {
        const updated = await client.request<StoredState>("prepare-close", {
          month,
          revision: admin.revision,
          requestKey: crypto.randomUUID(),
        });
        adoptClosingState(updated);
        return;
      } catch (error) {
        if (
          !(error instanceof ApiError) ||
          !["import_running", "stale_revision"].includes(error.message) ||
          Date.now() >= deadline
        )
          throw error;
        closing.message = "Süren aktarımın tamamlanması bekleniyor.";
        renderAdmin();
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        admin = await client.request<StoredState>("admin-state");
      }
    }
  } catch (error) {
    closing.status = "idle";
    closing.message = errorText(error);
    try {
      admin = await client.request<StoredState>("admin-state");
    } catch {
      /* Son görünüm korunur. */
    }
    renderAdmin();
    throw error;
  }
}
function openSizing(keys: readonly string[]) {
  if (!admin?.planeSizingEnabled) return;
  const selected = closingTasks(admin, month).filter(
    (t) => keys.includes(t.key) && !t.exclusion?.enabled && !t.settled,
  );
  if (!selected.length || selected.length > 20)
    throw new FormValidationError(
      "Bir işlemde en fazla 20 görev boylandırılabilir.",
    );
  modalTaskKeys = selected.map((t) => t.key);
  modalSizeEdits = selected.map((t) => ({
    requestKey: crypto.randomUUID(),
    taskKey: t.key,
    size: t.size.size ?? "S",
    expectedLabels: t.labels,
  }));
  modal(taskSizingForm(selected));
}
function openExclusion(keys: readonly string[]) {
  modalTaskKeys = [...keys];
  if (modalTaskKeys.length) modal(taskExclusionForm(modalTaskKeys));
}
async function recoverClosing(error: unknown) {
  review = null;
  closing.status = "changed";
  closing.message = errorText(error);
  try {
    admin = await client.request<StoredState>("admin-state");
  } catch {
    /* Hata mesajı ve son görünüm korunur. */
  }
  renderAdmin();
}
function commandFrom(form: HTMLFormElement): Record<string, unknown> {
  const data = new FormData(form),
    read = (name: string) => String(data.get(name) ?? "");
  const kind = form.dataset.form;
  const decimalValue = (name: string) => {
    try {
      return decimalInput(read(name));
    } catch {
      const field = form.elements.namedItem(name) as HTMLInputElement;
      field.setAttribute("aria-invalid", "true");
      field.focus();
      throw new FormValidationError(
        "Tutarı örneğin 1.250,50 veya 1250.50 biçiminde, en fazla iki ondalık basamakla girin.",
      );
    }
  };
  if (kind === "fees") {
    const scopeValue = form.dataset.scope!;
    const separator = scopeValue.indexOf(":");
    const scopeKind =
      separator < 0 ? scopeValue : scopeValue.slice(0, separator);
    const ref = separator < 0 ? undefined : scopeValue.slice(separator + 1);
    const values: Record<string, string> = {};
    for (const key of ["hourlyRate", "fixedFee", "vatPercent"])
      if (scopeKind !== "personal" || data.has(`override-${key}`))
        values[key] = decimalValue(key);
    if (values.fixedFee !== undefined)
      values.fixedFeeMode = read("fixedFeeMode");
    return scopeKind === "title" || scopeValue === "new"
      ? {
          type: "save_title_with_fees",
          id: ref ?? (form.dataset.recordId ||= crypto.randomUUID()),
          name: read("name"),
          effectiveMonth: read("effectiveMonth"),
          values,
        }
      : {
          type: "save_parameter",
          scope: scopeKind,
          ...(ref ? { scopeRef: ref } : {}),
          effectiveMonth: read("effectiveMonth"),
          values,
        };
  }
  if (kind === "rules")
    return {
      type: "save_parameter",
      scope: "rules",
      effectiveMonth: read("effectiveMonth"),
      values: Object.fromEntries(
        ["targetHours", "lowerTolerancePercent", "upperTolerancePercent"].map(
          (key) => [key, decimalValue(key)],
        ),
      ),
    };
  if (kind === "assign")
    return {
      type: "assign_titles",
      memberIds: [
        ...document.querySelectorAll<HTMLInputElement>(
          'input[name="staff-selected"]:checked',
        ),
      ].map((i) => i.value),
      titleId: read("titleId") || null,
      effectiveMonth: read("effectiveMonth"),
    };
  if (kind === "staff")
    return {
      type: "save_staff",
      memberId: read("memberId"),
      displayName: read("displayName"),
      activeFrom: read("activeFrom"),
      inactiveFrom: read("inactiveFrom") || null,
      excluded: data.has("excluded"),
    };
  if (kind === "adjustment")
    return {
      type: "save_adjustment",
      id: (form.dataset.id ||= crypto.randomUUID()),
      memberId: read("memberId"),
      sourceMonth: read("sourceMonth"),
      targetMonth: read("targetMonth"),
      amountNet: decimalValue("amountNet"),
      direction: read("direction"),
      reason: read("reason"),
      agreed: data.has("agreed"),
    };
  if (kind === "period") return { type: "open_period", month: read("month") };
  throw new Error("invalid_form");
}
async function handleForm(form: HTMLFormElement) {
  if (mutationBusy || form.dataset.busy === "true" || !validateForm(form))
    return;
  mutationBusy = true;
  const errorNode = form.querySelector<HTMLElement>(".form-error")!;
  errorNode.textContent = "";
  const controls = [
    ...form.querySelectorAll<
      | HTMLInputElement
      | HTMLButtonElement
      | HTMLSelectElement
      | HTMLTextAreaElement
    >("input,button,select,textarea"),
  ];
  const disabled = controls.map((c) => c.disabled);
  form.dataset.busy = "true";
  form.setAttribute("aria-busy", "true");
  try {
    if (form.dataset.form === "login") {
      const data = new FormData(form);
      const body = {
        username: String(data.get("username")),
        password: String(data.get("password")),
      };
      controls.forEach((c) => (c.disabled = true));
      (form.elements.namedItem("password") as HTMLInputElement).value = "";
      const session = await client.request<{
        access_token: string;
        refresh_token: string;
      }>("login", body, true);
      const { error } = await client.supabase.auth.setSession(session);
      if (error) throw new ApiError("unauthorized", 401);
      await loadRoute();
      return;
    }
    if (form.dataset.form === "task-sizing") {
      if (!admin) throw new ApiError("forbidden", 403);
      const data = new FormData(form);
      const edits = modalSizeEdits.map((edit) => ({
        ...edit,
        size: String(data.get(`size:${edit.taskKey}`)) as SizeEdit["size"],
      }));
      controls.forEach((c) => (c.disabled = true));
      closing.status = "sync";
      closing.message =
        "Boylandırmalar kaydediliyor; görevler otomatik güncellenecek.";
      renderAdmin();
      try {
        const result = await client.request<StoredState>("size-tasks", {
          month,
          revision: admin.revision,
          edits,
        });
        form.dataset.dirty = "false";
        dismissModal();
        adoptClosingState(result);
        inform("Boylandırmalar kaydedildi. Görevler güncellendi.");
      } catch (error) {
        await recoverClosing(error);
        throw error;
      }
      return;
    }
    if (form.dataset.form === "task-exclusion") {
      if (!admin) throw new ApiError("forbidden", 403);
      const data = new FormData(form),
        reason = String(data.get("exclusionReason")),
        note = String(data.get("exclusionNote") ?? "").trim();
      if (reason === "Diğer" && !note)
        throw new FormValidationError("Dışlama gerekçesini açıklayın.");
      controls.forEach((c) => (c.disabled = true));
      await client.request("task-exclusions", {
        month,
        revision: admin.revision,
        taskKeys: modalTaskKeys,
        reason: reason + (note ? ` · ${note}` : ""),
        enabled: true,
      });
      form.dataset.dirty = "false";
      dismissModal();
      adoptClosingState(await client.request<StoredState>("admin-state"));
      inform("Dışlama kararı kaydedildi.");
      return;
    }
    if (form.dataset.form === "finalize") {
      if (!review) throw new ApiError("invalid_review", 409);
      controls.forEach((c) => (c.disabled = true));
      if (
        !(await ask(
          `<h2 id="confirm-title">${esc(monthName(month))} kesinleşsin mi?</h2><p>Kontrol edilen görevler ve tutarlar kaydedilip dönem kilitlenecek. Bu dönem yeniden düzenlenemez.</p>`,
          "Ayı kesinleştir",
        ))
      )
        return;
      await client.request("finalize", {
        reviewId: review.reviewId,
        revision: review.revision,
        requestKey: finalizeKey,
        meetingConfirmed: true,
      });
      review = null;
      inform("Dönem kesinleşti.");
      await go(`#pano?ay=${encodeURIComponent(month)}`);
      return;
    }
    const command = commandFrom(form);
    controls.forEach((c) => (c.disabled = true));
    await saveCommand(command, form);
  } catch (error) {
    errorNode.textContent = errorText(error);
    if (
      error instanceof ApiError &&
      ["stale_revision", "invalid_review", "close_not_prepared"].includes(
        error.message,
      ) &&
      admin
    ) {
      try {
        admin = await client.request<StoredState>("admin-state");
        review = null;
        closing.status = "changed";
        if (form.dataset.form === "finalize") renderAdmin();
      } catch {
        /* Girdi korunur; tekrar giriş/bağlantı gerekebilir. */
      }
    }
  } finally {
    mutationBusy = false;
    controls.forEach((c, i) => (c.disabled = disabled[i]!));
    delete form.dataset.busy;
    form.removeAttribute("aria-busy");
    if (
      form.isConnected &&
      (document.activeElement === document.body ||
        document.activeElement === dialog)
    )
      form
        .querySelector<HTMLElement>('button[type="submit"],button.primary')
        ?.focus();
  }
}
function hydrateForms(root: ParentNode) {
  hydrateControls(root, () => mutationBusy);
  root.querySelectorAll<HTMLFormElement>("form").forEach((form) => {
    form.noValidate = true;
    updateLiveValues(form);
  });
}
function updateLiveValues(form: HTMLFormElement) {
  syncControls(form);
  const read = (name: string) =>
    (
      form.elements.namedItem(name) as
        | HTMLInputElement
        | HTMLSelectElement
        | null
    )?.value ?? "";
  if (form.dataset.form === "fees") {
    const out = form.querySelector<HTMLElement>("[data-price-total]")!;
    try {
      const amount = parseMoneyInput(read("fixedFee")),
        vat = parseMoneyInput(read("vatPercent"));
      const net =
        read("fixedFeeMode") === "gross"
          ? divideRounded(amount * 10000n, 10000n + vat)
          : amount;
      const gross = net + divideRounded(net * vat, 10000n);
      out.textContent = `Sabit bedel: ${money(String(net))} + KDV = ${money(String(gross))}${read("fixedFeeMode") === "gross" && gross !== amount ? ". Kuruş dönüşüm farkı var; tutarı kontrol edin." : ""}`;
    } catch {
      out.textContent = "Sabit bedel ve KDV oranını geçerli biçimde girin.";
    }
  }
  if (form.dataset.form === "rules") {
    const out = form.querySelector<HTMLElement>("[data-rule-bounds]")!;
    try {
      const target = parseMoneyInput(read("targetHours")),
        low = parseMoneyInput(read("lowerTolerancePercent")),
        high = parseMoneyInput(read("upperTolerancePercent"));
      if (!target || low > 10000n) throw new Error("invalid_bounds");
      out.textContent = `Sabit bedel aralığı: ${units(String(divideRounded(target * (10000n - low), 10000n)))}–${units(String(divideRounded(target * (10000n + high), 10000n)))} saat. Sınırlar dahildir.`;
    } catch {
      out.textContent = "Hedefi ve toleransları kontrol edin.";
    }
  }
}
function exportBoard() {
  if (!board && !legacy) return;
  const rows: unknown[][] = legacy
    ? [
        ["Dönem", "Durum", "Çalışan", "Gün", "Hedef iş günü", "Birim"],
        ...Object.values(legacy.kisiler).map((p) => [
          legacy!.ay,
          "Kesin · V1",
          p.isim,
          p.efor.replace(".", ","),
          legacy!.is_gunu,
          "Gün (8 saat)",
        ]),
      ]
    : [
        [
          "Dönem",
          "Durum",
          "Çalışan",
          "Saat",
          "Hedef saat",
          "Efor farkı KDV hariç",
          "Toplam KDV hariç",
          "Toplam KDV dahil",
        ],
      ];
  for (const p of board?.people ?? []) {
    const i = p.invoice;
    rows.push([
      board!.month,
      board!.phase === "final"
        ? "Kesin"
        : board!.phase === "review"
          ? "Kontrol bekliyor"
          : "Ay devam ediyor",
      p.displayName,
      units(i.hoursUnits),
      units(i.targetHourUnits),
      "effortDifferenceCents" in i
        ? money(i.effortDifferenceCents)
        : "Henüz kesinleşmedi",
      "totalNetCents" in i ? money(i.totalNetCents) : "Henüz kesinleşmedi",
      "totalGrossCents" in i ? money(i.totalGrossCents) : "Henüz kesinleşmedi",
    ]);
  }
  const url = URL.createObjectURL(
    new Blob([csv(rows)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `cronbi-efor-${board?.month ?? legacy!.ay}.csv`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
document.addEventListener("submit", (event) => {
  const form = event.target;
  if (form instanceof HTMLFormElement && form.dataset.form) {
    event.preventDefault();
    void handleForm(form);
  }
});
document.addEventListener("input", (event) => {
  const input = event.target as HTMLElement,
    form = input.closest<HTMLFormElement>("form");
  if (
    input instanceof HTMLInputElement &&
    input.hasAttribute("data-closing-search")
  ) {
    if (mutationBusy) return;
    const cursor = input.selectionStart;
    closing.taskQuery = input.value;
    closing.selected = [];
    renderAdmin();
    const search = main.querySelector<HTMLInputElement>(
      "[data-closing-search]",
    );
    search?.focus();
    if (cursor !== null) search?.setSelectionRange(cursor, cursor);
    return;
  }
  if (input instanceof HTMLInputElement) {
    input.setCustomValidity("");
    input.removeAttribute("aria-invalid");
  }
  if (
    form &&
    form.dataset.dirty !== undefined &&
    input.getAttribute("name") !== "effectiveMonth"
  )
    form.dataset.dirty = "true";
  if (form) updateLiveValues(form);
});
document.addEventListener("change", async (event) => {
  const target = event.target;
  if (
    !(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)
  )
    return;
  if (mutationBusy) {
    if (target.hasAttribute("data-month")) target.value = month;
    renderAdminSelection();
    return;
  }
  if (
    target.hasAttribute("data-closing-select") ||
    target.hasAttribute("data-closing-all")
  ) {
    if (!admin || !(target instanceof HTMLInputElement)) return;
    const selected = new Set(closing.selected);
    if (target.hasAttribute("data-closing-all")) {
      const pending = filterClosingTasks(
        closingTasks(admin, month).filter(
          (t) => t.reasons.length && !t.exclusion?.enabled && !t.settled,
        ),
        closing.taskQuery,
      );
      pending.forEach((t) =>
        target.checked ? selected.add(t.key) : selected.delete(t.key),
      );
    } else if (target.checked) selected.add(target.dataset.closingSelect!);
    else selected.delete(target.dataset.closingSelect!);
    closing.selected = [...selected];
    const key = target.dataset.closingSelect;
    renderAdmin();
    [
      ...main.querySelectorAll<HTMLInputElement>(
        "[data-closing-select],[data-closing-all]",
      ),
    ]
      .find((e) =>
        key
          ? e.dataset.closingSelect === key
          : e.hasAttribute("data-closing-all"),
      )
      ?.focus();
    return;
  }
  if (target.name === "exclusionReason") {
    const note = target
      .closest("form")
      ?.querySelector<HTMLTextAreaElement>('[name="exclusionNote"]');
    if (note) note.required = target.value === "Diğer";
  }
  if (target.hasAttribute("data-month")) {
    const view = location.hash.startsWith("#yonetim")
      ? `yonetim/${tab}`
      : "pano";
    const selected = target.value;
    target.value = month;
    await go(`#${view}?ay=${encodeURIComponent(selected)}`);
    syncControls(main);
    main.querySelector<HTMLElement>("#board-month")?.focus();
  }
  if (target.dataset.scopeSelect && target.value) {
    const wanted = `${target.dataset.scopeSelect}:${target.value}` as Scope;
    if (await mayLeave()) {
      scope = wanted;
      renderAdmin();
      main
        .querySelector<HTMLElement>(
          `.scope-nav [aria-label="${target.dataset.scopeSelect === "title" ? "Title" : "Kişi"}"]`,
        )
        ?.focus();
    } else renderAdminSelection();
  }
  if (target.name === "staff-selected")
    document.querySelector<HTMLFormElement>(
      'form[data-form="assign"]',
    )!.dataset.dirty = "true";
  const form = target.closest<HTMLFormElement>("form");
  if (!form) return;
  if (
    target.name === "effectiveMonth" &&
    (form.dataset.form === "fees" || form.dataset.form === "rules") &&
    !dialog.contains(form)
  ) {
    try {
      validateMonth(target.value);
      if (await mayLeave()) {
        effectiveMonth = target.value;
        renderAdmin();
        document.getElementById(target.id.replace(/-source$/, ""))?.focus();
      } else target.value = effectiveMonth;
    } catch {
      target.value = effectiveMonth;
      syncControls(form);
      inform("Geçerli bir ay seçin.");
    }
  }
  if (target.dataset.override && admin) {
    const field = form.elements.namedItem(
      target.dataset.override,
    ) as HTMLInputElement;
    field.disabled = !(target as HTMLInputElement).checked;
    const mode = form.elements.namedItem("fixedFeeMode") as HTMLSelectElement;
    if (target.dataset.override === "fixedFee") mode.disabled = field.disabled;
    if (field.disabled) {
      try {
        const member = form.dataset.scope!.slice("personal:".length),
          config = configurationFromState(admin);
        const inherited = resolveParameters(
          {
            ...config,
            personal: config.personal.filter((p) => p.memberId !== member),
          },
          member,
          effectiveMonth,
        ).parameters;
        const key = target.dataset.override as
          | "hourlyRate"
          | "fixedFee"
          | "vatPercent";
        field.value =
          key === "vatPercent"
            ? units(String(parseDecimal(inherited[key])))
            : moneyInput(String(parseDecimal(inherited[key])));
        if (key === "fixedFee") mode.value = inherited.fixedFeeMode;
      } catch {
        /* İlk kurulum eksikse sunucu önizlemesi açık hata verir. */
      }
    }
  }
  updateLiveValues(form);
});
function renderAdminSelection() {
  queueMicrotask(() => syncControls(main));
  document
    .querySelectorAll<HTMLSelectElement>("[data-scope-select]")
    .forEach(
      (select) =>
        (select.value = scope.startsWith(`${select.dataset.scopeSelect}:`)
          ? scope.slice(scope.indexOf(":") + 1)
          : ""),
    );
}
document.addEventListener("focusout", (event) => {
  if (
    !(event.target instanceof HTMLInputElement) ||
    !event.target.hasAttribute("data-money") ||
    !event.target.value
  )
    return;
  try {
    const parsed = parseMoneyInput(event.target.value);
    event.target.value =
      event.target.name.includes("Percent") ||
      event.target.name === "targetHours"
        ? units(String(parsed))
        : moneyInput(String(parsed));
    event.target.removeAttribute("aria-invalid");
  } catch {
    event.target.setAttribute("aria-invalid", "true");
  }
});
document.addEventListener("click", async (event) => {
  const button = (event.target as Element).closest<HTMLElement>("button");
  if (!button || (button as HTMLButtonElement).disabled) return;
  if (mutationBusy && !button.closest(".confirmation")) {
    event.preventDefault();
    return;
  }
  try {
    if (button.dataset.closingTab) {
      closing.taskTab = button.dataset.closingTab as ClosingWorkflow["taskTab"];
      closing.selected = [];
      closing.taskQuery = "";
      renderAdmin();
      return;
    }
    if (button.dataset.taskSize) {
      openSizing([button.dataset.taskSize]);
      return;
    }
    if (button.dataset.taskExclude) {
      openExclusion([button.dataset.taskExclude]);
      return;
    }
    if (button.dataset.taskRestore && admin) {
      mutationBusy = true;
      try {
        if (
          !(await ask(
            '<h2 id="confirm-title">Dışlama geri alınsın mı?</h2><p>Görev yeniden dönem ve ödeme geçmişi kontrollerinden geçer. Kesinleşmiş dökümler değişmez.</p>',
            "Dışlamayı geri al",
          ))
        )
          return;
        await client.request("task-exclusions", {
          month,
          revision: admin.revision,
          taskKeys: [button.dataset.taskRestore],
          reason: "Yönetici dışlama kararını geri aldı.",
          enabled: false,
        });
        adoptClosingState(await client.request<StoredState>("admin-state"));
      } catch (error) {
        await recoverClosing(error);
        throw error;
      } finally {
        mutationBusy = false;
      }
      return;
    }
    if (
      (button.dataset.reconcileSizing || button.dataset.acceptSizing) &&
      admin
    ) {
      const op = admin.sizingOperations?.find(
        (o) =>
          o.request_key ===
          (button.dataset.reconcileSizing ?? button.dataset.acceptSizing),
      );
      if (!op) return;
      if (op.month !== month) {
        await go(`#yonetim/close?ay=${op.month}`);
        return;
      }
      mutationBusy = true;
      try {
        if (
          button.dataset.acceptSizing &&
          !(await ask(
            '<h2 id="confirm-title">Güncel Plane kaydı esas alınsın mı?</h2><p>Bekleyen yazma isteği tekrar gönderilmez. Plane üzerindeki mevcut kayıt alınır; boylandırma ve tutarlar yeniden incelenir.</p>',
            "Güncel kaydı al",
          ))
        )
          return;
        closing.status = "sync";
        closing.message = "Boylandırma işlemi doğrulanıyor.";
        renderAdmin();
        adoptClosingState(
          await client.request<StoredState>("size-tasks", {
            month,
            revision: admin.revision,
            acceptCurrent: Boolean(button.dataset.acceptSizing),
            edits: [
              {
                requestKey: op.request_key,
                taskKey: op.task_key,
                size: op.size,
                expectedLabels: op.expected_labels,
              },
            ],
          }),
        );
      } catch (error) {
        await recoverClosing(error);
        throw error;
      } finally {
        mutationBusy = false;
      }
      return;
    }
    if (button.dataset.tab)
      await go(
        `#yonetim/${button.dataset.tab}?ay=${encodeURIComponent(month)}`,
      );
    if (button.dataset.scope && (await mayLeave())) {
      scope = button.dataset.scope as Scope;
      renderAdmin();
    }
    if (button.dataset.person && (board || legacy)) {
      openPerson =
        openPerson === button.dataset.person ? null : button.dataset.person;
      const activeIndex = board
        ? board.people.findIndex((p) => p.memberId === button.dataset.person)
        : Object.keys(legacy!.kisiler).indexOf(button.dataset.person);
      shell(
        board ? boardView(board, openPerson) : legacyView(legacy!, openPerson),
        false,
      );
      document
        .querySelectorAll<HTMLElement>("[data-person]")
        [activeIndex]?.focus();
    }
    if (button.dataset.editStaff && admin && (await mayLeave())) {
      renderAdmin();
      modal(staffForm(admin.staff[Number(button.dataset.editStaff)]));
    }
    if (button.dataset.editAdjustment && admin && (await mayLeave()))
      modal(
        adjustmentForm(
          admin,
          month,
          "",
          admin.adjustments.find((a) => a.id === button.dataset.editAdjustment),
        ),
      );
    if (button.dataset.adjustPerson && admin && (await mayLeave()))
      modal(adjustmentForm(admin, month, button.dataset.adjustPerson));
    if (button.dataset.deleteAdjustment) {
      mutationBusy = true;
      try {
        await saveCommand({
          type: "delete_adjustment",
          id: button.dataset.deleteAdjustment,
        });
      } finally {
        mutationBusy = false;
      }
    }
    switch (button.dataset.action) {
      case "prepare-close":
        if (!admin || !(await mayLeave())) break;
        mutationBusy = true;
        try {
          await prepareClose();
        } finally {
          mutationBusy = false;
        }
        break;
      case "closing-tasks":
        review = null;
        closing.status = "tasks";
        renderAdmin();
        break;
      case "closing-size-selected":
        openSizing(closing.selected);
        break;
      case "closing-exclude-selected":
        openExclusion(closing.selected);
        break;
      case "theme":
        themeToggle();
        break;
      case "csv":
        exportBoard();
        break;
      case "board":
        await go(`#pano?ay=${encodeURIComponent(month)}`);
        break;
      case "admin":
        await go(`#yonetim/fees?ay=${encodeURIComponent(month)}`);
        break;
      case "refresh-source": {
        if (boot?.role !== "admin" || !(await mayLeave())) break;
        mutationBusy = true;
        (button as HTMLButtonElement).disabled = true;
        inform("Plane görevleri alınıyor. İşlem tamamlanana kadar bekleyin.");
        try {
          await client.request("refresh-source", {
            requestKey: crypto.randomUUID(),
          });
          review = null;
          inform("Plane görevleri güncellendi.");
        } catch (error) {
          inform(errorText(error));
        } finally {
          mutationBusy = false;
          await loadRoute();
        }
        break;
      }
      case "refresh":
        if (await mayLeave()) await loadRoute();
        break;
      case "logout":
        if (await mayLeave()) {
          const { error } = await client.supabase.auth.signOut({
            scope: "local",
          });
          if (error) throw new ApiError("logout_failed", 503);
          if (dialog.open) dismissModal();
          loadingId++;
          effectiveMonth = "";
          loginView();
        }
        break;
      case "new-title":
        if (admin && (await mayLeave())) {
          renderAdmin();
          modal(
            `<h2 id="dialog-title">Title oluştur</h2>${feeForm(admin, "new", effectiveMonth, true)}`,
          );
        }
        break;
      case "new-staff":
        if (await mayLeave()) {
          renderAdmin();
          modal(staffForm());
        }
        break;
      case "new-adjustment":
        if (admin) modal(adjustmentForm(admin, month));
        break;
      case "close-dialog":
        if (await mayLeave()) dismissModal();
        break;
      case "review": {
        if (!admin) break;
        (button as HTMLButtonElement).disabled = true;
        mutationBusy = true;
        try {
          review = await client.request("review", {
            month,
            revision: admin.revision,
          });
          finalizeKey = crypto.randomUUID();
          closing.status = "review";
          renderAdmin();
        } catch (error) {
          await recoverClosing(error);
          throw error;
        } finally {
          mutationBusy = false;
          (button as HTMLButtonElement).disabled = false;
        }
        break;
      }
    }
  } catch (error) {
    inform(errorText(error));
  }
});
dialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  if (mutationBusy) {
    inform("İşlem tamamlanana kadar bekleyin.");
    return;
  }
  void mayLeave().then((leave) => {
    if (leave) dismissModal();
  });
});
window.addEventListener("beforeunload", (event) => {
  if (dirty() || mutationBusy) {
    event.preventDefault();
    event.returnValue = "";
  }
});
window.addEventListener("hashchange", async () => {
  if (mutationBusy) {
    history.replaceState(null, "", lastHash);
    return;
  }
  if (!(await mayLeave())) {
    history.replaceState(null, "", lastHash);
    return;
  }
  lastHash = location.hash;
  if (dialog.open) dismissModal();
  await loadRoute();
});
try {
  client = clients();
  client.supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") {
      loadingId++;
      if (dialog.open) dismissModal();
      loginView("Oturum kapandı. Yeniden giriş yapabilirsiniz.");
    }
  });
  const { data } = await client.supabase.auth.getSession();
  if (data.session) await loadRoute();
  else loginView();
} catch {
  main.className = "wrap";
  main.innerHTML =
    '<article class="doc section-pad"><div class="eyebrow">CronBI</div><h1>Pano <span>hazırlanıyor</span></h1><p role="alert">Bağlantı ayarları henüz hazır değil. Kurulum tamamlandığında giriş ekranı açılacak.</p></article>';
}
