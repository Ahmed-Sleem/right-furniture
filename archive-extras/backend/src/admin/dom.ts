/** Native semantic primitives: text is never interpreted as markup; callers own lifecycle. */
export function textElement<K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, text: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

export function buttonElement(document: Document, label: string, type: "button" | "submit" = "button"): HTMLButtonElement {
  const button = textElement(document, "button", label);
  button.type = type;
  return button;
}

export function actionButton(document: Document, label: string, action: () => void): HTMLButtonElement {
  const button = buttonElement(document, label);
  button.addEventListener("click", () => { if (button.isConnected) action(); });
  return button;
}

export function focusContent(element: HTMLElement): void {
  element.tabIndex = -1;
  element.focus({ preventScroll: true });
}

/** One semantic read-only table primitive for protected record screens. */
export function tableElement(document: Document, caption: string, columns: readonly string[], rows: readonly (readonly (string | Node)[])[]): HTMLTableElement {
  const table = document.createElement("table");
  table.append(textElement(document, "caption", caption));
  const head = document.createElement("thead"); const header = document.createElement("tr");
  for (const label of columns) {
    const th = textElement(document, "th", label); th.scope = "col"; header.append(th);
  }
  head.append(header); const body = document.createElement("tbody");
  for (const values of rows) {
    const row = document.createElement("tr");
    for (const value of values) {
      const cell = document.createElement("td");
      if (typeof value === "string") cell.textContent = value; else cell.append(value);
      row.append(cell);
    }
    body.append(row);
  }
  table.append(head, body);
  return table;
}

/** Native, non-modal review: no role impersonation or browser confirm dialog. */
export function confirmedActionForm(document: Document, options: {
  readonly label: string; readonly textLabel?: string; readonly confirmationLabel?: string; readonly cancelLabel?: string; readonly requiredText: boolean; readonly maxLength: number;
  readonly submit: (value: string, confirmed: boolean) => void; readonly cancel: () => void;
}): HTMLFormElement {
  const form = document.createElement("form");
  const noteLabel = textElement(document, "label", options.textLabel ?? "");
  const note = document.createElement("textarea"); note.name = "note"; note.maxLength = options.maxLength;
  note.required = options.requiredText; note.autocomplete = "off"; noteLabel.append(note);
  const checkLabel = textElement(document, "label", options.confirmationLabel ?? `I have reviewed this order and confirm: ${options.label}`);
  const check = document.createElement("input"); check.type = "checkbox"; check.required = true; check.name = "confirmed";
  checkLabel.prepend(check);
  if (options.textLabel !== undefined) form.append(noteLabel);
  form.append(checkLabel, buttonElement(document, `Submit: ${options.label}`, "submit"), actionButton(document, options.cancelLabel ?? "Back to order", options.cancel));
  form.addEventListener("submit", (event) => { event.preventDefault(); if (form.isConnected) options.submit(note.value, check.checked); });
  return form;
}

/** Shared named section navigation, not an ARIA tab widget. */
export function sectionNavigation<T extends string>(document: Document, sections: readonly { readonly id: T; readonly label: string }[], current: T, busy: boolean, select: (section: T) => void): HTMLElement {
  const nav = document.createElement("nav"); nav.setAttribute("aria-label", "Workspace sections");
  for (const section of sections) {
    const button = actionButton(document, section.label, () => select(section.id));
    if (section.id === current) button.setAttribute("aria-current", "true");
    button.disabled = busy; nav.append(button);
  }
  return nav;
}

/** One search form for bounded native record-list screens. */
export function recordSearchForm(document: Document, label: string, query: string, maximum: number, search: (query: string, selection?: string) => void, filter?: { readonly label: string; readonly value: string; readonly options: readonly { readonly value: string; readonly label: string }[] }): HTMLFormElement {
  const form = document.createElement("form");
  const field = textElement(document, "label", label);
  const input = document.createElement("input"); input.type = "search"; input.maxLength = maximum;
  input.autocomplete = "off"; input.name = "query"; input.value = query; field.append(input);
  let select: HTMLSelectElement | undefined;
  if (filter !== undefined) {
    const selectLabel = textElement(document, "label", filter.label);
    select = document.createElement("select"); select.name = "state"; select.autocomplete = "off";
    for (const item of filter.options) { const option = textElement(document, "option", item.label); option.value = item.value; select.append(option); }
    select.value = filter.value; selectLabel.append(select); form.append(selectLabel);
  }
  form.append(field, buttonElement(document, "Search", "submit"));
  form.addEventListener("submit", (event) => { event.preventDefault(); if (form.isConnected) search(input.value, select?.value); });
  return form;
}

/** Native calendar-day range, not local timestamps; callers validate the shared domain range. */
export function dateRangeForm(document: Document, from: string, to: string, submit: (from: string, to: string) => void): HTMLFormElement {
  const form = document.createElement("form"); form.setAttribute("aria-label", "Order analytics UTC date range");
  const fields = ([ ["from", "From (UTC, inclusive)", from], ["to", "To (UTC, inclusive)", to] ] as const).map(([name, label, value]) => {
    const field = textElement(document, "label", label);
    const input = document.createElement("input"); input.type = "date"; input.name = name;
    input.required = true; input.autocomplete = "off"; input.value = value; field.append(input); form.append(field); return input;
  });
  form.append(buttonElement(document, "Load order analytics", "submit"));
  form.addEventListener("submit", (event) => { event.preventDefault(); if (form.isConnected) submit(fields[0]!.value, fields[1]!.value); });
  return form;
}


/** Only an application-created transient Blob URL, never a server path, markup, data URI or external image. */
export function privateProofImage(document: Document, url: string, alt: string, failed: () => void): HTMLImageElement {
  if (!url.startsWith(`blob:${document.location.origin}/`)) throw new Error("The private image URL is invalid.");
  const image = document.createElement("img"); image.alt = alt; image.referrerPolicy = "no-referrer";
  image.addEventListener("error", () => { if (image.isConnected) failed(); }, { once: true });
  image.src = url;
  return image;
}
