import { monthName } from "./format.ts";

type Source = HTMLSelectElement | HTMLInputElement;
type Control = {
  source: Source;
  wrapper: HTMLElement;
  button: HTMLButtonElement;
  caption: HTMLElement;
  label: string;
  sync: () => void;
};
const controls = new WeakMap<Source, Control>();
let counter = 0;
let popup: { panel: HTMLElement; control: Control } | null = null;
let locked = () => false;
const months = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];
const arrow =
  '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function closeControls(restoreFocus = false) {
  if (!popup) return;
  const current = popup;
  popup = null;
  current.panel.hidden = true;
  current.panel.replaceChildren();
  current.control.button.setAttribute("aria-expanded", "false");
  if (restoreFocus && current.control.button.isConnected)
    current.control.button.focus({ preventScroll: true });
}
function labelText(source: Source): string {
  if (source.getAttribute("aria-label"))
    return source.getAttribute("aria-label")!;
  const label = source.labels?.[0];
  if (!label) return "Seçim";
  const copy = label.cloneNode(true) as HTMLElement;
  copy
    .querySelectorAll(
      "select,input,button,textarea,.money-format,.control-popup",
    )
    .forEach((element) => element.remove());
  return copy.textContent?.trim() || "Seçim";
}
function choose(control: Control, value: string) {
  if (locked() || control.source.matches(":disabled")) return;
  const changed = control.source.value !== value;
  control.source.value = value;
  control.sync();
  closeControls(true);
  if (changed) {
    control.source.dispatchEvent(new Event("input", { bubbles: true }));
    control.source.dispatchEvent(new Event("change", { bubbles: true }));
  }
}
function place(panel: HTMLElement, control: Control) {
  const rect = control.button.getBoundingClientRect();
  const width = Math.min(Math.max(rect.width, 264), innerWidth - 24);
  const below = innerHeight - rect.bottom - 12,
    above = rect.top - 12;
  const down = below >= Math.min(panel.scrollHeight, 280) || below >= above;
  panel.style.width = `${width}px`;
  panel.style.maxHeight = `${Math.max(120, Math.min(360, down ? below : above))}px`;
  panel.style.left = `${Math.max(12, Math.min(rect.left, innerWidth - width - 12))}px`;
  panel.style.top = down ? `${rect.bottom + 6}px` : "auto";
  panel.style.bottom = down ? "auto" : `${innerHeight - rect.top + 6}px`;
}
function panelFor(control: Control, role: "listbox" | "dialog"): HTMLElement {
  closeControls();
  control.wrapper.querySelector(".control-popup")?.remove();
  const panel = document.createElement("div");
  panel.className = "control-popup";
  panel.id = control.button.getAttribute("aria-controls")!;
  panel.setAttribute("role", role);
  panel.setAttribute("aria-label", control.label);
  control.wrapper.append(panel);
  control.button.setAttribute("aria-expanded", "true");
  popup = { panel, control };
  return panel;
}
function openSelect(
  control: Control,
  start: "selected" | "first" | "last" = "selected",
) {
  const source = control.source as HTMLSelectElement;
  const panel = panelFor(control, "listbox");
  const options = [...source.options].filter(
    (option) =>
      !option.disabled &&
      !(source.hasAttribute("data-scope-select") && option.value === ""),
  );
  if (!options.length) {
    const empty = document.createElement("p");
    empty.className = "empty-options";
    empty.textContent = "Henüz seçenek yok.";
    panel.append(empty);
  }
  options.forEach((option) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "control-option";
    button.tabIndex = -1;
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", String(option.selected));
    button.textContent = option.text;
    button.addEventListener("click", (event) => {
      event.preventDefault();
      choose(control, option.value);
    });
    panel.append(button);
  });
  const buttons = [
    ...panel.querySelectorAll<HTMLButtonElement>('[role="option"]'),
  ];
  const focusAt = (index: number) => {
    const target = buttons[(index + buttons.length) % buttons.length];
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  };
  panel.addEventListener("keydown", (event) => {
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      focusAt(
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? buttons.length - 1
            : index + (event.key === "ArrowDown" ? 1 : -1),
      );
    } else if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      event.key !== " "
    ) {
      const found = options.findIndex(
        (o, i) =>
          i > index &&
          o.text
            .toLocaleLowerCase("tr")
            .startsWith(event.key.toLocaleLowerCase("tr")),
      );
      const fallback = options.findIndex((o) =>
        o.text
          .toLocaleLowerCase("tr")
          .startsWith(event.key.toLocaleLowerCase("tr")),
      );
      if (found >= 0 || fallback >= 0) {
        event.preventDefault();
        focusAt(found >= 0 ? found : fallback);
      }
    }
  });
  place(panel, control);
  const index =
    start === "first"
      ? 0
      : start === "last"
        ? buttons.length - 1
        : Math.max(
            0,
            options.findIndex((o) => o.selected),
          );
  focusAt(index);
}
function openMonth(control: Control) {
  const source = control.source as HTMLInputElement;
  const panel = panelFor(control, "dialog");
  const minimum = source.min || "1900-01",
    maximum = source.max || "9999-12";
  let year = source.value
    ? Number(source.value.slice(0, 4))
    : new Date().getFullYear();
  year = Math.max(
    Number(minimum.slice(0, 4)),
    Math.min(Number(maximum.slice(0, 4)), year),
  );
  const draw = (focusYear = false) => {
    panel.replaceChildren();
    const heading = document.createElement("div");
    heading.className = "month-heading";
    const previous = document.createElement("button"),
      next = document.createElement("button"),
      input = document.createElement("input");
    previous.type = next.type = "button";
    previous.className = next.className = "year-step";
    previous.textContent = "‹";
    next.textContent = "›";
    previous.setAttribute("aria-label", "Önceki yıl");
    next.setAttribute("aria-label", "Sonraki yıl");
    previous.disabled = year <= Number(minimum.slice(0, 4));
    next.disabled = year >= Number(maximum.slice(0, 4));
    input.type = "text";
    input.inputMode = "numeric";
    input.maxLength = 4;
    input.value = String(year);
    input.setAttribute("aria-label", "Yıl");
    heading.append(previous, input, next);
    panel.append(heading);
    const grid = document.createElement("div");
    grid.className = "month-grid";
    months.forEach((name, i) => {
      const value = `${String(year).padStart(4, "0")}-${String(i + 1).padStart(2, "0")}`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "month-option";
      button.textContent = name;
      button.setAttribute("aria-pressed", String(value === source.value));
      button.disabled = value < minimum || value > maximum;
      button.addEventListener("click", (event) => {
        event.preventDefault();
        choose(control, value);
      });
      grid.append(button);
    });
    panel.append(grid);
    grid.addEventListener("keydown", (event) => {
      const steps: Record<string, number> = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -3,
        ArrowDown: 3,
      };
      if (!Object.hasOwn(steps, event.key)) return;
      event.preventDefault();
      const buttons = [...grid.querySelectorAll<HTMLButtonElement>("button")];
      let index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      for (let tries = 0; tries < buttons.length; tries++) {
        index = (index + steps[event.key]! + buttons.length) % buttons.length;
        if (!buttons[index]!.disabled) {
          buttons[index]!.focus({ preventScroll: true });
          break;
        }
      }
    });
    const updateYear = () => {
      if (
        !/^\d{4}$/.test(input.value) ||
        Number(input.value) < Number(minimum.slice(0, 4)) ||
        Number(input.value) > Number(maximum.slice(0, 4))
      ) {
        input.setAttribute("aria-invalid", "true");
        grid
          .querySelectorAll<HTMLButtonElement>("button")
          .forEach((button) => (button.disabled = true));
        let error = panel.querySelector<HTMLElement>(".year-error");
        if (!error) {
          error = document.createElement("p");
          error.className = "year-error form-error";
          error.setAttribute("role", "alert");
          panel.append(error);
        }
        error.textContent = `Yılı ${minimum.slice(0, 4)}–${maximum.slice(0, 4)} arasında dört rakamla girin.`;
        place(panel, control);
        return;
      }
      year = Number(input.value);
      draw(true);
    };
    input.addEventListener("input", (event) => event.stopPropagation());
    input.addEventListener("change", (event) => {
      event.stopPropagation();
      updateYear();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        updateYear();
      }
    });
    previous.addEventListener("click", () => {
      year--;
      draw();
    });
    next.addEventListener("click", () => {
      year++;
      draw();
    });
    if (!source.required) {
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "clear-month";
      clear.textContent = "Ay seçimini kaldır";
      clear.addEventListener("click", () => choose(control, ""));
      panel.append(clear);
    }
    place(panel, control);
    if (focusYear) input.focus({ preventScroll: true });
  };
  draw();
  const focused =
    panel.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]:not(:disabled)',
    ) ?? panel.querySelector<HTMLButtonElement>(".month-option:not(:disabled)");
  focused?.focus({ preventScroll: true });
  focused?.scrollIntoView({ block: "nearest" });
}
export function hydrateControls(root: ParentNode, isLocked: () => boolean) {
  locked = isLocked;
  root
    .querySelectorAll<
      HTMLSelectElement | HTMLInputElement
    >('select,input[type="month"]')
    .forEach((source) => {
      if (controls.has(source)) return;
      const isMonth = source instanceof HTMLInputElement;
      const label = labelText(source),
        labels = [...(source.labels ?? [])];
      const id = source.id || `choice-${++counter}`;
      const wrapper = document.createElement("div");
      wrapper.className = "select-control";
      const button = document.createElement("button"),
        caption = document.createElement("span");
      button.type = "button";
      button.className = "choice-button";
      button.id = id;
      button.setAttribute("role", "combobox");
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-haspopup", isMonth ? "dialog" : "listbox");
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-controls", `${id}-options`);
      caption.className = "choice-caption";
      caption.id = `${id}-value`;
      const hint = source.getAttribute("aria-describedby");
      button.setAttribute(
        "aria-describedby",
        `${hint ? hint + " " : ""}${caption.id}`,
      );
      button.innerHTML = arrow;
      button.prepend(caption);
      if (source.required) {
        source.dataset.required = "true";
        button.setAttribute("aria-required", "true");
      }
      // Keep a form-data source; all visible interaction is rendered by this control.
      source.id = `${id}-source`;
      source.dataset.customControl = isMonth ? "month" : "select";
      if (isMonth) {
        source.type = "hidden";
      } else source.hidden = true;
      source.tabIndex = -1;
      source.setAttribute("aria-hidden", "true");
      const required = source.required;
      if (!isMonth) source.required = false;
      source.before(wrapper);
      wrapper.append(source, button);
      labels.forEach((element) => (element.htmlFor = id));
      const control: Control = {
        source,
        wrapper,
        button,
        caption,
        label,
        sync: () => {
          button.disabled = source.matches(":disabled");
          caption.textContent = isMonth
            ? source.value
              ? monthName(source.value)
              : required
                ? "Ay seç"
                : "Ay seçilmedi"
            : ((source as HTMLSelectElement).selectedOptions[0]?.text ?? "Seç");
          if (source.value) button.removeAttribute("aria-invalid");
        },
      };
      controls.set(source, control);
      control.sync();
      const placeholder = document.createElement("div");
      placeholder.className = "control-popup";
      placeholder.id = `${id}-options`;
      placeholder.hidden = true;
      placeholder.setAttribute("role", isMonth ? "dialog" : "listbox");
      placeholder.setAttribute("aria-label", label);
      wrapper.append(placeholder);
      const observer = new MutationObserver(control.sync);
      observer.observe(source, {
        attributes: true,
        attributeFilter: ["disabled"],
      });
      const fieldset = source.closest("fieldset");
      if (fieldset)
        observer.observe(fieldset, {
          attributes: true,
          attributeFilter: ["disabled"],
        });
      button.addEventListener("click", () => {
        if (locked() || source.matches(":disabled")) return;
        if (popup?.control === control) closeControls();
        else if (isMonth) openMonth(control);
        else openSelect(control);
      });
      button.addEventListener("keydown", (event) => {
        if (locked() || source.matches(":disabled")) return;
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          if (isMonth) openMonth(control);
          else
            openSelect(
              control,
              event.key === "Home"
                ? "first"
                : event.key === "End"
                  ? "last"
                  : "selected",
            );
        }
      });
    });
  syncControls(root);
}
export function syncControls(root: ParentNode = document) {
  root
    .querySelectorAll<Source>("[data-custom-control]")
    .forEach((source) => controls.get(source)?.sync());
}
export function validateControls(form: HTMLFormElement): boolean {
  const source = [
    ...form.querySelectorAll<Source>(
      '[data-custom-control][data-required="true"]',
    ),
  ].find((element) => !element.matches(":disabled") && !element.value);
  if (!source) return true;
  const control = controls.get(source)!;
  control.button.setAttribute("aria-invalid", "true");
  control.button.focus();
  const error = form.querySelector<HTMLElement>(".form-error");
  if (error) error.textContent = `${control.label} alanını seçin.`;
  return false;
}
document.addEventListener(
  "pointerdown",
  (event) => {
    if (popup && !popup.control.wrapper.contains(event.target as Node))
      closeControls();
  },
  true,
);
document.addEventListener(
  "keydown",
  (event) => {
    if (!popup) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeControls(true);
    } else if (event.key === "Tab") {
      if (popup.panel.getAttribute("role") === "dialog") {
        const inside = [
          ...popup.panel.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input:not(:disabled)",
          ),
        ];
        const index = inside.indexOf(document.activeElement as HTMLElement);
        if (
          index >= 0 &&
          (event.shiftKey ? index > 0 : index < inside.length - 1)
        )
          return;
      }
      event.preventDefault();
      const button = popup.control.button;
      const root = button.closest("dialog[open]") ?? document.body;
      closeControls();
      const items = [
        ...root.querySelectorAll<HTMLElement>(
          'button:not(:disabled),input:not([type="hidden"]):not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
        ),
      ].filter((element) => element.getClientRects().length > 0);
      const index = items.indexOf(button);
      items[
        (index + (event.shiftKey ? -1 : 1) + items.length) % items.length
      ]?.focus();
    }
  },
  true,
);
window.addEventListener("resize", () => closeControls());
window.addEventListener(
  "scroll",
  (event) => {
    if (
      popup &&
      !(event.target instanceof Node && popup.panel.contains(event.target))
    ) {
      const rect = popup.control.button.getBoundingClientRect();
      if (
        !popup.control.button.isConnected ||
        rect.bottom < 0 ||
        rect.top > innerHeight
      )
        closeControls();
      else place(popup.panel, popup.control);
    }
  },
  true,
);
