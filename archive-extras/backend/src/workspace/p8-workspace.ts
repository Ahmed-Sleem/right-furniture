import { P8_VIEW_LABELS, P8_STATE_MESSAGES, p8PaymentStatusLabel } from "./p8-presentation.js";
import { P8_WORKSPACE_VIEWS, type P8LoadState, type P8ReadOnlyPaymentState, type P8WorkspaceView } from "./p8-contract.js";

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export interface P8WorkspaceScreen {
  readonly view: P8WorkspaceView;
  readonly state: P8LoadState;
  readonly message?: string;
}

/**
 * Pure, unmounted protected-workspace markup model. It carries no sample or
 * persisted business data and exposes no Products, inventory, people/settings,
 * payment mutation, browser login, or runtime/dashboard adaptation.
 */
export function renderP8WorkspaceScreen(screen: P8WorkspaceScreen): string {
  const navigation = P8_WORKSPACE_VIEWS.map((view) => `<a href="#${view}" data-rf-view="${view}"${view === screen.view ? ' aria-current="page"' : ""}>${P8_VIEW_LABELS[view]}</a>`).join("");
  return `<main data-rf-workspace="local-unmounted" data-rf-state="${screen.state}"><a class="rf-skip-link" href="#rf-workspace-content">Skip navigation</a><nav aria-label="Protected workspace">${navigation}</nav><section id="rf-workspace-content" tabindex="-1" aria-labelledby="rf-workspace-title"><h1 id="rf-workspace-title">${P8_VIEW_LABELS[screen.view]}</h1><p role="status" aria-live="polite">${escapeHtml(screen.message ?? P8_STATE_MESSAGES[screen.state])}</p></section></main>`;
}

/** Payment labels render an already-authoritative server state only; this is not a staff control or success assertion. */
export function renderP8ReadOnlyPaymentStatus(paymentState: P8ReadOnlyPaymentState): string {
  return `<p data-rf-payment-status="read-only" role="status">${p8PaymentStatusLabel(paymentState)}</p>`;
}
