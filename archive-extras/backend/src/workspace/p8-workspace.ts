import { P8_READ_ONLY_PAYMENT_STATES, P8_WORKSPACE_VIEWS, type P8LoadState, type P8ReadOnlyPaymentState, type P8WorkspaceView } from "./p8-contract.js";

const VIEW_LABELS: Readonly<Record<P8WorkspaceView, string>> = {
  orders: "Orders",
  customers: "Customers",
  consultations: "Custom calls",
  subscribers: "Subscribers",
  analytics: "Analytics",
  instapay: "InstaPay review",
};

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
  const navigation = P8_WORKSPACE_VIEWS.map((view) => `<a href="#${view}" data-rf-view="${view}"${view === screen.view ? ' aria-current="page"' : ""}>${VIEW_LABELS[view]}</a>`).join("");
  const messages: Readonly<Record<P8LoadState, string>> = {
    loading: "Loading protected workspace data…",
    ready: "Data is ready for review.",
    empty: "No matching records were found.",
    error: "The protected workspace could not load this view. Try again.",
    conflict: "This record changed elsewhere. Refresh before trying again.",
    denied: "You are not authorized to view this protected workspace.",
  };
  return `<main data-rf-workspace="local-unmounted" data-rf-state="${screen.state}"><a class="rf-skip-link" href="#rf-workspace-content">Skip navigation</a><nav aria-label="Protected workspace">${navigation}</nav><section id="rf-workspace-content" tabindex="-1" aria-labelledby="rf-workspace-title"><h1 id="rf-workspace-title">${VIEW_LABELS[screen.view]}</h1><p role="status" aria-live="polite">${escapeHtml(screen.message ?? messages[screen.state])}</p></section></main>`;
}

/** Payment labels render an already-authoritative server state only; this is not a staff control or success assertion. */
export function renderP8ReadOnlyPaymentStatus(paymentState: P8ReadOnlyPaymentState): string {
  if (!(P8_READ_ONLY_PAYMENT_STATES as readonly string[]).includes(paymentState)) throw new Error("P8 payment state is not displayable.");
  const labels: Readonly<Record<P8ReadOnlyPaymentState, string>> = {
    pay_on_delivery: "Payment due on delivery",
    awaiting_proof: "Awaiting payment proof",
    proof_reserved: "Payment proof is being securely reserved",
    awaiting_manual_check: "Awaiting manual payment review",
    paid: "Payment recorded by an authorized server workflow",
    rejected: "Payment review rejected",
    gateway_initializing: "Secure card checkout is being initialized",
    awaiting_gateway: "Awaiting gateway confirmation",
    gateway_unknown: "Gateway status requires reconciliation",
    failed: "Payment attempt failed",
    expired: "Card checkout expired",
    voided: "Card payment voided",
    refunded: "Card payment refunded",
  };
  return `<p data-rf-payment-status="read-only" role="status">${labels[paymentState]}</p>`;
}
