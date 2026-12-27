import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HlmSelectImports } from './index';
import { SELECT_TRIGGER_CLASSES } from '../testing/field-class-literals';
import { overlayPanes, removePopoverApi, stubPopoverApi } from '../testing/overlay-panes';
import { stubSelectBrowserApis } from '../testing/select-browser-apis';

const OPTIONS = [
  { group: 'Adult', items: [{ key: 'adult', label: 'Adult' }] },
  {
    group: 'Youth',
    items: [
      { key: 'u10', label: 'U10' },
      { key: 'u12', label: 'U12' },
    ],
  },
];

const labelOf = (key: string) =>
  OPTIONS.flatMap(({ items }) => items).find((item) => item.key === key)?.label ?? key;

@Component({
  imports: [HlmSelectImports],
  template: `
    <label for="age">Age group</label>
    <hlm-select [value]="value()" [itemToString]="labelOf" (valueChange)="chosen($event)">
      <button type="button" brnSelectTrigger hlmSelectTrigger id="age" [forceInvalid]="invalid()">
        <span hlmSelectValue [placeholder]="placeholder()"></span>
      </button>
      <hlm-select-content *hlmSelectPortal>
        @for (group of options; track group.group) {
          <div hlmSelectGroup>
            <span hlmSelectLabel>{{ group.group }}</span>
            @for (item of group.items; track item.key) {
              <hlm-select-item [value]="item.key">{{ item.label }}</hlm-select-item>
            }
          </div>
        }
      </hlm-select-content>
    </hlm-select>
  `,
})
class Host {
  protected readonly options = OPTIONS;
  protected readonly labelOf = labelOf;
  readonly value = signal('adult');
  readonly invalid = signal(false);
  readonly placeholder = signal('');
  readonly choices: string[] = [];

  protected chosen(key: string | null | undefined): void {
    if (key) {
      this.choices.push(key);
      this.value.set(key);
    }
  }
}

