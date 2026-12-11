import type { P5OrderAction } from "../workflows/p5-order-policy.js";
import { P8_READ_ONLY_PAYMENT_STATES, type P8ReadOnlyPaymentState, type P8WorkspaceView, type P8LoadState } from "./p8-contract.js";

export const P8_VIEW_LABELS: Readonly<Record<P8WorkspaceView, string>> = {
  orders: "Orders",
  customers: "Customers",
  consultations: "Custom calls",
  subscribers: "Subscribers",
  analytics: "Analytics",
  instapay: "InstaPay review",
};

export const P8_STATE_MESSAGES: Readonly<Record<P8LoadState, string>> = {
  loading: "Loading protected workspace data…",
  ready: "Data is ready for review.",
  empty: "No matching records were found.",
  error: "The protected workspace could not load this view. Try again.",
  conflict: "This record changed elsewhere. Refresh before trying again.",
  denied: "You are not authorized to view this protected workspace.",
};

const PAYMENT_LABELS: Readonly<Record<P8ReadOnlyPaymentState, string>> = {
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

export function p8PaymentStatusLabel(paymentState: P8ReadOnlyPaymentState): string {
  if (!(P8_READ_ONLY_PAYMENT_STATES as readonly string[]).includes(paymentState)) throw new Error("P8 payment state is not displayable.");
  return PAYMENT_LABELS[paymentState];
}

export const P8_ORDER_ACTION_LABELS: Readonly<Record<P5OrderAction, string>> = {
  order_contact: "Record contact",
  order_confirm: "Confirm order",
  order_complete: "Complete order",
  order_cancel: "Cancel order",
  cod_confirm_collected: "Record COD collected",
};


export const P8_INSTAPAY_ACTION_LABELS = {
  instapay_confirm: "Record external payment match",
  instapay_reject: "Reject InstaPay payment",
} as const;
