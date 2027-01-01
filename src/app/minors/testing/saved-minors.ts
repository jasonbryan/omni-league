import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../core/data/convex';

export type SavedMinor = FunctionReturnType<typeof api.minors.listMine>[number];

export const LIST_MINORS = 'minors:listMine';
export const SAVE_MINOR = 'minors:add';
export const NEW_MINOR_RADIO = '#participant-new';

export const savedMinor = (name: string): SavedMinor => ({
  minorId: `minor_${name.toLowerCase().replace(/\W+/g, '_')}` as never,
  name,
});

export const radioOf = (scope: ParentNode, { minorId }: SavedMinor) =>
  scope.querySelector<HTMLInputElement>(`#participant-${minorId}`);

export const chosenPerson = (scope: ParentNode): string | null =>
  scope.querySelector<HTMLInputElement>('#participant input:checked')?.value ?? null;

export const personOptions = (scope: ParentNode): string[] =>
  [...scope.querySelectorAll('#participant label')].map((label) => label.textContent.trim());

export function typeMinorName(scope: ParentNode, name: string): void {
  const input = scope.querySelector<HTMLInputElement>('#minor-name')!;
  input.value = name;
  input.dispatchEvent(new Event('input'));
}
