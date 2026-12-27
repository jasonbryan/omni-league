import { computed, linkedSignal, signal, type Signal, type WritableSignal } from '@angular/core';
import { disabled, form, required, type FieldTree } from '@angular/forms/signals';
import { ConvexError } from 'convex/values';
import {
  checkSeasonFields,
  limitFromText,
  SEASON_FIELDS,
  type SeasonField,
  type SeasonInputError,
} from '../../../../convex/lib/seasonInput';
import {
  checkSeasonPrices,
  type SeasonPriceField,
  type SeasonPriceLimits,
  type SeasonPrices,
} from '../../../../convex/lib/seasonPricing';
import { centsFromText, priceFieldText } from '../../../../convex/lib/price';
import { slugify, slugTakenMessage } from '../../../../convex/lib/slugs';
import { ConvexOfflineError } from '../../core/data/convex';
import { AnswerAtPress } from '../../core/forms/answer-at-press';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import { NOT_CHECKED, type WebAddressCheck } from '../../core/forms/slug-availability';
import type { AlertTexts } from '../admin/alert-text';
import { priceRefusalOf, PRICES_UNAVAILABLE } from './season-price-text';

export { SEASON_FIELDS };
export type { SeasonField };

export interface SeasonTextModel {
  name: string;
  slug: string;
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  maxTeams: string;
  maxRosterSize: string;
  teamPrice: string;
  playerPrice: string;
}

export interface SeasonValues {
  name: string;
  slug: string;
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  /** Left out for no limit. */
  maxTeams?: number;
  /** Left out for no limit. */
  maxRosterSize?: number;
  /** Left out for no price. */
  teamPriceCents?: number;
  /** Left out for no price. */
  playerPriceCents?: number;
}

/** What `seasons.getPricing` answers; `undefined` until it has. */
export type SeasonPricing =
  { available: false } | ({ available: true; limits: SeasonPriceLimits } & SeasonPrices);

export type SeasonFormAlertKind = 'offline' | 'failed' | 'pricesUnavailable';

export const SEASON_FORM_ALERTS = {
  failed: {
    title: 'The season could not be created.',
    description: 'Check your connection and try again.',
  },
  pricesUnavailable: {
    title: 'The season could not be created.',
    description: PRICES_UNAVAILABLE,
  },
  offline: {
    description: "Your season details are still here. Try again when you're connected.",
  },
} as const satisfies AlertTexts<SeasonFormAlertKind>;

export type SeasonSubmitOutcome =
  | { sent: true; values: SeasonValues }
  | { sent: false; focus: SeasonField }
  | { sent: false; alert: SeasonFormAlertKind };

const RESERVED_SLUG = 'new';

interface ServerError {
  text: string;
  taken: string | null;
}

function inputErrorOf(failure: unknown): SeasonInputError | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  if (typeof data !== 'object' || data === null) return null;
  const { field, code, message } = data as Record<string, unknown>;
  if (typeof field !== 'string' || !(SEASON_FIELDS as readonly string[]).includes(field)) {
    return null;
  }
  if (typeof code !== 'string' || typeof message !== 'string') return null;
  return { field: field as SeasonField, code: code as SeasonInputError['code'], message };
}

const EMPTY: SeasonTextModel = {
  name: '',
  slug: '',
  startDate: '',
  endDate: '',
  registrationDeadline: '',
  maxTeams: '',
  maxRosterSize: '',
  teamPrice: '',
  playerPrice: '',
};

type PriceTexts = Pick<SeasonTextModel, SeasonPriceField>;

const NO_PRICES: PriceTexts = { teamPrice: '', playerPrice: '' };

function pricesFromText(text: PriceTexts) {
  return {
    teamPriceCents: centsFromText(text.teamPrice),
    playerPriceCents: centsFromText(text.playerPrice),
  };
}

/** The rules and messages are `convex/lib/seasonInput.ts`, which `seasons.create` applies again. */
export class SeasonForm {
  readonly model: WritableSignal<SeasonTextModel> = signal({ ...EMPTY });
  readonly fields: FieldTree<SeasonTextModel>;
  readonly slugEdited = signal(false);
  readonly submitting = signal(false);
  readonly alert = signal<SeasonFormAlertKind | null>(null);

  private readonly clientErrors: Signal<Partial<Record<SeasonField, SeasonInputError>>>;
  private readonly shown: Record<SeasonField, ShownUntilValid>;
  private readonly serverErrors: Record<SeasonField, WritableSignal<ServerError | null>>;

  readonly errors: Record<SeasonField, Signal<string | null>>;

  readonly takenSlug: Signal<string | null>;

