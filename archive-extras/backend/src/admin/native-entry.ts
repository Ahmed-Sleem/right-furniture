/** Hidden no-file staff entry. Default build remains legacy; every navigation destroys its old private screen/session. */
import "./browser-validation.js";
import { AdminOrdersController } from "./orders-controller.js";
import { AdminReceiptRecoveryController } from "./receipt-recovery.js";
import { AdminSession } from "./session.js";
import { actionButton } from "./dom.js";
const root = document.getElementById("rf-admin-app");
if (!root) throw new Error("The staff workspace document is not complete.");
const navigation = document.createElement("nav"); navigation.setAttribute("aria-label", "Staff workspace navigation");
const screen = document.createElement("div"); root.replaceChildren(navigation, screen);
let current: { destroy(): void } | undefined;
function orders(): void {
  current?.destroy(); navigation.replaceChildren();
  current = new AdminOrdersController(screen, new AdminSession(), "telegram", { receiptSupport(id) {
    current?.destroy();
    navigation.replaceChildren(actionButton(document, "Back to staff orders", orders));
    current = new AdminReceiptRecoveryController(screen, id);
  } });
}
orders();
window.addEventListener("pagehide", () => { current?.destroy(); current = undefined; navigation.replaceChildren(); });

window.addEventListener("pageshow", () => { if (!current) orders(); });
