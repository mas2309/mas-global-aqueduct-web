import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { DATEPICKER } from '../../../shared/ui/datepicker';
import { isoDate } from '../../reports/report.models';
import { BudgetApi } from '../budget-api';
import { Budget } from '../budget.models';

/** Aprueba el presupuesto con el acto que lo adoptó. Desde ahí solo cambia con modificaciones. */
@Component({
  selector: 'aq-approval-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    DATEPICKER,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Aprobar presupuesto {{ budget.year }}</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content>
        <p>
          Los valores iniciales quedan fijos: después solo cambian con adiciones, reducciones o
          traslados. No se puede deshacer.
        </p>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Acto de aprobación</mat-label>
          <input
            matInput
            formControlName="act"
            maxlength="150"
            placeholder="Acuerdo 006 de la junta directiva"
            autocomplete="off"
          />
          @if (form.controls.act.invalid) {
            <mat-error>Indica el acuerdo o la resolución</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Fecha del acto</mat-label>
          <input
            matInput
            [matDatepicker]="picker"
            formControlName="approvedOn"
            placeholder="dd/mm/aaaa"
          />
          <mat-datepicker-toggle matIconSuffix [for]="picker" />
          <mat-datepicker #picker />
          @if (form.controls.approvedOn.invalid) {
            <mat-error>Indica la fecha</mat-error>
          }
        </mat-form-field>
        @if (error(); as message) {
          <p class="error" role="alert">{{ message }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancelar</button>
        <button mat-flat-button type="submit" [disabled]="saving()">Aprobar</button>
      </mat-dialog-actions>
    </form>
  `,
})
export class ApprovalDialog {
  private readonly api = inject(BudgetApi);
  private readonly dialogRef = inject<MatDialogRef<ApprovalDialog, Budget>>(MatDialogRef);
  protected readonly budget = inject<Budget>(MAT_DIALOG_DATA);
  protected readonly form = inject(NonNullableFormBuilder).group({
    act: ['', [Validators.required, Validators.pattern(/\S/)]],
    approvedOn: [isoDate(new Date()), Validators.required],
  });
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { act, approvedOn } = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.api.approve(this.budget.id, act.trim(), approvedOn).subscribe({
      next: (budget) => this.dialogRef.close(budget),
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(
          problemMessage(toProblem(error), {
            422: 'No se pudo aprobar: debe tener ingresos y gastos, y los gastos no pueden superar los ingresos.',
          }),
        );
      },
    });
  }
}
