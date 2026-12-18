/** Native DOM helpers shared only by the hidden Agent C presentation components. */
import { actionButton as sharedActionButton, focusContent } from "../../browser/dom.js";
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

export function actionButton(document: Document, label: string, action: (source: HTMLButtonElement) => void, active: () => boolean = () => true): HTMLButtonElement {
  const button = sharedActionButton(document, label, () => { if (active()) action(button); });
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
    base = new URL(document.URL);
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
  return target.href;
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


const ownedRoots = new WeakSet<HTMLElement>();
/** One root owner and staged render generation. Failed preparation leaves prior callbacks live. */
export function createRenderOwner(document: Document, root: HTMLElement) {
  if (root.ownerDocument !== document || ownedRoots.has(root)) throw new Error("Discovery root is already owned or belongs to another document.");
  ownedRoots.add(root);
  let generation = 0;
  let released = false;
  return {
    stage() {
      if (released) throw new Error("Discovery component is disposed.");
      const next = generation + 1;
      return { active: () => !released && generation === next, commit: () => { generation = next; } };
    },
    release() { if (released) return; released = true; ownedRoots.delete(root); },
  };
}

export function readLanguage(value: Language | undefined, fallback: Language): Language {
  const language = value === undefined ? fallback : value;
  if (language !== "en" && language !== "ar") throw new Error("Invalid language.");
  return language;
}
