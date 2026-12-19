# Staff-only help with guest InstaPay receipts

## Scope — not account recovery

Customers use **guest checkout**: no customer account, registration, password, login, OTP, SMS, chat, email recovery or new identity provider is introduced. This procedure only covers already-ordered InstaPay receipt access/delivery. Staff use the existing protected staff authentication/session. A receipt/support/order code is not payment confirmation or identity proof.

This is the procedure for the hidden, locally verified staff receipt-support slice. It is **not** an instruction to provision hosts/secrets, deploy it, switch an active profile, or start owner acceptance now. Selected native A+B/GitHub runtime composition, operational/resource/restore gates and separately authorized hosted/physical-phone acceptance still remain. The human telephone check is not proved by an automated test or a checked box.

## Before making a decision

1. Connect using the protected staff workspace and load the specific attempt's **current** receipt history. Read the payment state, revision, complete/in-flight delivery indicators and recent order/receipt events. A truncated window is not a complete history export; older immutable evidence remains in protected records. The screen intentionally has no receipt image, file link/download, provider locator, capability or browser-secret field.
2. If **complete saved delivery** is available while forwarding is still awaiting reconciliation, use **Review saved delivery reconciliation**. This uses existing persisted whole-manifest evidence only. It does not resend a file, rotate customer access, confirm received funds or fulfill an order. No reconciliation button is offered for an incomplete manifest; the database rechecks evidence and revision atomically.
3. If forwarding is in flight, completed payment/order or another ineligible state prevents recovery, do not invent a bypass. The control is absent when the current projection does not allow it. A race can still make a displayed action stale; reload on refusal/conflict.

## Independently established-phone procedure

The canonical in-screen copy is `src/admin/receipt-recovery.ts::RECEIPT_PHONE_PROCEDURE`.

1. Open the saved order's contact details in the **existing protected order screen**. Initiate contact to the established original customer phone recorded with that order. Do not accept a replacement number supplied by a caller, caller ID alone, possession of an order/support code, a receipt image, or a guessed detail as independent verification. Do not put the established phone into a public lookup response or add a new phone-change feature.
2. During that established-phone contact, establish that the customer requested help with the saved order and match the **current support code from their still-open browser**. The code only correlates that browser; it grants no authority by itself. Staff do not ask for, see, copy, download or send the private browser secret or receipt capability.
3. If contact cannot be established, details conflict, or a number change is requested, **stop and refer to the shop owner**. Do not issue fresh receipt access, guess another verification channel, disclose extra order details, or substitute an SMS/email/account recovery service. This slice provides no exception/override path. Resolving such a dispute is outside this automated receipt-access flow.
4. When the current state allows recovery, use **Review phone-verified receipt access**. Enter the customer's current support code and a brief non-sensitive operational reason. Never put bank credentials, receipt/capability/widget secrets, payment-card data or a transcript of private contact into the reason.
5. Separately acknowledge (a) the independently established-phone check and customer request, and (b) the possibility of duplicate messages. Both start unchecked on every new review. Staff acknowledgement is an audited operator assertion, **not an automated identity-verification result**.
6. Submit once. The existing backend checks staff identity, origin/CSRF, admitted request lifetime, expected revision, current generation/evidence/in-flight constraints and the handoff binding. Success records immutable recovery/order/audit evidence and releases fresh receipt authority **only to the secret-holding customer browser**, not to staff. The customer may need to reselect the original receipt. Historical generations are not erased and their queued sends cannot revive.

## Refusal, connection loss and payment review

- **409/conflict or 422/refusal:** no repeated stale decision. Reload current history, inspect the new evidence and re-evaluate; all form fields/acknowledgements are cleared.
- **Unknown/lost response or timeout:** the command **may have committed**. Reconnect and reload history before deciding anything else. No automatic mutation retry, duplicate approval, replacement order or money transfer. The local browser regression deliberately loses an already-committed native approval response and proves recovery through history without another POST.
- **Hidden tab, pagehide, navigation or teardown:** active details/forms/acknowledgements are cleared and session requests retired. Reconnecting is explicit. This is not a staff logout/revocation claim, cryptographic memory erasure or a promise to roll back an already-entered SQL batch.
- **Money:** neither recovery nor delivery reconciliation records payment as received. Use the separate existing manual InstaPay review only after checking actual received funds by the exact transfer code and amount. Delivery, a forwarded receipt image and customer assertion alone are insufficient.

No new customer setup or owner chore is requested here. COD + InstaPay only at launch; Paymob remains future-only. Keep the agreed sequence: complete selected integration and operations proof → separately approved hosted/device acceptance → owner notes/fixes → explicitly authorized formal audit → late approved catalogue → delta/full regression → separate launch approval.
