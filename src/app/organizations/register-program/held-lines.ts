import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const keyOf = (lines: readonly string[]): string => lines.join('\n');

/** One of several texts, with the height of the tallest, so a change from one to another moves nothing below it. */
@Component({
  selector: 'app-held-lines',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'grid' },
  template: `
    @for (option of options(); track option.key) {
      <div
        class="col-start-1 row-start-1 flex flex-col gap-2"
        [class.invisible]="!option.shown"
        [attr.id]="option.shown ? linesId() : null"
      >
        @for (line of option.lines; track line) {
          <p>{{ line }}</p>
        }
      </div>
    }
  `,
})
export class HeldLines {
  readonly lines = input.required<readonly string[]>();
  /** Every text it can show, `lines` among them. */
  readonly all = input.required<readonly (readonly string[])[]>();
  /** The id of the text that shows, for `aria-describedby`. */
  readonly linesId = input<string | null>(null);

  protected readonly options = computed(() => {
    const shownKey = keyOf(this.lines());
    const byKey = new Map([this.lines(), ...this.all()].map((lines) => [keyOf(lines), lines]));
    return [...byKey].map(([key, lines]) => ({ key, lines, shown: key === shownKey }));
  });
}
