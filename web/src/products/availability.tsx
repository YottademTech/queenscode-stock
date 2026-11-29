import { unavailableReasons, type Availability } from '../api/contract';

/** The reasons a product can be marked as not for sale, as the screens word them. */
export const UNAVAILABLE_WORDS: Record<(typeof unavailableReasons)[number], string> = {
  expired: 'Expired',
  discontinued: 'Discontinued',
  challenged: 'Challenged',
};

/** "Unavailable · Expired" for a product marked as not for sale; nothing for one that is available. */
export function UnavailableBadge({ reason }: { reason: Availability }) {
  return reason === '' ? null : <span className="badge unavailable">Unavailable · {UNAVAILABLE_WORDS[reason]}</span>;
}
