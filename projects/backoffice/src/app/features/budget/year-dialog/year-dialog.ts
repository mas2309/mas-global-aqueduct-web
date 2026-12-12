import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { BudgetApi } from '../budget-api';
import { Budget } from '../budget.models';

/** Crea el borrador del presupuesto de un año. */
@Component({
  selector: 'aq-year-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Nuevo presupuesto</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content>
        <p>Queda en borrador: agrega los rubros y apruébalo cuando esté completo.</p>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Año</mat-label>
          <input matInput type="number" formControlName="year" min="2000" max="2100" />
          @if (form.controls.year.invalid) {
            <mat-error>Indica un año entre 2000 y 2100</mat-error>
          }
        </mat-form-field>
        @if (error(); as message) {
          <p class="error" role="alert">{{ message }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancelar</button>
        <button mat-flat-button type="submit" [disabled]="saving()">Crear</button>
      </mat-dialog-actions>
    </form>
  `,
})
export class YearDialog {
  private readonly api = inject(BudgetApi);
  private readonly dialogRef = inject<MatDialogRef<YearDialog, Budget>>(MatDialogRef);
  protected readonly form = inject(NonNullableFormBuilder).group({
    year: [
      new Date().getFullYear(),
      [Validators.required, Validators.min(2000), Validators.max(2100)],
    ],
  });
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.api.create(this.form.getRawValue().year).subscribe({
      next: (budget) => this.dialogRef.close(budget),
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(
          problemMessage(toProblem(error), { 409: 'Ya hay un presupuesto para ese año.' }),
        );
      },
    });
  }
}
