import { validateControls } from "./controls.ts";

export { FormValidationError } from "./errors.ts";
export function validateForm(form: HTMLFormElement): boolean {
  if (!validateControls(form)) return false;
  for (const field of [...form.elements]) {
    if (
      !(
        field instanceof HTMLInputElement ||
        field instanceof HTMLTextAreaElement ||
        field instanceof HTMLSelectElement
      ) ||
      field.matches(":disabled") ||
      (field instanceof HTMLInputElement && field.type === "hidden")
    )
      continue;
    const empty =
      field.required &&
      (!field.value.trim() ||
        (field instanceof HTMLInputElement &&
          field.type === "checkbox" &&
          !field.checked));
    if (!empty && field.checkValidity()) continue;
    const label =
      field.getAttribute("aria-label") ??
      field
        .getAttribute("aria-labelledby")
        ?.split(" ")
        .map((id) => document.getElementById(id)?.textContent)
        .join(" ") ??
      field.labels?.[0]?.textContent?.trim() ??
      "Bu alan";
    const error = form.querySelector<HTMLElement>(".form-error");
    if (error) {
      error.id ||= `validation-${crypto.randomUUID()}`;
      error.textContent =
        field instanceof HTMLInputElement && field.type === "checkbox"
          ? "Devam etmek için mutabakat onayını işaretleyin."
          : `${label} alanını geçerli biçimde doldurun.`;
      field.setAttribute(
        "aria-describedby",
        `${field.getAttribute("aria-describedby") ?? ""} ${error.id}`.trim(),
      );
    }
    field.setAttribute("aria-invalid", "true");
    field.focus();
    return false;
  }
  return true;
}
