import { CurrencyPipe, DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { SessionStore } from '../../../core/auth/session-store';
import { MeetingFormDialog } from '../meeting-form-dialog/meeting-form-dialog';
import {
  Meeting,
  MEETING_STATUS_LABELS,
  MEETING_STATUSES,
  MeetingStatus,
  MEETINGS_URL,
  MeetingSummary,
} from '../meeting.models';

/** Reuniones del prestador, de la más reciente a la más antigua. */
@Component({
  selector: 'aq-meeting-list',
  imports: [
    CurrencyPipe,
    DatePipe,
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div>
          <h1>Reuniones</h1>
          <span class="muted"
            >Llamado a lista con el QR del recibo y multa a quien no asiste sin excusa</span
          >
        </div>
        @if (session.canAdministerOrganization()) {
          <button mat-flat-button (click)="schedule()">
            <mat-icon>add</mat-icon>
            Programar reunión
          </button>
        }
      </header>

      <mat-form-field appearance="outline" subscriptSizing="dynamic" class="filter">
        <mat-label>Estado</mat-label>
        <mat-select [ngModel]="status()" (ngModelChange)="status.set($event)">
          <mat-option [value]="null">Todas</mat-option>
          @for (option of statuses; track option) {
            <mat-option [value]="option">{{ statusLabels[option] }}</mat-option>
          }
        </mat-select>
      </mat-form-field>

      @if (meetings.isLoading()) {
        <mat-progress-bar mode="indeterminate" aria-label="Cargando reuniones" />
      }
      @if (meetings.error()) {
        <div class="state" role="alert">
          <p>No pudimos cargar las reuniones.</p>
          <button mat-stroked-button (click)="meetings.reload()">Reintentar</button>
        </div>
      } @else if (meetings.hasValue()) {
        @if (meetings.value().length === 0) {
          <div class="state">
            <mat-icon aria-hidden="true">how_to_reg</mat-icon>
            <p>No hay reuniones con este filtro.</p>
          </div>
        } @else {
          <table class="meetings" aria-label="Reuniones">
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Motivo</th>
                <th scope="col">Multa</th>
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              @for (meeting of meetings.value(); track meeting.id) {
                <tr>
                  <td>{{ meeting.heldOn | date: 'mediumDate' }}</td>
                  <td>
                    <a [routerLink]="['/reuniones', meeting.id]">{{ meeting.title }}</a>
                  </td>
                  <td>
                    @if (meeting.fineAmount > 0) {
                      {{ meeting.fineAmount | currency: 'COP' : 'symbol-narrow' : '1.0-0' }}
                    } @else {
                      Sin multa
                    }
                  </td>
                  <td>
                    <span class="chip" [class.open]="meeting.status === 'OPEN'">{{
                      statusLabels[meeting.status]
                    }}</span>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      }
    </section>
  `,
  styles: `
    .filter {
      margin-bottom: 16px;
    }
    .meetings {
      width: 100%;
      border-collapse: collapse;

      th,
      td {
        padding: 8px;
        text-align: left;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
      }
    }
    .chip.open {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
  `,
})
export class MeetingList {
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly session = inject(SessionStore);

  protected readonly status = signal<MeetingStatus | null>(null);
  protected readonly meetings = httpResource<MeetingSummary[]>(() => {
    const status = this.status();
    const params: Record<string, string> = status ? { status } : {};
    return { url: MEETINGS_URL, params };
  });

  protected readonly statuses = MEETING_STATUSES;
  protected readonly statusLabels = MEETING_STATUS_LABELS;

  protected schedule(): void {
    this.dialog
      .open<MeetingFormDialog, void, Meeting>(MeetingFormDialog, { width: '480px' })
      .afterClosed()
      .subscribe((scheduled) => {
        if (scheduled) {
          void this.router.navigate(['/reuniones', scheduled.id]);
        }
      });
  }
}
