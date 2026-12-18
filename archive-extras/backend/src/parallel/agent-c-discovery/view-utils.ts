/** Native DOM helpers shared only by the hidden Agent C presentation components. */
import { buttonElement, focusContent } from "../../browser/dom.js";
import type { Language, LocalizedText } from "./types.js";

let domSequence = 0;

export function localized(value: LocalizedText, language: Language): string {
  return value[language];
}

export function applyLanguage(root: HTMLElement, language: Language): void {
  root.lang = language;
  root.dir = language === "ar" ? "rtl" : "ltr";
}

export function nextDomId(document: Document, prefix: string): string {
  let value: string;
  do {
    domSequence += 1;
    value = `${prefix}-${domSequence}`;
  } while (document.getElementById(value) !== null);
  return value;
}

export function listen(target: EventTarget, type: string, listener: EventListener): () => void {
  target.addEventListener(type, listener);
  return () => target.removeEventListener(type, listener);
}

export function actionButton(document: Document, label: string, action: (source: HTMLButtonElement) => void): HTMLButtonElement {
  const button = buttonElement(document, label);
  button.addEventListener("click", () => {
    if (button.isConnected) action(button);
  });
  return button;
}

export function focusHeading(element: HTMLElement): void {
  focusContent(element);
}

/** Accept only a bounded same-origin HTTP(S) link; never emit a script or credential URL. */
export function sameOriginHref(document: Document, value: unknown): string {
  if (typeof value !== "string") throw new Error("Collection link must be a string.");
  const href = value.trim();
  if (href.length < 1 || href.length > 2048 || /[\u0000-\u001F\u007F]/u.test(href)) {
    throw new Error("Collection link is not bounded.");
  }
  let base: URL;
  let target: URL;
  try {
    base = new URL(document.baseURI);
    target = new URL(href, base);
  } catch {
    throw new Error("Collection link is invalid.");
  }
  if ((base.protocol !== "http:" && base.protocol !== "https:")
    || target.protocol !== base.protocol
    || target.origin !== base.origin
    || target.username.length > 0
    || target.password.length > 0) {
    throw new Error("Collection link must stay on this origin.");
  }
  return href;
}

export function collectionHash(collectionId: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/u.test(collectionId)) throw new Error("Invalid collection ID.");
  return `#agent-c-collection-${collectionId}`;
}

export function collectionIdFromHash(hash: string): string | null {
  const prefix = "#agent-c-collection-";
  if (!hash.startsWith(prefix)) return null;
  const collectionId = hash.slice(prefix.length);
  return /^[a-z0-9][a-z0-9-]{0,63}$/u.test(collectionId) ? collectionId : null;
}
