/** Deferred product entry. The Worker document supplies validated non-secret metadata after the classic catalogue. */
import { startPublicCheckout } from "./start.js";
import type { StorefrontWindow } from "./storefront.js";
startPublicCheckout(window as unknown as StorefrontWindow);
