import { linkedSignal, signal, untracked, type WritableSignal } from '@angular/core';
import { form, type FieldTree } from '@angular/forms/signals';
import { ConvexError } from 'convex/values';
import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { StatField } from '../../../../convex/lib/sports';
import { statValueError, type StatValues } from '../../../../convex/lib/statLineInput';
import { ConvexOfflineError, type api } from '../../core/data/convex';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import { refusalOf } from './league-game-refusal';

export type StatLinesAnswer = FunctionReturnType<typeof api.statLines.forGame>;
export type TeamStatLines = StatLinesAnswer['teams'][number];
export type SavedStatLines = FunctionReturnType<typeof api.statLines.save>;
export type StatLineArgs = Pick<FunctionArgs<typeof api.statLines.save>, 'lines' | 'expected'>;

type EntryId = Id<'rosterEntries'>;

/** The text of a player's boxes, by the key of the stat. */
interface PlayerRow {
  played: boolean;
  stats: Record<string, string>;
}

type StatLinesModel = Record<string, PlayerRow>;

/** What the server refused about one player, with the stat when it is about a number. */
interface PlayerRefusal {
  rosterEntryId: string;
  field: string | null;
  message: string;
}

export type StatLinesFocus =
  { kind: 'alert' } | { kind: 'player' | 'stat'; rosterEntryId: string; field?: string };

export type StatLinesOutcome =
  { sent: true; saved: SavedStatLines } | { sent: false; focus: StatLinesFocus };

function playerRefusalOf(failure: unknown): PlayerRefusal | null {
  const refusal = refusalOf(failure);
  if (!refusal) return null;
  const { rosterEntryId, field } = (failure as ConvexError<Record<string, string | undefined>>)
    .data;
  if (typeof rosterEntryId !== 'string') return null;
  const { message } = refusal;
  return { rosterEntryId, field: typeof field === 'string' ? field : null, message };
}

const isBlank = (text: string) => text.trim() === '';

/** One team's stat lines while they are edited. The rules are `convex/lib/statLineInput.ts`, which the server applies again. */
export class StatLinesDraft {
  /** Every player the form has listed, so what was typed stays through a change of the roster. */
  readonly model: WritableSignal<StatLinesModel>;
  readonly fields: FieldTree<StatLinesModel>;
  readonly submitting = signal(false);
  readonly alert = signal<'offline' | 'failed' | null>(null);
  readonly refusal = signal<string | null>(null);
  private readonly playerRefusal: WritableSignal<PlayerRefusal | null>;
  private readonly shown = new Map<string, ShownUntilValid>();
  /** What the team's lines were when the form opened, or when a refusal said that they had changed. */
  private expected: number | null | undefined;
  private changedSince = false;

  constructor(
    private readonly team: () => TeamStatLines,
    private readonly stats: () => readonly StatField[],
  ) {
    this.model = linkedSignal<readonly string[], StatLinesModel>({
      source: () => this.team().editor?.entries.map(({ rosterEntryId }) => rosterEntryId) ?? [],
      computation: (ids, previous) => {
        const rows = previous?.value ?? {};
        const added = ids.filter((id) => !(id in rows));
        if (previous && added.length === 0) return rows;
        const firstRows = previous ? [] : untracked(this.team).lines;
        const newRows = added.map((id) => {
          const line = firstRows.find(({ rosterEntryId }) => rosterEntryId === id);
          return [id, this.rowOf(line?.values)] as const;
        });
        return { ...rows, ...Object.fromEntries(newRows) };
      },
    });
    this.fields = form(this.model);
    this.playerRefusal = linkedSignal<StatLinesModel, PlayerRefusal | null>({
      source: () => this.model(),
      computation: () => null,
    });
  }

  /** Called once the inputs are set. */
  open(): void {
    this.expected = this.team().enteredAt;
  }

  setPlayed(rosterEntryId: string, played: boolean): void {
    this.model.update((rows) => ({ ...rows, [rosterEntryId]: { ...rows[rosterEntryId], played } }));
  }

  left(rosterEntryId: string, stat: string): void {
    this.shownOf(rosterEntryId, stat).left();
  }

  statError(rosterEntryId: string, stat: string): string | null {
    if (this.shownOf(rosterEntryId, stat).shown()) return this.issueOf(rosterEntryId, stat);
    const refused = this.playerRefusal();
    const isThis = refused?.rosterEntryId === rosterEntryId && refused.field === stat;
    return isThis ? refused.message : null;
  }

