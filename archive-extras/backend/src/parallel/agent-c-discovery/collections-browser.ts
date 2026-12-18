/** Optional menu + detail composition; the leader still owns the actual router. */
import { mountCollectionsMenu, type CollectionsMenuHandle } from "./collections-menu.js";
import { mountCollectionView, type CollectionViewHandle } from "./collection-view.js";
import type { CollectionNavigationOptions, DisposableComponent, Language } from "./types.js";

export interface CollectionsBrowserHandle extends DisposableComponent {
  showCollection(collectionId: string): void;
  showCollectionList(): void;
  update(snapshot: unknown, language?: Language): void;
}

export function mountCollectionsBrowser(
  document: Document,
  root: HTMLElement,
  snapshot: unknown,
  options: CollectionNavigationOptions = {},
): CollectionsBrowserHandle {
  const menuRoot = document.createElement("div");
  const viewRoot = document.createElement("div");
  menuRoot.className = "agent-c-browser-menu";
  viewRoot.className = "agent-c-browser-view";
  root.classList.add("agent-c-mount", "agent-c-collections-browser");
  root.dataset.agentCMounted = "collections-browser";
  root.replaceChildren(menuRoot, viewRoot);
  let view: CollectionViewHandle | undefined;
  const menu: CollectionsMenuHandle = mountCollectionsMenu(document, menuRoot, snapshot, {
    ...options,
    onOpenCollection(collectionId, source) {
      const trigger = menuRoot.querySelector<HTMLButtonElement>("button");
      view?.showCollection(collectionId, trigger ?? source);
      options.onOpenCollection?.(collectionId, source);
    },
  });
  view = mountCollectionView(document, viewRoot, snapshot, options);
  return {
    showCollection(collectionId) { view!.showCollection(collectionId); },
    showCollectionList() { view!.showCollectionList(); },
    update(nextSnapshot, language) {
      menu.update(nextSnapshot, language);
      view!.update(nextSnapshot, language);
    },
    dispose() {
      menu.dispose();
      view!.dispose();
      root.replaceChildren();
      root.classList.remove("agent-c-mount", "agent-c-collections-browser");
      delete root.dataset.agentCMounted;
    },
  };
}
