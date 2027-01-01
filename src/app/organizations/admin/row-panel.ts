import { DOCUMENT, Location } from '@angular/common';
import {
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import type { FormPanel } from '../../core/forms/form-panel';
import type { ConfirmAlertView } from './confirm-dialog';
import { heldRow } from './held-row';

interface RowPanelOptions<Row> {
  parameter: string;
  rows: () => readonly Row[] | undefined;
  idOf: (row: Row) => string;
  panel: () => FormPanel | undefined;
  focusWithoutRow: () => void;
  focusFailure: () => void;
}

const OPENED_FROM_LIST = { openedFromList: true };

const wasOpenedFromList = (state: unknown): boolean =>
  typeof state === 'object' && state !== null && 'openedFromList' in state;

export class RowPanel<Row> {
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly parameters = toSignal(this.route.queryParamMap, { requireSync: true });
  private readonly inAddress = computed(() => this.parameters().get(this.options.parameter));
  private readonly shownId = signal<string | null>(null);
  private readonly workingId = signal<string | null>(null);
  private closedByBack = false;

  readonly row: Signal<Row | null>;
  readonly isWorking = computed(() => this.workingId() !== null);
  readonly failure = signal<ConfirmAlertView | null>(null);
  readonly isGone = computed(() => {
    const id = this.shownId();
    return id !== null && id !== this.workingId() && this.has(id) === false;
  });

  constructor(private readonly options: RowPanelOptions<Row>) {
    this.row = heldRow(
      computed(() => options.rows() ?? []),
      options.idOf,
      this.shownId,
    );
    const answered = computed(() => options.rows() !== undefined);
    effect(() => {
      const id = this.inAddress();
      if (!answered()) return;
      untracked(() => (id === null ? this.closeForBack() : this.show(id)));
    });
  }

  open(row: Row): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [this.options.parameter]: this.options.idOf(row) },
      state: OPENED_FROM_LIST,
    });
  }

  closed(): void {
    const id = this.shownId();
    const byBack = this.closedByBack;
    this.closedByBack = false;
    this.shownId.set(null);
    if (id !== null && id !== this.workingId() && !this.has(id)) {
      this.afterRender(() => this.options.focusWithoutRow());
    }
    const next = this.inAddress();
    if (next === null) return;
    if (byBack) this.show(next);
    else this.leaveAddress();
  }

  started(row: Row): void {
    this.failure.set(null);
    this.workingId.set(this.options.idOf(row));
  }

  failed(row: Row, sayInPanel: () => boolean, onPage: ConfirmAlertView): void {
    this.workingId.set(null);
    if (this.destroyRef.destroyed || (this.shows(row) && sayInPanel())) return;
    const takesFocus = this.isFocusFree(row);
    this.failure.set(onPage);
    if (takesFocus) this.afterRender(() => this.options.focusFailure());
  }

  finished(row: Row, say: () => void, focusSaid?: () => void): void {
    const done = (takesFocus: boolean) => {
      this.workingId.set(null);
      say();
      if (focusSaid && takesFocus) this.afterRender(focusSaid);
    };
    if (!this.shows(row)) {
      done(this.isFocusFree(row));
      return;
    }
    this.options.panel()!.close({
      onClosed: () => done(true),
      returnFocus: focusSaid === undefined,
      whenOpenerGone: this.options.focusWithoutRow,
    });
  }

  private isFocusFree(row: Row): boolean {
    const holder = this.document.activeElement;
    return holder === this.document.body || holder === this.controlOf(row);
  }

  private shows(row: Row): boolean {
    const isOpen = !this.destroyRef.destroyed && this.options.panel()?.isOpen() === true;
    return isOpen && this.shownId() === this.options.idOf(row);
  }

  private show(id: string): void {
    if (this.closedByBack) return;
    if (!this.has(id)) {
      this.leaveAddress();
      return;
    }
    this.shownId.set(id);
    this.afterRender(() => {
      const control = this.row() && this.controlOf(this.row()!);
      if (control) this.options.panel()?.open(control);
    });
  }

  private closeForBack(): void {
    const panel = this.options.panel();
    if (!panel?.isOpen()) return;
    this.closedByBack = true;
    panel.close();
  }

  private leaveAddress(): void {
    if (wasOpenedFromList(this.location.getState())) this.location.back();
    else {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: {},
        replaceUrl: true,
      });
    }
  }

  private has(id: string): boolean | undefined {
    return this.options.rows()?.some((row) => this.options.idOf(row) === id);
  }

  private controlOf(row: Row): HTMLElement | undefined {
    const id = this.options.idOf(row);
    return [...this.host.querySelectorAll<HTMLElement>('[data-row]')].find(
      (control) => control.dataset['row'] === id,
    );
  }

  private afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.injector });
  }
}
