import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { PublicPool } from '../../../../convex/lib/publicPage';
import { StandingsTable } from '../standings-table';
import { poolGameResultText, poolHasResult } from './public-pool-text';

@Component({
  selector: 'app-public-pools',
  imports: [StandingsTable],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (pools(); as pools) {
      <section id="pools" aria-labelledby="pools-heading" class="scroll-mt-20">
        <h2 id="pools-heading" class="text-xl font-semibold tracking-tight">Pools</h2>
        @for (pool of pools; track pool.pool) {
          <section [attr.aria-labelledby]="'pool-' + pool.pool" data-testid="pool" class="mt-6">
            <h3 [id]="'pool-' + pool.pool" class="text-lg font-semibold">Pool {{ pool.pool }}</h3>
            <app-standings-table
              class="mt-3"
              [label]="'Pool ' + pool.pool + ' standings'"
              [columns]="pool.columns"
              [rows]="pool.standings"
              [note]="pool.tiebreakers"
              [hasResult]="hasResult(pool)"
            />
            <h4 class="mt-5 text-sm font-medium text-muted-foreground">
              Games in Pool {{ pool.pool }}
            </h4>
            <ol role="list" class="mt-2 flex flex-col gap-2">
              @for (game of pool.games; track $index) {
                <li
                  data-testid="pool-game"
                  class="rounded-lg border border-border px-3 py-2 text-sm"
                >
                  <p class="text-muted-foreground tabular-nums">Round {{ game.round }}</p>
                  <p class="font-medium">{{ game.teams[0] }} v {{ game.teams[1] }}</p>
                  @if (resultText(game); as result) {
                    <p data-testid="pool-game-result" class="text-muted-foreground">{{ result }}</p>
                  }
                </li>
              }
            </ol>
          </section>
        }
      </section>
    }
  `,
})
export class PublicPools {
  readonly pools = input<readonly PublicPool[] | undefined>(undefined);

  protected readonly hasResult = poolHasResult;
  protected readonly resultText = poolGameResultText;
}