  playerError(rosterEntryId: string): string | null {
    const refused = this.playerRefusal();
    return refused?.rosterEntryId === rosterEntryId && refused.field === null
      ? refused.message
      : null;
  }

  async submit(
    online: boolean,
    /** The players who may have a line, who can change while the server answers. */
    players: () => readonly EntryId[],
    send: (args: StatLineArgs) => Promise<SavedStatLines>,
  ): Promise<StatLinesOutcome> {
    this.alert.set(null);
    this.refusal.set(null);
    this.playerRefusal.set(null);
    const played = players().filter((id) => this.model()[id]?.played);
    const invalid = this.firstInvalid(played);
    if (invalid) return { sent: false, focus: invalid };
    if (!online) return this.fail('offline');
    const lines = played.map((rosterEntryId) => ({
      rosterEntryId,
      values: this.valuesOf(rosterEntryId),
    }));
    this.takeCurrentAsExpected();
    this.submitting.set(true);
    try {
      const { expected } = this;
      return { sent: true, saved: await send({ lines, ...(expected != null && { expected }) }) };
    } catch (failure) {
      return this.failed(failure, players());
    } finally {
      this.submitting.set(false);
    }
  }

  private failed(failure: unknown, players: readonly EntryId[]): StatLinesOutcome {
    if (failure instanceof ConvexOfflineError) return this.fail('offline');
    const refused = playerRefusalOf(failure);
    const { rosterEntryId, field } = refused ?? {};
    if (refused && rosterEntryId && players.some((id) => id === rosterEntryId)) {
      this.playerRefusal.set(refused);
      return {
        sent: false,
        focus: field ? { kind: 'stat', rosterEntryId, field } : { kind: 'player', rosterEntryId },
      };
    }
    const refusal = refusalOf(failure);
    if (refusal?.code === 'statLinesChanged') {
      this.changedSince = true;
      this.takeCurrentAsExpected();
    }
    return this.fail('failed', refusal?.message ?? null);
  }

  /** The refusal can come before the lines it is about, and then the next save takes them. */
  private takeCurrentAsExpected(): void {
    const { enteredAt } = this.team();
    if (!this.changedSince || enteredAt === this.expected) return;
    this.expected = enteredAt;
    this.changedSince = false;
  }

  private fail(alert: 'offline' | 'failed', refusal: string | null = null): StatLinesOutcome {
    this.alert.set(alert);
    this.refusal.set(refusal);
    return { sent: false, focus: { kind: 'alert' } };
  }

  private firstInvalid(players: readonly EntryId[]): StatLinesFocus | null {
    let first: StatLinesFocus | null = null;
    for (const rosterEntryId of players) {
      for (const { key } of this.stats()) {
        this.shownOf(rosterEntryId, key).submitted();
        if (this.issueOf(rosterEntryId, key) !== null) {
          first ??= { kind: 'stat', rosterEntryId, field: key };
        }
      }
    }
    return first;
  }

  private shownOf(rosterEntryId: string, stat: string): ShownUntilValid {
    const key = `${rosterEntryId} ${stat}`;
    let shown = this.shown.get(key);
    if (!shown) {
      shown = new ShownUntilValid(
        () => this.issueOf(rosterEntryId, stat) !== null,
        () => this.fields[rosterEntryId]?.stats[stat]?.().dirty() ?? false,
      );
      this.shown.set(key, shown);
    }
    return shown;
  }

  private issueOf(rosterEntryId: string, stat: string): string | null {
    const text = this.model()[rosterEntryId]?.stats[stat] ?? '';
    return isBlank(text) ? null : statValueError(Number(text));
  }

  private valuesOf(rosterEntryId: string): StatValues {
    const { stats } = this.model()[rosterEntryId];
    return Object.fromEntries(
      this.stats()
        .filter(({ key }) => !isBlank(stats[key]))
        .map(({ key }) => [key, Number(stats[key])]),
    );
  }

  private rowOf(values: StatValues | undefined): PlayerRow {
    const text = ({ key }: StatField) => [key, String(values?.[key] ?? '')] as const;
    return {
      played: values !== undefined,
      stats: Object.fromEntries(untracked(this.stats).map(text)),
    };
  }
}
