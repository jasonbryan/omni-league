import { computed, inject, linkedSignal, signal, type Signal } from '@angular/core';
import type { FunctionReturnType } from 'convex/server';
import {
  SELF_PARTICIPANT,
  type AskedParticipant,
} from '../../../convex/lib/individualRegistration';
import { normalizeMinorName } from '../../../convex/lib/minorName';
import { AuthService } from '../core/auth/auth.service';
import { api, injectMutation, injectQuery, skipToken } from '../core/data/convex';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { MinorNameForm } from '../teams/minor-name-form';

type SavedMinor = FunctionReturnType<typeof api.minors.listMine>[number];

/** The account holder, a saved minor, or a minor who is being added and has no id yet. */
export type Person =
  { kind: 'self' } | { kind: 'minor'; minorId?: SavedMinor['minorId']; minorName: string };

export const SELF_OPTION = 'self';
export const NEW_MINOR_OPTION = 'new';

export interface PersonOption {
  /** `SELF_OPTION`, `NEW_MINOR_OPTION`, or the id of a saved minor. */
  key: string;
  label: string;
  minor?: SavedMinor;
}

const MESSAGES = { self: 'Me', newMinor: 'Add a minor' } as const;

/** Who a form is for: the account holder, one of their saved minors, or a minor it saves first. Create it in an injection context. */
export class PersonChoice {
  private readonly auth = inject(AuthService);
  private readonly addMinor = injectMutation(api.minors.add);
  readonly newMinor = new MinorNameForm();

  private readonly offersMinors = computed(() => this.offered().includes('minor'));
  private readonly saved = injectQuery(api.minors.listMine, () =>
    this.offersMinors() && this.auth.convexAuthenticated() ? {} : skipToken,
  );
  private readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() =>
    this.offersMinors() ? [this.saved] : [],
  );
  /** The minor this form saved, until the list answers with them. */
  private readonly added = linkedSignal<unknown, SavedMinor | null>({
    source: this.saved.value,
    computation: () => null,
  });
  private readonly minors = computed<readonly SavedMinor[]>(() => {
    const saved = this.saved.value() ?? [];
    const added = this.added();
    return added === null || saved.some(({ minorId }) => minorId === added.minorId)
      ? saved
      : [...saved, added];
  });

  private readonly held = signal<readonly PersonOption[] | null>(null);
  private savedWhileHeld: SavedMinor | null = null;
  readonly status = computed(() => {
    if (this.held() !== null || !this.offersMinors()) return 'ready';
    if (this.saved.error()) return 'failed';
    if (this.saved.value() !== undefined) return 'ready';
    return this.offlineWithoutAnswer() ? 'offline' : 'loading';
  });
  readonly options = computed<readonly PersonOption[]>(() => {
    const held = this.held();
    if (held !== null) return held;
    if (this.status() !== 'ready') return [];
    const offered = this.offered();
    return [
      ...(offered.includes('self') ? [{ key: SELF_OPTION, label: MESSAGES.self }] : []),
      ...(offered.includes('minor')
        ? [
            ...this.minors().map((minor) => ({ key: minor.minorId, label: minor.name, minor })),
            { key: NEW_MINOR_OPTION, label: MESSAGES.newMinor },
          ]
        : []),
    ];
  });

  /** Stays on a person who has left the options, so the form never moves on to another person by itself. */
  private readonly key = linkedSignal<readonly PersonOption[], string | null>({
    source: this.options,
    computation: (options, previous) =>
      previous?.value ?? (options.length === 1 ? options[0].key : null),
  });
  private readonly chosen = computed(
    () => this.options().find(({ key }) => key === this.key()) ?? null,
  );
  readonly chosenKey = computed(() => this.chosen()?.key ?? null);
  readonly addsMinor = computed(() => this.chosenKey() === NEW_MINOR_OPTION);
  /** `null` while nobody is chosen. */
  readonly person = computed<Person | null>(() => {
    const chosen = this.chosen();
    if (chosen === null) return null;
    if (chosen.key === SELF_OPTION) return SELF_PARTICIPANT;
    return chosen.minor
      ? { kind: 'minor', minorId: chosen.minor.minorId, minorName: chosen.minor.name }
      : { kind: 'minor', minorName: normalizeMinorName(this.newMinor.model().name) };
  });

  /** Shown under the choice, until another person is chosen. */
  readonly error = linkedSignal<string | null, string | null>({
    source: this.key,
    computation: () => null,
  });

  constructor(
    private readonly offered: Signal<readonly Person['kind'][]>,
    private readonly nobodyChosenText: string,
  ) {}

  /** `false` when the key is no option. */
  choose(key: string | null): boolean {
    const option = this.options().find((other) => other.key === key);
    if (option === undefined) return false;
    this.key.set(option.key);
    return true;
  }

  /** Shows what is missing. `false` when nobody is chosen, or the new minor has no valid name. */
  check(): boolean {
    if (this.chosen() === null) {
      this.error.set(this.nobodyChosenText);
      return false;
    }
    return !this.addsMinor() || this.newMinor.check() !== null;
  }

  /** Under the name of a minor who could not be saved, or under the choice for everyone else. */
  showRefusal(text: string): void {
    if (this.addsMinor()) this.newMinor.showRefusal({ kind: 'text', text });
    else this.error.set(text);
  }

  /** Keeps the options as they are while the form sends: its own request changes who can still be chosen. */
  hold(): void {
    this.held.set(this.options());
  }

  /** A minor whom the form saved meanwhile is then the one who is chosen. */
  release(): void {
    this.held.set(null);
    const saved = this.savedWhileHeld;
    if (saved === null) return;
    this.savedWhileHeld = null;
    this.added.set(saved);
    this.key.set(saved.minorId);
    this.newMinor.clear();
  }

  /** Who to send. It saves a new minor first, and throws what the server answers to that. */
  async asked(): Promise<AskedParticipant> {
    const person = this.person();
    if (person === null) throw new Error('Nobody is chosen.');
    if (person.kind === 'self') return person;
    if (person.minorId !== undefined) return { kind: 'minor', minorId: person.minorId };
    const minor = await this.addMinor.run({ name: person.minorName });
    this.savedWhileHeld = minor;
    return { kind: 'minor', minorId: minor.minorId };
  }
}
