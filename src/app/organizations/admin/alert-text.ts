export interface AlertText {
  readonly title: string;
  readonly description: string;
  /** The Payments page, where an org admin pays the bill the description names. */
  readonly payBillHref?: string | null;
  /** The Payments page, where an org admin sets up the Stripe account the description names. */
  readonly setUpHref?: string | null;
  /** The Payments page, where an org admin connects Stripe again. */
  readonly connectHref?: string | null;
  /** The Payments page, whatever the Stripe account still needs there. */
  readonly paymentsHref?: string | null;
}

/** An offline alert takes its heading from the connection cause, so its text has no title. */
export interface OfflineAlertText {
  readonly title?: never;
  readonly description: string;
}

export type AlertTexts<Kind extends string> = {
  readonly [K in Kind]: K extends 'offline' ? OfflineAlertText : AlertText;
};
