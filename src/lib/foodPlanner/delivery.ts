import type { DeliveryProposal } from '../../types/foodPlanner';
import type { DeliverySlotView } from '../../types/shopping';
import { addDays } from '../project73/weightTrend';
import { daysBetween, zonedParts } from './schedule';

/**
 * Delivery Scheduling. Evening delivery has priority. The app proposes the first available
 * evening slot and never silently picks a daytime slot; the user approves the final slot.
 */

export function isEveningSlot(slot: Pick<DeliverySlotView, 'windowStart'>, eveningStartHour: number) {
  return zonedParts(slot.windowStart).hour >= eveningStartHour;
}

/** Date from which groceries can be used: the next day for evening deliveries, the same day for earlier ones. */
export function usableFromFor(slot: Pick<DeliverySlotView, 'windowStart' | 'windowEnd'>, eveningStartHour: number) {
  const start = zonedParts(slot.windowStart);
  return isEveningSlot(slot, eveningStartHour) || start.hour >= 15 ? addDays(start.date, 1) : start.date;
}

export interface DeliveryChoice {
  proposal: DeliveryProposal | null;
  /** Shown when no evening slot fits; never selected automatically. */
  alternatives: DeliveryProposal['alternatives'];
  message: string;
}

/**
 * Picks the first available evening slot that is not in the past, preferring slots that arrive
 * before the meal window would otherwise start. Slots more than one cycle away are still shown,
 * with a warning, because the meal plan then moves along with the delivery.
 */
export function proposeDelivery(slots: DeliverySlotView[], now: Date, options: { eveningStartHour: number; cycleStart: string; cycleLengthDays: number; source: 'picnic' | 'demo' }): DeliveryChoice {
  const available = slots
    .filter((slot) => slot.isAvailable && new Date(slot.cutOffTime).getTime() > now.getTime() && new Date(slot.windowStart).getTime() > now.getTime())
    .sort((a, b) => a.windowStart.localeCompare(b.windowStart));
  const view = (slot: DeliverySlotView) => ({ slotId: slot.slotId, windowStart: slot.windowStart, windowEnd: slot.windowEnd, isEvening: isEveningSlot(slot, options.eveningStartHour) });
  const evening = available.filter((slot) => isEveningSlot(slot, options.eveningStartHour));
  const daytime = available.filter((slot) => !isEveningSlot(slot, options.eveningStartHour));
  const chosen = evening[0];
  if (!chosen) {
    return {
      proposal: null,
      alternatives: daytime.slice(0, 6).map(view),
      message: daytime.length ? 'Er is geen avondslot beschikbaar. Kies zelf een van de alternatieven; overdag kiezen we nooit automatisch.' : 'Er zijn geen bezorgmomenten beschikbaar.',
    };
  }
  const lateBy = daysBetween(options.cycleStart, zonedParts(chosen.windowStart).date);
  const reason = lateBy <= 0
    ? 'Eerste beschikbare avondslot, op de startdag van de cyclus.'
    : lateBy < options.cycleLengthDays
      ? `Eerste beschikbare avondslot, ${lateBy} dag${lateBy === 1 ? '' : 'en'} na de start van de cyclus. Het menu begint op de dag na de bezorging.`
      : 'Let op: het eerste avondslot valt pas na deze cyclus. Het menu schuift mee; kies eventueel een eerder alternatief.';
  return {
    proposal: {
      ...view(chosen),
      usableFrom: usableFromFor(chosen, options.eveningStartHour),
      reason,
      alternatives: [...evening.slice(1, 4), ...daytime.slice(0, 3)].sort((a, b) => a.windowStart.localeCompare(b.windowStart)).map(view),
      approved: false,
      source: options.source,
    },
    alternatives: [],
    message: reason,
  };
}

/** Builds a proposal from a slot the user picked themselves (also daytime: that is their choice). */
export function proposalFromSlot(slot: DeliverySlotView, eveningStartHour: number, source: 'picnic' | 'demo', approved: boolean, now: string): DeliveryProposal {
  return {
    slotId: slot.slotId,
    windowStart: slot.windowStart,
    windowEnd: slot.windowEnd,
    isEvening: isEveningSlot(slot, eveningStartHour),
    usableFrom: usableFromFor(slot, eveningStartHour),
    reason: approved ? 'Door jou gekozen.' : 'Voorstel.',
    alternatives: [],
    approved,
    approvedAt: approved ? now : undefined,
    source,
  };
}

export function formatSlot(proposal: Pick<DeliveryProposal, 'windowStart' | 'windowEnd'>) {
  const start = new Date(proposal.windowStart);
  const end = new Date(proposal.windowEnd);
  const day = start.toLocaleDateString('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'long' });
  const time = (date: Date) => date.toLocaleTimeString('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit' });
  return `${day}, ${time(start)}–${time(end)}`;
}
