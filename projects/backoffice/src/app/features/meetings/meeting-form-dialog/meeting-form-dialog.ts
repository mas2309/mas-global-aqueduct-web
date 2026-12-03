import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { MoneyInput } from '../../../shared/ui/money-input';
import { Meeting, MEETINGS_URL } from '../meeting.models';

/** Programa una reunión con su multa por inasistencia. Devuelve la reunión. */
@Component({
  selector: 'aq-meeting-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MoneyInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Programar reunión</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Motivo</mat-label>
          <input matInput formControlName="title" maxlength="150" />
          <mat-hint>Por ejemplo: Asamblea general ordinaria</mat-hint>
          @if (form.controls.title.hasError('required')) {
            <mat-error>Escribe el motivo de la reunión</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Fecha</mat-label>
          <input matInput type="date" formControlName="heldOn" />
          @if (form.controls.heldOn.hasError('required')) {
            <mat-error>Indica la fecha</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Multa por inasistencia</mat-label>
          <input matInput aqMoney formControlName="fineAmount" />
          <mat-hint>Vacía si la reunión no multa. Se cobra en la próxima factura</mat-hint>
          @if (
            form.controls.fineAmount.hasError('amount') || form.controls.fineAmount.hasError('min')
          ) {
            <mat-error>Escribe un valor en pesos, por ejemplo 20.000</mat-error>
          }
        </mat-form-field>
        <div aria-live="assertive">
          @if (error(); as message) {
            <p class="error">{{ message }}</p>
          }
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancelar</button>
        <button mat-flat-button type="submit" [disabled]="saving()">Programar</button>
      </mat-dialog-actions>
    </form>
  `,
})
export class MeetingFormDialog {
  private readonly http = inject(HttpClient);
  private readonly dialogRef = inject<MatDialogRef<MeetingFormDialog, Meeting>>(MatDialogRef);

  protected readonly form = inject(NonNullableFormBuilder).group({
    title: ['', [Validators.required, Validators.maxLength(150)]],
    heldOn: ['', Validators.required],
    fineAmount: [null as number | null, Validators.min(0)],
  });
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.saving()) {
      return;
    }
    const { title, heldOn, fineAmount } = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.http
      .post<Meeting>(MEETINGS_URL, { title: title.trim(), heldOn, fineAmount: fineAmount || null })
      .subscribe({
        next: (meeting) => this.dialogRef.close(meeting),
        error: (error: unknown) => {
          this.saving.set(false);
          this.error.set(
            problemMessage(toProblem(error), {
              403: 'Solo el administrador del prestador programa reuniones.',
            }),
          );
        },
      });
  }
}