  readonly slugAvailable: Signal<boolean>;

  readonly slugStatusReservesRoom: Signal<boolean>;

  readonly reservedParts: Signal<{ before: string; after: string } | null>;

  readonly pricesUnavailable: Signal<boolean>;
  readonly priceLimits: Signal<SeasonPriceLimits | undefined>;
  /** Blank and disabled while prices are unavailable; the typed text stays in `model` for when they are back. */
  readonly priceFields: Signal<Record<SeasonPriceField, FieldTree<string>>>;

  /** The price texts the season would be created with. */
  private readonly priceTexts: Signal<PriceTexts>;
  private pricesStarted = false;
  private readonly minimumRosterSize: () => number | undefined;
  private readonly slugAnswer: AnswerAtPress;

  constructor(
    minimumRosterSize: () => number | undefined = () => undefined,
    private readonly webAddress: WebAddressCheck = NOT_CHECKED,
    private readonly pricing: () => SeasonPricing | undefined = () => undefined,
  ) {
    this.minimumRosterSize = minimumRosterSize;
    this.slugAnswer = new AnswerAtPress(webAddress, () => this.model().slug);
    this.pricesUnavailable = computed(() => this.pricing()?.available === false);
    this.priceLimits = computed(() => {
      const pricing = this.pricing();
      return pricing?.available ? pricing.limits : undefined;
    });
    // `required` puts the attribute on the inputs; the messages are ours (`seasonInput.ts`), so the
    // form and `seasons.create` agree.
    this.fields = form(this.model, (path) => {
      required(path.name);
      required(path.slug);
      required(path.startDate);
      required(path.endDate);
      required(path.registrationDeadline);
    });
    const blankPrices = form(signal(NO_PRICES), (path) => disabled(path));
    this.priceFields = computed(() => (this.pricesUnavailable() ? blankPrices : this.fields));
    this.priceTexts = computed(() => (this.pricesUnavailable() ? NO_PRICES : this.model()));
    this.clientErrors = computed(() => {
      const m = this.model();
      const errors = checkSeasonFields({
        name: m.name,
        slug: m.slug,
        startDate: m.startDate,
        endDate: m.endDate,
        registrationDeadline: m.registrationDeadline,
        maxTeams: limitFromText(m.maxTeams),
        maxRosterSize: limitFromText(m.maxRosterSize),
        minimumRosterSize: this.minimumRosterSize(),
      });
      return {
        ...errors,
        ...checkSeasonPrices(pricesFromText(this.priceTexts()), this.priceLimits()),
      };
    });
    const sources: Record<SeasonField, () => unknown> = {
      name: () => this.model().name,
      slug: () => this.model().slug,
      startDate: () => this.model().startDate,
      endDate: () => this.model().endDate,
      registrationDeadline: () => this.model().registrationDeadline,
      maxTeams: () => this.model().maxTeams,
      maxRosterSize: () => this.model().maxRosterSize,
      teamPrice: () => this.priceTexts().teamPrice,
      playerPrice: () => this.priceTexts().playerPrice,
    };
    const slugChanged = () => this.fields.slug().dirty() || this.fields.name().dirty();
    const changed: Record<SeasonField, () => boolean> = {
      name: () => this.fields.name().dirty(),
      slug: slugChanged,
      startDate: () => this.fields.startDate().dirty(),
      endDate: () => this.fields.endDate().dirty(),
      registrationDeadline: () => this.fields.registrationDeadline().dirty(),
      maxTeams: () => this.fields.maxTeams().dirty(),
      maxRosterSize: () => this.fields.maxRosterSize().dirty(),
      teamPrice: () => this.fields.teamPrice().dirty(),
      playerPrice: () => this.fields.playerPrice().dirty(),
    };
    this.shown = Object.fromEntries(
      SEASON_FIELDS.map((field) => [
        field,
        new ShownUntilValid(() => this.clientErrors()[field] !== undefined, changed[field]),
      ]),
    ) as Record<SeasonField, ShownUntilValid>;
    this.serverErrors = Object.fromEntries(
      SEASON_FIELDS.map((field) => [field, this.untilChanged(sources[field])]),
    ) as Record<SeasonField, WritableSignal<ServerError | null>>;
    this.errors = Object.fromEntries(
      SEASON_FIELDS.map((field) => [field, this.shownError(field)]),
    ) as Record<SeasonField, Signal<string | null>>;
    this.takenSlug = computed(() =>
      this.shown.slug.shown()
        ? null
        : (this.serverErrors.slug()?.taken ?? this.takenBeforeSubmit()),
    );
    this.slugAvailable = computed(
      () => this.slugAnswer.answer() === 'available' && this.errors.slug() === null,
    );
    this.slugStatusReservesRoom = computed(() => this.errors.slug() === null);
    this.reservedParts = computed(() => {
      const message = this.errors.slug();
      if (message === null) return null;
      const at = message.indexOf(` ${RESERVED_SLUG},`) + 1;
      if (at === 0) return null;
      return { before: message.slice(0, at), after: message.slice(at + RESERVED_SLUG.length) };
    });
  }

