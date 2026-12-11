/** One order-action eligibility authority for transaction enforcement and protected action projection. */
export const P5_ORDER_ACTIONS = ["order_contact", "order_confirm", "order_complete", "order_cancel", "cod_confirm_collected"] as const;
// Protected detail shows a finite recent event window, not the full audit export.
export const P5_ORDER_HISTORY_LIMIT = 100;
export type P5OrderAction = typeof P5_ORDER_ACTIONS[number];
export type P5LifecycleAction = Exclude<P5OrderAction, "cod_confirm_collected">;
export const P5_ORDER_TRANSITIONS = {
  order_contact: { from: ["new"], next: "contacted", event: "order_contacted" },
  order_confirm: { from: ["contacted"], next: "confirmed", event: "order_confirmed" },
  order_complete: { from: ["confirmed"], next: "completed", event: "order_completed" },
  order_cancel: { from: ["new", "contacted", "confirmed"], next: "cancelled", event: "order_cancelled" },
} as const;
interface OrderActionState { readonly status: string; readonly paymentMethod: string; readonly paymentState: string }

export function isP5OrderActionAllowed(order: OrderActionState, action: P5OrderAction): boolean {
  if (action === "cod_confirm_collected") return order.paymentMethod === "cod" && order.paymentState === "pay_on_delivery" && ["confirmed", "completed"].includes(order.status);
  const rule = P5_ORDER_TRANSITIONS[action];
  if (!(rule.from as readonly string[]).includes(order.status)) return false;
  // Contact/cancel remain available for support; prepaid work requires independently recorded paid state.
  return !(action === "order_confirm" || action === "order_complete") || order.paymentMethod === "cod" || order.paymentState === "paid";
}

export function p5AllowedOrderActions(order: OrderActionState): readonly P5OrderAction[] {
  return P5_ORDER_ACTIONS.filter((action) => isP5OrderActionAllowed(order, action));
}