describe('HlmSelect', () => {
  stubSelectBrowserApis();

  let fixture: ComponentFixture<Host>;
  let host: Host;
  let root: HTMLElement;

  const trigger = () => root.querySelector<HTMLButtonElement>('button[brnSelectTrigger]')!;
  const pane = () => document.querySelector('.cdk-overlay-pane');
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  const labelsOf = (elements: Element[]) => elements.map((element) => element.textContent?.trim());

  async function settle() {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function open() {
    trigger().click();
    await settle();
  }

  // The CDK key manager reads `keyCode`.
  const KEY_CODES: Record<string, number> = {
    Enter: 13,
    Tab: 9,
    Escape: 27,
    ArrowUp: 38,
    ArrowDown: 40,
  };

  function press(key: string) {
    trigger().dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        keyCode: KEY_CODES[key],
        bubbles: true,
        cancelable: true,
      }),
    );
  }

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    root = fixture.nativeElement;
    document.body.append(root);
    await settle();
  });

  afterEach(() => {
    fixture.destroy();
    root.remove();
  });

  it('is a combobox button named by its label, showing the chosen option’s label', () => {
    expect(trigger().getAttribute('role')).toBe('combobox');
    expect(trigger().getAttribute('data-slot')).toBe('select-trigger');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().textContent?.trim()).toBe('Adult');
    expect(root.querySelector('label')?.getAttribute('for')).toBe(trigger().id);
  });

  it('sets the trigger classes as one static string, with no class merging', () => {
    expect(trigger().className).toBe(SELECT_TRIGGER_CLASSES);
  });

  it('shows the placeholder, marked as one, while nothing is chosen', async () => {
    host.value.set('');
    host.placeholder.set('Choose an age group');
    await settle();

    expect(trigger().textContent?.trim()).toBe('Choose an age group');
    expect(trigger().hasAttribute('data-placeholder')).toBe(true);
  });

  it('shows the new label when the bound value changes, with the list marking it selected', async () => {
    host.value.set('u12');
    await settle();
    expect(trigger().textContent?.trim()).toBe('U12');

    await open();
    expect(items().map((item) => item.getAttribute('aria-selected'))).toEqual([
      'false',
      'false',
      'true',
    ]);
  });

  it('lists its options in groups named by their labels', async () => {
    await open();

    const groups = [...document.querySelectorAll<HTMLElement>('[role="group"]')];
    expect(
      groups.map((group) => [
        document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent?.trim(),
        labelsOf([...group.querySelectorAll('[role="option"]')]),
      ]),
    ).toEqual([
      ['Adult', ['Adult']],
      ['Youth', ['U10', 'U12']],
    ]);
  });

  it.each(['Enter', 'ArrowDown', 'ArrowUp'])(
    'opens on %s with the chosen option active, and focus stays on the trigger',
    async (key) => {
      host.value.set('u10');
      await settle();
      trigger().focus();

      press(key);
      await settle();

      expect(trigger().getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(trigger());
      expect(trigger().getAttribute('aria-activedescendant')).toBe(items()[1].id);
    },
  );

  it('opens on a press, which is what Space on a button sends', async () => {
    trigger().focus();
    await open();

    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(trigger());
  });

  it('chooses the active option on Enter and closes', async () => {
    trigger().focus();
    await open();
    press('ArrowDown');
    await settle();
    press('Enter');
    await settle();

    expect(host.choices).toEqual(['u10']);
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().textContent?.trim()).toBe('U10');
    expect(document.activeElement).toBe(trigger());
  });

  it('closes on Tab without choosing', async () => {
    trigger().focus();
    await open();
    press('ArrowDown');
    press('Tab');
    await settle();

    expect(host.choices).toEqual([]);
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on Escape without choosing, and focus stays on the trigger', async () => {
    trigger().focus();
    await open();
    press('Escape');
    await settle();

    expect(host.choices).toEqual([]);
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger());
  });

  it('chooses an option by a pointer press and closes', async () => {
    await open();
    items()[2].click();
    await settle();

    expect(host.choices).toEqual(['u12']);
    expect(trigger().textContent?.trim()).toBe('U12');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('scrolls in the listbox the trigger controls, which axe exempts as a combobox popup', async () => {
    await open();
    const content = document.querySelector<HTMLElement>('[data-slot="select-content"]')!;
    const listbox = content.querySelector<HTMLElement>('[role="listbox"]')!;

    expect(trigger().getAttribute('aria-controls')).toBe(listbox.id);
    expect(listbox.classList).toContain('overflow-y-auto');
    expect(content.classList).toContain('overflow-hidden');
    expect(content.classList).not.toContain('overflow-y-auto');
  });

  it('lets a press pass through the pane, and through the list once it is closing', async () => {
    await open();
    const content = document.querySelector<HTMLElement>('[data-slot="select-content"]')!;

    expect(pane()?.classList).toContain('pointer-events-none!');
    expect(content.classList).toContain('pointer-events-auto');
    expect(content.classList).toContain('data-closed:pointer-events-none');
  });

  it('keeps focus on the trigger when an option is pressed', async () => {
    trigger().focus();
    await open();
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    items()[1].dispatchEvent(press);

    expect(press.defaultPrevented).toBe(true);
  });

  describe('a bubbling change event, which PageSafety counts as a field edit', () => {
    let changes: Element[];
    const listener = (event: Event) => changes.push(event.target as Element);

    beforeEach(() => {
      changes = [];
      document.addEventListener('change', listener);
    });
    afterEach(() => document.removeEventListener('change', listener));

    it('fires on the trigger when the user chooses by pointer', async () => {
      await open();
      items()[1].click();
      await settle();

      expect(changes).toEqual([trigger()]);
    });

    it('fires on the trigger when the user chooses by keyboard', async () => {
      trigger().focus();
      await open();
      press('ArrowDown');
      press('Enter');
      await settle();

      expect(changes).toEqual([trigger()]);
    });

    it('writes nothing to the console when the user chooses', async () => {
      const logged = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      try {
        await open();
        items()[1].click();
        await settle();

        expect(logged).not.toHaveBeenCalled();
      } finally {
        logged.mockRestore();
      }
    });

    it('does not fire when the page changes the value', async () => {
      host.value.set('u12');
      await settle();

      expect(changes).toEqual([]);
    });
  });

  it('draws the invalid edge and aria-invalid from forceInvalid alone', async () => {
    expect(trigger().hasAttribute('aria-invalid')).toBe(false);
    expect(trigger().hasAttribute('data-matches-spartan-invalid')).toBe(false);

    host.invalid.set(true);
    await settle();

    expect(trigger().getAttribute('aria-invalid')).toBe('true');
    expect(trigger().getAttribute('data-matches-spartan-invalid')).toBe('true');
  });

  describe('in a browser with the popover API', () => {
    beforeEach(stubPopoverApi);
    afterEach(removePopoverApi);

    it('draws the list in the overlay container with no popover ancestor', async () => {
      await open();

      expect(overlayPanes()).toEqual([{ inContainer: true, inPopover: false }]);
      expect(pane()?.getAttribute('role')).toBeNull();
    });
  });
});
