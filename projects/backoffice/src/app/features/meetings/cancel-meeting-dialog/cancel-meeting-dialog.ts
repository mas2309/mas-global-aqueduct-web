import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { Meeting, MEETINGS_URL } from '../meeting.models';

/** Cancela una reunión que no fue válida: no genera multas. Devuelve la reunión. */
@Component({
  selector: 'aq-cancel-meeting-dialog',
  imports: [FormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Cancelar «{{ meeting.title }}»</h2>
    <mat-dialog-content>
      <p>
        La reunión queda cancelada y no genera multas. No se puede deshacer y los registros de
        asistencia se conservan.
      </p>
      <mat-form-field appearance="outline" class="full-width">
        <mat-label>Motivo</mat-label>
        <textarea
          matInput
          rows="3"
          maxlength="500"
          [ngModel]="reason()"
          (ngModelChange)="reason.set($event)"
          cdkFocusInitial
        ></textarea>
        <mat-hint>Por ejemplo: no hubo quórum</mat-hint>
      </mat-form-field>
      <div aria-live="assertive">
        @if (error(); as message) {
          <p class="error">{{ message }}</p>
        }
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Volver</button>
      <button
        mat-flat-button
        type="button"
        class="danger"
        [disabled]="saving() || !reason().trim()"
        (click)="submit()"
      >
        Cancelar reunión
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .danger {
      --mat-button-filled-container-color: var(--mat-sys-error);
      --mat-button-filled-label-text-color: var(--mat-sys-on-error);
    }
  `,
})
export class CancelMeetingDialog {
  private readonly http = inject(HttpClient);
  private readonly dialogRef = inject<MatDialogRef<CancelMeetingDialog, Meeting>>(MatDialogRef);
  protected readonly meeting = inject<Meeting>(MAT_DIALOG_DATA);

  protected readonly reason = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected submit(): void {
    const reason = this.reason().trim();
    if (!reason || this.saving()) {
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.http.post<Meeting>(`${MEETINGS_URL}/${this.meeting.id}/cancel`, { reason }).subscribe({
      next: (cancelled) => this.dialogRef.close(cancelled),
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(
          problemMessage(toProblem(error), {
            403: 'Solo el administrador del prestador cancela reuniones.',
            422: 'Una reunión liquidada no se puede cancelar.',
          }),
        );
      },
    });
  }
}
