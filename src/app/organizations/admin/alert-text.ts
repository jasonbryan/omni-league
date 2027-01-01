export interface AlertText {
  readonly title: string;
  readonly description: string;
  readonly payBillHref?: string | null;
  readonly setUpHref?: string | null;
  readonly connectHref?: string | null;
  readonly paymentsHref?: string | null;
}

export interface OfflineAlertText {
  readonly title?: never;
  readonly description: string;
}

export type AlertTexts<Kind extends string> = {
  readonly [K in Kind]: K extends 'offline' ? OfflineAlertText : AlertText;
};
