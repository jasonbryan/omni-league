import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  viewChild,
  type OnInit,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import type { StatField } from '../../../../convex/lib/sports';
import { injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { PlayerPriceBadge } from '../../teams/player-price-badge';
import { Checkbox } from '../../ui/checkbox';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { STICKY_FOOTER_CLEARANCE, StickyFooter } from '../admin/sticky-footer';
import { StickyFooterFocus } from '../admin/sticky-footer-focus';
import {
  StatLinesDraft,
  type SavedStatLines,
  type StatLineArgs,
  type StatLinesFocus,
  type TeamStatLines,
} from './stat-lines-draft';
import { STAT_LINES_TEXTS, keptLineText } from './stat-lines-text';

/** Who played for one team, and their numbers. The component that shows it sends them. */
@Component({
  selector: 'app-stat-lines-form',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    Checkbox,
    FormField,
    HlmFieldImports,
    HlmInputImports,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
    PlayerPriceBadge,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <form
      appStickyFooterFocus
      novalidate
      class="pt-2 pb-4 md:pb-0"
      [attr.aria-label]="'Stat lines of ' + team().name"
      (submit)="submit($event)"
    >
      @if (draft.alert(); as kind) {
        @if (kind === 'offline') {
          <app-admin-offline-alert #formAlert [description]="texts.save.offline" class="mb-4" />
        } @else {
          <app-admin-alert
            #formAlert
            kind="error"
            [title]="texts.save.failed"
            [description]="draft.refusal() ?? texts.checkConnection"
            class="mb-4"
          />
        }
      }
      <div hlmFieldGroup [class]="clearanceClass">
        <p class="text-sm text-muted-foreground">
          Check each player who played.{{ fields().length > 0 ? ' A blank stat counts as 0.' : '' }}
        </p>
        @for (player of players(); track player.rosterEntryId) {
          @let id = player.rosterEntryId;
          @let row = draft.model()[id];
          @let refused = draft.playerError(id);
          <div role="group" data-slot="stat-player" [attr.aria-labelledby]="idOf(id) + '-label'">
            <div hlmField orientation="horizontal">
              <app-checkbox
                [controlId]="idOf(id)"
                [checked]="player.active && row.played"
                [disabled]="!player.active"
                [describedBy]="describedBy(player, refused)"
                [showInvalid]="refused !== null"
                (checkedChange)="draft.setPlayed(id, $event)"
              />
              <div hlmFieldContent>
                <label hlmFieldLabel class="flex-wrap" [id]="idOf(id) + '-label'" [for]="idOf(id)">
                  <span class="wrap-anywhere"
                    >{{ player.name }}<span class="sr-only"> played</span></span
                  >
                  @if (!player.active) {
                    <app-player-price-badge state="due" />
                  }
                </label>
                @if (!player.active) {
                  <p hlmFieldDescription [id]="idOf(id) + '-due'">{{ texts.paymentDue }}</p>
                }
              </div>
            </div>
            @if (refused !== null) {
              <div hlmFieldError tabindex="-1" class="mt-2" [id]="idOf(id) + '-error'">
                <ng-icon
                  name="lucideCircleAlert"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                />
                <span>{{ refused }}</span>
              </div>
            }
            @if (player.active && row.played && fields().length > 0) {
              <div
                data-slot="stat-fields"
                class="mt-3 grid grid-cols-2 gap-3 @sm/field-group:grid-cols-4"
              >
                @for (field of fields(); track field.key) {
                  @let error = draft.statError(id, field.key);
                  @let box = draft.fields[id]?.stats?.[field.key];
                  @if (box) {
                    <div
                      hlmField
                      [attr.data-invalid]="error ? 'true' : null"
                      [attr.data-matches-spartan-invalid]="error ? 'true' : null"
                    >
                      <label hlmFieldLabel [for]="idOf(id, field.key)">{{ field.label }}</label>
                      <input
                        hlmInput
                        type="text"
                        inputmode="numeric"
                        autocomplete="off"
                        [id]="idOf(id, field.key)"
                        [formField]="box"
                        [attr.aria-describedby]="error ? idOf(id, field.key) + '-error' : null"
                        [attr.aria-invalid]="error ? 'true' : null"
                        [attr.data-invalid]="error ? 'true' : null"
                        [attr.data-matches-spartan-invalid]="error ? 'true' : null"
                        (blur)="draft.left(id, field.key)"
                      />
                      @if (error) {
                        <div hlmFieldError [id]="idOf(id, field.key) + '-error'">{{ error }}</div>
                      }
                    </div>
                  }
                }
              </div>
            }
          </div>
        }
        @if (kept().length > 0) {
          <div data-slot="kept-lines" class="text-sm">
            <p class="text-muted-foreground">{{ texts.kept }}</p>
            <ul role="list" class="mt-1 flex flex-col gap-1">
              @for (line of kept(); track line.rosterEntryId) {
                <li class="wrap-anywhere">{{ keptText(line) }}</li>
              }
            </ul>
          </div>
        }
      </div>
      <div appStickyFooter>
        <div class="flex flex-wrap gap-2">
          <button
            type="submit"
            appMousePressKeepsFocus
            data-slot="button"
            [class]="primaryButton"
            [class.opacity-50]="!online() && !draft.submitting()"
            [attr.aria-disabled]="draft.submitting() || !online() ? 'true' : null"
          >
            @if (draft.submitting()) {
              <hlm-spinner data-icon="inline-start" />Saving…
            } @else {
              Save
            }
          </button>
          <button
            type="button"
            data-slot="button"
            [class]="outlineButton"
            [attr.aria-disabled]="draft.submitting() ? 'true' : null"
            (click)="cancel()"
          >
            Cancel
          </button>
        </div>
      </div>
      <p role="status" class="sr-only">
        {{ draft.submitting() ? 'Saving the stat lines.' : '' }}
      </p>
    </form>
  `,
})
export class StatLinesForm implements OnInit {
  readonly team = input.required<TeamStatLines>();
  readonly fields = input.required<readonly StatField[]>();
  /** Starts every control's id, so two forms on one page keep theirs apart. */
  readonly idPrefix = input.required<string>();
  readonly send = input.required<(args: StatLineArgs) => Promise<SavedStatLines>>();
  readonly saved = output<SavedStatLines>();
  readonly cancelled = output();

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly formAlert = viewChild<AdminAlert | AdminOfflineAlert>('formAlert');

  protected readonly online = injectOnline();
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;
  protected readonly texts = STAT_LINES_TEXTS;

  protected readonly draft = new StatLinesDraft(
    () => this.team(),
    () => this.fields(),
  );

  /** The lines a save leaves as they are, because their players are not active on the team now. */
  protected readonly kept = computed(() => {
    const { editor, lines } = this.team();
    const active = new Set(
      editor?.entries.filter((entry) => entry.active).map((entry) => entry.rosterEntryId),
    );
    return lines.filter(({ rosterEntryId }) => !active.has(rosterEntryId));
  });
  protected readonly players = computed(() => {
    const kept = new Set(this.kept().map(({ rosterEntryId }) => rosterEntryId));
    const entries = this.team().editor?.entries ?? [];
    return entries.filter(({ rosterEntryId }) => !kept.has(rosterEntryId));
  });
  private readonly activePlayers = computed(() =>
    this.players()
      .filter(({ active }) => active)
      .map(({ rosterEntryId }) => rosterEntryId),
  );

  ngOnInit(): void {
    this.draft.open();
    this.focusAfterRender(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('[role="checkbox"]:enabled, button[type="submit"]')
        ?.focus(),
    );
  }

  protected idOf(rosterEntryId: string, stat?: string): string {
    return [this.idPrefix(), rosterEntryId, stat].filter(Boolean).join('-');
  }

  protected describedBy(
    { rosterEntryId, active }: { rosterEntryId: string; active: boolean },
    refused: string | null,
  ): string | null {
    const id = this.idOf(rosterEntryId);
    const ids = [...(active ? [] : [`${id}-due`]), ...(refused === null ? [] : [`${id}-error`])];
    return ids.length > 0 ? ids.join(' ') : null;
  }

  protected keptText(line: TeamStatLines['lines'][number]): string {
    return keptLineText(this.fields(), line);
  }

  protected cancel(): void {
    if (!this.draft.submitting()) this.cancelled.emit();
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.draft.submitting()) return;
    const outcome = await this.draft.submit(this.online(), () => this.activePlayers(), this.send());
    if (outcome.sent) this.saved.emit(outcome.saved);
    else this.focusAfterRender(() => this.focusOn(outcome.focus));
  }

  private focusOn(focus: StatLinesFocus): void {
    if (focus.kind === 'alert') return this.formAlert()?.focus();
    const { rosterEntryId, field } = focus;
    const id = field ? this.idOf(rosterEntryId, field) : `${this.idOf(rosterEntryId)}-error`;
    this.host.nativeElement.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.focus();
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
