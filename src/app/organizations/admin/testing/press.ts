import { text } from './admin-harness';

export function buttonNamed(root: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find((button) => text(button) === name);
}

export async function press(
  opened: { page: HTMLElement; flush: () => Promise<void> },
  name: string,
): Promise<void> {
  buttonNamed(opened.page, name)!.click();
  await opened.flush();
}
