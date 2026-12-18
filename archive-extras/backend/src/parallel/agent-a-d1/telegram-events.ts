/** Shared formatter + native manifest participant, always appended inside the business event/audit batch. */
import { telegramOrderTarget, type TelegramOrderTarget } from "../../notifications/telegram-events.js";
import { formatTelegramOrder,type TelegramOrderEvent } from "../../notifications/telegram-order.js";
import type { P5OrderDetail } from "../../workflows/p5-repository.js";
import { telegramEnqueueStatements } from "./telegram-ledger.js";
import type { D1DatabaseLike,D1PreparedStatementLike } from "./binding.js";
import { iso } from "./identity.js";
export interface NativeTelegramEvents { readonly target:TelegramOrderTarget;readonly orders:{getOrder(id:string):Promise<P5OrderDetail>} }
export function telegramOrderStatements(db:D1DatabaseLike,target:TelegramOrderTarget,eventId:string,event:TelegramOrderEvent,at:number,
  order:P5OrderDetail,transferCode:string|null,newClaimId?:string):readonly D1PreparedStatementLike[] {
  const selected=telegramOrderTarget(target);
  const texts=formatTelegramOrder({eventId,event,occurredAt:iso(at),order,transferCode,dashboardOrigin:selected.dashboardOrigin});
  return telegramEnqueueStatements(db,eventId,selected.destination,texts,at,undefined,newClaimId);
}
