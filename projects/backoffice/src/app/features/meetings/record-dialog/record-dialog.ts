import { HttpClient, httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { map, Observable } from 'rxjs';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { Page } from '../../organizations/organization.models';
import { formatCode, Subscriber } from '../../subscribers/subscriber.models';
import { SUBSCRIBERS_URL } from '../../subscribers/subscribers-api';
import { MeetingRecord, MEETINGS_URL, Registration } from '../meeting.models';

/** Asistencia sin el recibo (con observación) o excusa de un suscriptor. */
export interface RecordDialogData {
  meetingId: string;
  kind: 'ATTENDANCE' | 'EXCUSE';
}

/** Busca al suscriptor y registra su asistencia manual o su excusa. Devuelve el registro. */
@Component({
  selector: 'aq-record-dialog',
  imports: [
    FormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ excuse ? 'Registrar excusa' : 'Registrar asistencia sin recibo' }}</h2>
    <mat-dialog-content>
      @if (selected(); as subscriber) {
        <p class="selected">
          <mat-icon aria-hidden="true">person</mat-icon>
          <strong>{{ formatCode(subscriber.code) }} · {{ subscriber.fullName }}</strong>
          <button mat-button type="button" (click)="selected.set(null)">Cambiar</button>
        </p>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>{{ excuse ? 'Motivo de la excusa' : 'Observación' }}</mat-label>
          <textarea
            matInput
            rows="3"
            maxlength="500"
            [ngModel]="notes()"
            (ngModelChange)="notes.set($event)"
          ></textarea>
          <mat-hint>{{
            excuse
              ? 'Queda pendiente hasta que el administrador la apruebe o la rechace'
              : 'Por qué se registra a mano, por ejemplo: olvidó el recibo'
          }}</mat-hint>
        </mat-form-field>
      } @else {
        <form class="search" role="search" (ngSubmit)="query.set(searchText().trim())">
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Buscar por nombre, documento o código</mat-label>
            <input
              matInput
              name="q"
              type="search"
              [ngModel]="searchText()"
              (ngModelChange)="searchText.set($event)"
              maxlength="100"
              cdkFocusInitial
            />
          </mat-form-field>
          <button mat-stroked-button type="submit">
            <mat-icon>search</mat-icon>
            Buscar
          </button>
        </form>
        @if (results.error()) {
          <p class="error" role="alert">No pudimos buscar los suscriptores.</p>
        } @else if (results.hasValue()) {
          <ul class="results">
            @for (subscriber of results.value().items; track subscriber.id) {
              <li>
                <span>{{ formatCode(subscriber.code) }} · {{ subscriber.fullName }}</span>
                <button mat-button type="button" (click)="selected.set(subscriber)">Elegir</button>
              </li>
            } @empty {
              <li class="muted">Ningún suscriptor coincide.</li>
            }
          </ul>
        }
      }
      <div aria-live="assertive">
        @if (error(); as message) {
          <p class="error">{{ message }}</p>
        }
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Cancelar</button>
      <button
        mat-flat-button
        type="button"
        [disabled]="saving() || !selected() || !notes().trim()"
        (click)="submit()"
      >
        Registrar
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .search {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-top: 8px;

      mat-form-field {
        flex: 1;
      }
    }
    .results {
      margin: 12px 0;
      padding: 0;
      list-style: none;

      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 6px 0;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
      }
    }
    .selected {
      display: flex;
      align-items: center;
      gap: 8px;
    }
  `,
})
export class RecordDialog {
  private readonly http = inject(HttpClient);
  private readonly dialogRef = inject<MatDialogRef<RecordDialog, MeetingRecord>>(MatDialogRef);
  private readonly data = inject<RecordDialogData>(MAT_DIALOG_DATA);

  protected readonly excuse = this.data.kind === 'EXCUSE';
  protected readonly searchText = signal('');
  /** Texto ya enviado; no se busca hasta que el usuario lo pide. */
  protected readonly query = signal('');
  protected readonly results = httpResource<Page<Subscriber>>(() =>
    this.query() ? { url: SUBSCRIBERS_URL, params: { q: this.query(), size: 5 } } : undefined,
  );
  protected readonly selected = signal<Subscriber | null>(null);
  protected readonly notes = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly formatCode = formatCode;

  protected submit(): void {
    const subscriber = this.selected();
    const notes = this.notes().trim();
    if (!subscriber || !notes || this.saving()) {
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    const base = `${MEETINGS_URL}/${this.data.meetingId}`;
    const request: Observable<MeetingRecord> = this.excuse
      ? this.http.post<MeetingRecord>(`${base}/excuses`, {
          subscriberId: subscriber.id,
          reason: notes,
          channel: 'WEB',
        })
      : this.http
          .post<Registration>(`${base}/attendance/manual`, {
            subscriberId: subscriber.id,
            notes,
            channel: 'WEB',
          })
          .pipe(map((registration) => registration.record));
    request.subscribe({
      next: (record) => this.dialogRef.close(record),
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(
          problemMessage(toProblem(error), {
            403: 'Tu rol no toma el llamado a lista.',
            422: this.excuse
              ? `${subscriber.fullName} ya asistió o ya tiene excusa, o la reunión ya no recibe excusas.`
              : 'El llamado a lista de esta reunión no está abierto.',
          }),
        );
      },
    });
  }
}
