import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { MoneyInput } from '../../../shared/ui/money-input';
import { ScheduledCharge } from '../invoice.models';
import { InvoicesApi } from '../invoices-api';

/**
 * Registra un otro cobro para la próxima factura de un suscriptor (la multa por no asistir a una reunión). Recibe
 * el id del suscriptor y devuelve el cobro programado.
 */
@Component({
  selector: 'aq-scheduled-charge-dialog',
  imports: [
    MoneyInput,
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Otro cobro para la próxima factura</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content>
        <p class="muted">
          La próxima factura del suscriptor ya lo trae entre los otros cobros. El fontanero no tiene
          que digitarlo y no lo puede quitar.
        </p>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Concepto</mat-label>
          <input
            matInput
            formControlName="description"
            maxlength="100"
            autocomplete="off"
            cdkFocusInitial
          />
          <mat-hint>Por ejemplo: Inasistencia a reunión</mat-hint>
          @if (form.controls.description.invalid) {
            <mat-error>Indica el concepto</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Valor</mat-label>
          <span matTextPrefix>$&nbsp;</span>
          <input matInput aqMoney min="0" formControlName="amount" />
          @if (form.controls.amount.invalid) {
            <mat-error>Debe ser mayor que cero</mat-error>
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
        <button mat-flat-button type="submit" [disabled]="saving()">Agregar cobro</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    mat-form-field {
      margin-top: 12px;
    }
  `,
})
export class ScheduledChargeDialog {
  private readonly api = inject(InvoicesApi);
  private readonly dialogRef =
    inject<MatDialogRef<ScheduledChargeDialog, ScheduledCharge>>(MatDialogRef);
  private readonly subscriberId = inject<string>(MAT_DIALOG_DATA);

  protected readonly form = inject(NonNullableFormBuilder).group({
    description: ['', [Validators.required, Validators.maxLength(100)]],
    amount: [0, [Validators.required, Validators.min(1)]],
  });
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected submit(): void {
    const description = this.form.controls.description.value.trim();
    if (this.form.invalid || description === '') {
      this.form.controls.description.setValue(description);
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.api
      .scheduleCharge({
        subscriberId: this.subscriberId,
        description,
        amount: this.form.controls.amount.value,
      })
      .subscribe({
        next: (charge) => this.dialogRef.close(charge),
        error: (error: unknown) => {
          this.saving.set(false);
          this.error.set(
            problemMessage(toProblem(error), {
              400: 'Revisa el concepto y el valor.',
              403: 'Tu rol solo permite consultar.',
            }),
          );
        },
      });
  }
}
