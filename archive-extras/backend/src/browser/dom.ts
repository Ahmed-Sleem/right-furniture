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

/** One semantic read-only table primitive for record/quote screens. */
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

