/** Accessible disclosure navigation for validated curated collections. */
import { buttonElement, textElement } from "../../browser/dom.js";
import { compileCatalogueSnapshot } from "./validation.js";
import { collectionLink } from "./collection-shared.js";
import { readLanguage, createRenderOwner, applyLanguage, listen, nextDomId } from "./view-utils.js";
import type {
  CollectionNavigationOptions,
  DisposableComponent,
  Language,
} from "./types.js";

export interface CollectionsMenuHandle extends DisposableComponent {
  update(snapshot: unknown, language?: Language): void;
  open(focusLast?: boolean): void;
  close(returnFocus?: boolean): void;
}


export function mountCollectionsMenu(
  document: Document,
  root: HTMLElement,
  snapshot: unknown,
  options: CollectionNavigationOptions = {},
): CollectionsMenuHandle {
  let language = readLanguage(options.language, "en");
  let disposed = false;
  const owner = createRenderOwner(document, root);
  let isOpen = false;
  let cleanups: Array<() => void> = [];
  let trigger: HTMLButtonElement | undefined;
  let panel: HTMLElement | undefined;
  let links: HTMLAnchorElement[] = [];

  const clear = (): void => {
    for (const cleanup of cleanups) cleanup();
    cleanups = [];
    root.replaceChildren();
    trigger = undefined;
    panel = undefined;
    links = [];
    isOpen = false;
  };
  const close = (returnFocus = false): void => {
    if (panel !== undefined) panel.hidden = true;
    if (trigger !== undefined) trigger.setAttribute("aria-expanded", "false");
    isOpen = false;
    if (returnFocus && trigger?.isConnected) trigger.focus();
  };
  const open = (focusLast = false): void => {
    if (disposed || panel === undefined || trigger === undefined) return;
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    isOpen = true;
    const target = focusLast ? links.at(-1) : links[0];
    target?.focus();
  };
  const draw = (nextSnapshot: unknown, nextLanguage?: Language): void => {
    if (disposed) throw new Error("Collections menu is disposed.");
    const nextCompiled = compileCatalogueSnapshot(nextSnapshot);
    const nextLanguageValue = readLanguage(nextLanguage, language);
    const stage = owner.stage();
    const wasOpen = isOpen;
    const hadFocus = root.contains(document.activeElement);

    // Construct every link before clearing the old view so an unsafe adapter
    // cannot leave a partially updated menu behind.
    const wrapper = textElement(document, "div", "");
    wrapper.className = "agent-c-discovery agent-c-collections-disclosure";
    const button = buttonElement(document, nextLanguageValue === "ar" ? "المجموعات" : "Collections");
    button.className = "agent-c-menu-trigger";
    const panelId = nextDomId(document, "agent-c-collections-panel");
    button.setAttribute("aria-controls", panelId);
    button.setAttribute("aria-expanded", "false");
    const content = textElement(document, "nav", "");
    content.className = "agent-c-menu-panel";
    content.id = panelId;
    content.hidden = true;
    content.setAttribute("aria-label", nextLanguageValue === "ar" ? "المجموعات" : "Collections");
    const list = textElement(document, "ul", "");
    list.className = "agent-c-collection-list";
    const nextLinks: HTMLAnchorElement[] = [];
    for (const collection of nextCompiled.snapshot.collections) {
      const item = textElement(document, "li", "");
      const select = options.onOpenCollection === undefined ? undefined : (collectionId: string, source: HTMLElement) => {
        close(false);
        options.onOpenCollection!(collectionId, source);
      };
      const link = collectionLink(document, collection, nextLanguageValue, options.linkForCollection, select, stage.active);
      if (select === undefined) link.addEventListener("click", () => { if (stage.active()) close(false); });
      item.append(link);
      list.append(item);
      nextLinks.push(link);
    }
    content.append(list);
    if (nextCompiled.snapshot.collections.length === 0) {
      const empty = textElement(document, "p", nextLanguageValue === "ar" ? "لا توجد مجموعات متاحة." : "No collections are available.");
      empty.className = "agent-c-status";
      empty.setAttribute("role", "status");
      content.append(empty);
    }
    wrapper.append(button, content);

    clear();
    language = nextLanguageValue;
    applyLanguage(root, language);
    root.classList.add("agent-c-mount", "agent-c-collections-menu");
    root.dataset.agentCMounted = "collections-menu";
    root.replaceChildren(wrapper);
    stage.commit();
    trigger = button;
    panel = content;
    links = nextLinks;
    if (wasOpen) {
      content.hidden = false;
      button.setAttribute("aria-expanded", "true");
      isOpen = true;
    }
    if (hadFocus) {
      if (wasOpen) (links[0] ?? button).focus();
      else button.focus();
    }

    cleanups.push(listen(button, "click", () => {
      if (isOpen) close(); else open();
    }));
    cleanups.push(listen(button, "keydown", (event) => {
      const keyboard = event as KeyboardEvent;
      if (keyboard.key === "ArrowDown" || keyboard.key === "ArrowUp") {
        keyboard.preventDefault();
        open(keyboard.key === "ArrowUp");
      } else if (keyboard.key === "Escape" && isOpen) {
        keyboard.preventDefault();
        close(true);
      }
    }));
    cleanups.push(listen(content, "keydown", (event) => {
      const keyboard = event as KeyboardEvent;
      if (keyboard.key === "Escape") {
        keyboard.preventDefault();
        close(true);
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(keyboard.key) || links.length === 0) return;
      keyboard.preventDefault();
      const current = links.indexOf(document.activeElement as HTMLAnchorElement);
      let next = current;
      if (keyboard.key === "Home") next = 0;
      else if (keyboard.key === "End") next = links.length - 1;
      else if (keyboard.key === "ArrowDown") next = (current + 1 + links.length) % links.length;
      else next = (current - 1 + links.length) % links.length;
      links[next]?.focus();
    }));
    cleanups.push(listen(document, "click", (event) => {
      if (!isOpen) return;
      const target = event.target;
      if (target !== null && typeof target === "object" && "nodeType" in target && root.contains(target as Node)) return;
      close();
    }));
    cleanups.push(listen(root, "focusout", (event) => {
      const next = (event as FocusEvent).relatedTarget;
      if (isOpen && (next === null || !("nodeType" in next) || !root.contains(next as Node))) close(false);
    }));
    cleanups.push(listen(document, "keydown", (event) => {
      if (isOpen && (event as KeyboardEvent).key === "Escape") {
        event.preventDefault();
        close(true);
      }
    }));
  };
  try { draw(snapshot); } catch (error) { owner.release(); throw error; }
  return {
    update: draw,
    open,
    close,
    dispose() {
      if (disposed) return;
      disposed = true;
      owner.release();
      clear();
      root.classList.remove("agent-c-mount", "agent-c-collections-menu");
      delete root.dataset.agentCMounted;
      root.removeAttribute("lang");
      root.removeAttribute("dir");
    },
  };
}
