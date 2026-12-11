/** The options of the open list, which sits in the overlay container and not under the trigger. */
export function selectOptions(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
}

export function selectGroups(): { name: string | undefined; options: (string | undefined)[] }[] {
  return [...document.querySelectorAll<HTMLElement>('[role="listbox"] [role="group"]')].map(
    (group) => ({
      name: document
        .getElementById(group.getAttribute('aria-labelledby') ?? '')
        ?.textContent?.trim(),
      options: [...group.querySelectorAll('[role="option"]')].map((option) =>
        option.textContent?.trim(),
      ),
    }),
  );
}

export async function openSelect(trigger: HTMLElement, settle: () => Promise<unknown>) {
  if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
  await settle();
}

export async function chooseOption(
  trigger: HTMLElement,
  key: string,
  settle: () => Promise<unknown>,
) {
  await openSelect(trigger, settle);
  const option = selectOptions().find((candidate) => candidate.getAttribute('data-value') === key);
  if (!option) throw new Error(`The open list has no option with the value "${key}".`);
  option.click();
  await settle();
}
