import { text } from './admin-harness';

const MARK = '[data-mark-offline-registration-id]';

/** What the Payment cells of a list say, without the button that marks a price paid offline. */
export const paymentTexts = (list: HTMLElement) =>
  [...list.querySelectorAll('[data-slot="registrant-payment"]')].map((cell) => {
    const copy = cell.cloneNode(true) as HTMLElement;
    copy.querySelector(MARK)?.remove();
    return text(copy);
  });

export const markButtons = (list: HTMLElement) => [
  ...list.querySelectorAll<HTMLButtonElement>(MARK),
];

export const markedNotice = (list: HTMLElement) =>
  list.querySelector<HTMLElement>('[data-slot="registrant-marked"] [role="status"]');

export const markDialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');

export const inMarkDialog = (label: string) =>
  [...markDialog()!.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => text(button) === label,
  )!;
