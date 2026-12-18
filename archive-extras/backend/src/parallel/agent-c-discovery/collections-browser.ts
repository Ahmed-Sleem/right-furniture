/** Optional menu + detail composition; leader still owns the router. Prepare both children before replacing either. */
import { mountCollectionsMenu, type CollectionsMenuHandle } from "./collections-menu.js";
import { mountCollectionView, type CollectionViewHandle } from "./collection-view.js";
import { createRenderOwner, focusHeading } from "./view-utils.js";
import type { CollectionNavigationOptions, DisposableComponent, Language } from "./types.js";

export interface CollectionsBrowserHandle extends DisposableComponent {
  showCollection(collectionId: string): void;
  showCollectionList(): void;
  update(snapshot: unknown, language?: Language): void;
}

export function mountCollectionsBrowser(document: Document, root: HTMLElement, snapshot: unknown,
  options: CollectionNavigationOptions = {}): CollectionsBrowserHandle {
  const owner = createRenderOwner(document, root);
  let disposed = false;
  let selectedId: string | null = null;
  let language = options.language;
  let current: { menu: CollectionsMenuHandle; view: CollectionViewHandle; menuRoot: HTMLElement; viewRoot: HTMLElement } | undefined;
  const assertActive = () => { if (disposed) throw new Error("Collections browser is disposed."); };
  const update = (nextSnapshot: unknown, nextLanguage: Language | undefined = language): void => {
    assertActive();
    const menuRoot = document.createElement("div"); const viewRoot = document.createElement("div");
    menuRoot.className = "agent-c-browser-menu"; viewRoot.className = "agent-c-browser-view";
    let menu: CollectionsMenuHandle | undefined; let view: CollectionViewHandle | undefined;
    try {
      menu = mountCollectionsMenu(document, menuRoot, nextSnapshot, { ...options, ...(nextLanguage === undefined ? {} : { language: nextLanguage }),
        onOpenCollection(id, source) {
          if (disposed) return;
          selectedId = id;
          view!.showCollection(id, menuRoot.querySelector<HTMLButtonElement>("button") ?? source);
          options.onOpenCollection?.(id, source);
        },
      });
      view = mountCollectionView(document, viewRoot, nextSnapshot, { ...options, ...(nextLanguage === undefined ? {} : { language: nextLanguage }),
        onOpenCollection(id, source) { selectedId = id; options.onOpenCollection?.(id, source); },
        onBack(id, source) { selectedId = null; options.onBack?.(id, source); },
      });
      if (selectedId !== null) view.showCollection(selectedId, menuRoot.querySelector<HTMLButtonElement>("button") ?? undefined);
    } catch (error) { menu?.dispose(); view?.dispose(); throw error; }
    const hadFocus = root.contains(document.activeElement);
    const wasOpen = current?.menuRoot.querySelector("[aria-expanded=true]") !== null && current !== undefined;
    current?.menu.dispose(); current?.view.dispose();
    root.classList.add("agent-c-mount", "agent-c-collections-browser");
    root.dataset.agentCMounted = "collections-browser";
    root.replaceChildren(menuRoot, viewRoot);
    current = { menu, view, menuRoot, viewRoot };
    language = nextLanguage;
    if (wasOpen) menu.open();
    else if (hadFocus) {
      const target = selectedId === null ? menuRoot.querySelector<HTMLElement>("button") : viewRoot.querySelector<HTMLElement>("h2");
      if (target) focusHeading(target);
    }
  };
  try { update(snapshot); } catch (error) { owner.release(); throw error; }
  return {
    showCollection(id) { assertActive(); current!.view.showCollection(id); selectedId = id; },
    showCollectionList() { assertActive(); current!.view.showCollectionList(); selectedId = null; },
    update,
    dispose() {
      if (disposed) return;
      disposed = true; current?.menu.dispose(); current?.view.dispose(); current = undefined; owner.release();
      root.replaceChildren(); root.classList.remove("agent-c-mount", "agent-c-collections-browser"); delete root.dataset.agentCMounted;
    },
  };
}
