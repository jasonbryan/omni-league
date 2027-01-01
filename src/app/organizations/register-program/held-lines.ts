import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const keyOf = (lines: readonly string[]): string => lines.join('\n');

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
  readonly all = input.required<readonly (readonly string[])[]>();
  readonly linesId = input<string | null>(null);

  protected readonly options = computed(() => {
    const shownKey = keyOf(this.lines());
    const byKey = new Map([this.lines(), ...this.all()].map((lines) => [keyOf(lines), lines]));
    return [...byKey].map(([key, lines]) => ({ key, lines, shown: key === shownKey }));
  });
}
