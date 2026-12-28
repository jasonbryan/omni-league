import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { PublicLeagueStandings } from '../../../convex/lib/publicPage';
import { HlmTableImports } from '../ui/table';
import { NO_STANDINGS_YET, columnKey } from './public-tournament/public-pool-text';

const NUMBER_CELL = 'text-center tabular-nums whitespace-nowrap';

/** A standings table with the key to its short headers and the note on how teams rank, or a line while no game has a result. */
@Component({
  selector: 'app-standings-table',
  imports: [HlmTableImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (hasResult()) {
      <div hlmTableContainer [attr.aria-label]="label()">
        <table hlmTable data-testid="standings">
          <caption hlmCaption class="sr-only">
            {{
              label()
            }}
          </caption>
          <thead hlmTHead>
            <tr hlmTr>
              <th hlmTh scope="col" class="text-center whitespace-nowrap">
                <span class="sr-only">Place</span><span aria-hidden="true">#</span>
              </th>
              <th hlmTh scope="col" class="text-start">Team</th>
              @for (column of columns(); track column.short) {
                <th hlmTh scope="col" class="${NUMBER_CELL}">
                  <span aria-hidden="true">{{ column.short }}</span><span class="sr-only">{{
                    column.label
                  }}</span>
                </th>
              }
            </tr>
          </thead>
          <tbody hlmTBody>
            @for (row of rows(); track $index) {
              <tr hlmTr data-testid="standing">
                <td hlmTd class="${NUMBER_CELL}">{{ row.place }}</td>
                <th hlmTh scope="row" class="text-start wrap-anywhere">{{ row.name }}</th>
                @for (cell of row.cells; track $index) {
                  <td hlmTd class="${NUMBER_CELL}">{{ cell }}</td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p data-testid="standings-key" class="mt-2 text-sm text-muted-foreground">{{ key() }}</p>
      <p class="mt-1 text-sm text-muted-foreground">{{ note() }}</p>
    } @else {
      <p data-testid="no-standings" class="text-muted-foreground">{{ noStandings }}</p>
    }
  `,
})
export class StandingsTable {
  /** Names the table, in its caption and on the region that scrolls it. */
  readonly label = input.required<string>();
  readonly columns = input.required<PublicLeagueStandings['columns']>();
  readonly rows = input.required<PublicLeagueStandings['rows']>();
  readonly note = input.required<string>();
  readonly hasResult = input.required<boolean>();

  protected readonly key = computed(() => columnKey({ columns: this.columns() }));
  protected readonly noStandings = NO_STANDINGS_YET;
}
