/** External deferred browser entry, served only by the protected staff asset handler. */
import "./browser-validation.js";
import { AdminOrdersController } from "./orders-controller.js";

const root = document.getElementById("rf-admin-app");
if (root === null) throw new Error("The staff workspace document is not complete.");
new AdminOrdersController(root);
