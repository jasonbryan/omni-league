export interface AlertText {
  readonly title: string;
  readonly description: string;
  /** The Payments page, where an owner pays the bill the description names. */
  readonly payBillHref?: string | null;
  /** The Payments page, where an owner sets up the Stripe account the description names. */
  readonly setUpHref?: string | null;
  /** The Payments page, where an owner connects Stripe again. */
  readonly connectHref?: string | null;
  /** The Payments page, for whatever is left to do or to read there. */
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