  nameTyped(name: string): void {
    if (this.slugEdited()) return;
    this.model.update((m) => ({ ...m, name, slug: name.trim() === '' ? '' : slugify(name) }));
  }

  clear(): void {
    this.model.set({ ...EMPTY });
    this.slugEdited.set(false);
    this.fields().reset();
    this.slugAnswer.release();
    this.pricesStarted = false;
    this.startFromLatestPrices();
  }

  /** Fills the prices once, when their answer arrives, and leaves a price the organizer has typed. */
  startFromLatestPrices(): void {
    const pricing = this.pricing();
    if (this.pricesStarted || !pricing?.available) return;
    this.pricesStarted = true;
    this.model.update((m) => ({
      ...m,
      ...(!this.fields.teamPrice().dirty() && {
        teamPrice: priceFieldText(pricing.teamPriceCents),
      }),
      ...(!this.fields.playerPrice().dirty() && {
        playerPrice: priceFieldText(pricing.playerPriceCents),
      }),
    }));
  }

  left(field: SeasonField): void {
    this.shown[field].left();
    if (field === 'slug') this.webAddress.left();
  }

  async submit(
    online: boolean,
    send: (values: SeasonValues) => Promise<unknown>,
  ): Promise<SeasonSubmitOutcome> {
    this.alert.set(null);
    let firstInvalid: SeasonField | null = null;
    const errors = this.clientErrors();
    for (const field of SEASON_FIELDS) {
      this.shown[field].submitted();
      if (errors[field] !== undefined) firstInvalid ??= field;
    }
    if (firstInvalid) return { sent: false, focus: firstInvalid };

    const pressedOffline = !online;
    if (pressedOffline) return this.showAlert('offline');

    const m = this.model();
    const maxTeams = limitFromText(m.maxTeams);
    const maxRosterSize = limitFromText(m.maxRosterSize);
    const { teamPriceCents, playerPriceCents } = pricesFromText(this.priceTexts());
    const values: SeasonValues = {
      name: m.name.trim(),
      slug: m.slug,
      startDate: m.startDate,
      endDate: m.endDate,
      registrationDeadline: m.registrationDeadline,
      ...(maxTeams !== undefined && { maxTeams }),
      ...(maxRosterSize !== undefined && { maxRosterSize }),
      ...(teamPriceCents !== 0 && { teamPriceCents }),
      ...(playerPriceCents !== 0 && { playerPriceCents }),
    };
    this.slugAnswer.hold();
    this.submitting.set(true);
    try {
      await send(values);
    } catch (failure) {
      this.slugAnswer.release();
      return this.failed(failure, m.slug);
    } finally {
      this.submitting.set(false);
    }
    return { sent: true, values };
  }

  private failed(failure: unknown, slug: string): SeasonSubmitOutcome {
    if (failure instanceof ConvexOfflineError) return this.showAlert('offline');
    const refusal = inputErrorOf(failure);
    if (refusal) {
      this.serverErrors[refusal.field].set({
        text: refusal.message,
        taken: refusal.code === 'slugTaken' ? slug : null,
      });
      return { sent: false, focus: refusal.field };
    }
    const settingsRefused = priceRefusalOf(failure)?.kind === 'settings';
    return this.showAlert(settingsRefused ? 'pricesUnavailable' : 'failed');
  }

  private showAlert(alert: SeasonFormAlertKind): SeasonSubmitOutcome {
    this.alert.set(alert);
    return { sent: false, alert };
  }

  private takenBeforeSubmit(): string | null {
    return this.slugAnswer.answer() === 'taken' ? this.model().slug : null;
  }

  private untilChanged(value: () => unknown): WritableSignal<ServerError | null> {
    return linkedSignal<unknown, ServerError | null>({ source: value, computation: () => null });
  }

  private shownError(field: SeasonField): Signal<string | null> {
    return computed(() => {
      if (this.shown[field].shown()) return this.clientErrors()[field]?.message ?? null;
      const refused = this.serverErrors[field]()?.text;
      if (refused !== undefined) return refused;
      const taken = field === 'slug' ? this.takenBeforeSubmit() : null;
      return taken === null ? null : slugTakenMessage(taken);
    });
  }
}
