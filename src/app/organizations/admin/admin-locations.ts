import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert, lucideMapPinOff, lucidePlus } from '@ng-icons/lucide';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { AddLocationForm } from './add-location-form';
import { AdminAlert } from './admin-alert';
import { AdminContext, bindAdminTitle } from './admin-context';
import { injectAdminTabOffline } from './admin-tab-offline';
import { NotSavedView } from '../../offline/not-saved-view';
import { PRIMARY_BUTTON } from './button-classes';
import { FormPanel } from '../../core/forms/form-panel';
import { LocationEditForm, type AdminLocation } from './location-edit-form';
import { LocationRow } from './location-row';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';

@Component({
  selector: 'app-admin-locations',
  imports: [
    NotSavedView,
    AddLocationForm,
    AdminAlert,
    FormPanel,
    HlmCard,
    HlmSkeleton,
    LocationEditForm,
    LocationRow,
    NgIcon,
  ],
  providers: [provideIcons({ lucideCircleAlert, lucideMapPinOff, lucidePlus })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'offline.hostClass()' },
  template: `
    @if (offline.shown()) {
      <app-not-saved-view body="signedIn" [retryHref]="offline.retryHref()" />
    } @else if (organization(); as organization) {
      <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div class="min-w-0">
          <p class="text-sm font-medium text-muted-foreground">{{ organization.name }}</p>
          <h1 class="mt-1 text-2xl font-semibold tracking-tight text-balance md:text-3xl">
            Locations
          </h1>
          <p class="mt-2 max-w-2xl text-sm text-muted-foreground">
            Where your leagues play. Changes show on your public page straight away.
          </p>
        </div>
        <button
          #addButton
          type="button"
          data-slot="button"
          aria-haspopup="dialog"
          [class]="primaryButton"
          (click)="startAdd(addButton)"
        >
          <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Add a location
        </button>
      </div>
      <section aria-labelledby="locations-heading" hlmCard size="bare" class="mt-6 overflow-hidden">
        <div
          class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
        >
          <h2 id="locations-heading" class="font-semibold">Locations</h2>
        </div>
        @if (notice(); as notice) {
          <div class="border-b border-border px-4 py-3 md:px-5">
            <app-admin-alert
              kind="success"
              [title]="notice.title"
              [description]="notice.description"
            />
          </div>
        }
        @if (failed()) {
          <div class="px-4 py-4 md:px-5">
            <app-admin-alert
              kind="error"
              title="The locations could not be loaded."
              description="Check your connection and try again."
            />
          </div>
        } @else if (rows(); as rows) {
          @if (rows.length > 0) {
            <ul id="locations-list" role="list" class="divide-y divide-border">
              @for (row of rows; track row.locationId) {
                <app-location-row [location]="row" (editRequested)="startEdit(row, $event)" />
              }
            </ul>
          } @else {
            <div class="flex flex-col items-center px-6 py-10 text-center">
              <span
                class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                ><ng-icon name="lucideMapPinOff" class="text-xl" aria-hidden="true"
              /></span>
              <p class="mt-4 font-medium">No locations yet</p>
              <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                Add the places where your leagues play. Each one appears on your public page.
              </p>
            </div>
          }
        } @else {
          <p role="status" class="sr-only">Loading the locations.</p>
          <div aria-hidden="true" class="divide-y divide-border">
            @for (placeholder of placeholders; track placeholder) {
              <div class="flex gap-3 px-4 py-3.5 md:px-5">
                <div hlmSkeleton aria-hidden="true" class="size-9 shrink-0 rounded-lg"></div>
                <div class="flex-1">
                  <div hlmSkeleton aria-hidden="true" class="rounded-md h-4 w-48 max-w-full"></div>
                  <div
                    hlmSkeleton
                    aria-hidden="true"
                    class="rounded-md mt-2 h-3.5 w-64 max-w-full"
                  ></div>
                </div>
              </div>
            }
          </div>
        }
      </section>
      <app-form-panel
        #addPanel
        panelId="add-location"
        heading="Add a location"
        [busy]="addForm()?.saving() ?? false"
      >
        <ng-template>
          <app-add-location-form
            [organizationId]="organization.organizationId"
            (cancelled)="addPanel.close()"
            (added)="added($event)"
          />
        </ng-template>
      </app-form-panel>
      <app-form-panel
        #editPanel
        panelId="edit-location"
        heading="Edit location"
        [busy]="editForm()?.saving() ?? false"
      >
        <ng-template>
          @if (editing(); as location) {
            <app-location-edit-form
              [location]="location"
              (cancelled)="editPanel.close()"
              (saved)="saved($event)"
            />
          }
        </ng-template>
      </app-form-panel>
    }
  `,
})
export class AdminLocations {
  private readonly context = inject(AdminContext);

  protected readonly organization = this.context.organization;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly placeholders = [1, 2, 3];

  private readonly list = injectQuery(api.locations.listForAdmin, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  protected readonly rows = computed(() => this.list.value());
  protected readonly failed = computed(() => this.list.error() !== undefined);
  protected readonly editing = signal<AdminLocation | null>(null);
  protected readonly notice = signal<{ title: string; description?: string } | null>(null);

  private readonly addPanel = viewChild<FormPanel>('addPanel');
  private readonly editPanel = viewChild<FormPanel>('editPanel');
  protected readonly addForm = viewChild(AddLocationForm);
  protected readonly editForm = viewChild(LocationEditForm);

  protected readonly offline = injectAdminTabOffline({
    section: 'locations',
    queries: () => [this.list],
  });

  constructor() {
    bindAdminTitle('Locations', { offline: this.offline.shown });
  }

  protected startAdd(opener: HTMLElement): void {
    this.notice.set(null);
    this.addPanel()?.open(opener);
  }

  protected startEdit(location: AdminLocation, opener: HTMLElement): void {
    this.notice.set(null);
    this.editing.set(location);
    this.editPanel()?.open(opener);
  }

  protected added(name: string): void {
    this.addPanel()?.close({
      onClosed: () =>
        this.notice.set({ title: `${name} added.`, description: 'It’s on your public page now.' }),
    });
  }

  protected saved(name: string): void {
    this.editPanel()?.close({ onClosed: () => this.notice.set({ title: `${name} saved.` }) });
  }
}
