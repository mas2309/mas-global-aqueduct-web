import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { BudgetApi } from '../budget-api';
import { Entry } from '../budget.models';

export interface VoidDialogData {
  budgetId: string;
  entryId: string;
  title: string;
  /** Qué pasa con el valor del documento. */
  message: string;
}

/** Anula un documento con su motivo. El documento queda en la lista, con el motivo. */
@Component({
  selector: 'aq-void-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content>
        <p>{{ data.message }} El documento queda en la lista como anulado.</p>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Motivo</mat-label>
          <input matInput formControlName="reason" maxlength="300" autocomplete="off" />
          @if (form.controls.reason.invalid) {
            <mat-error>Indica el motivo</mat-error>
          }
        </mat-form-field>
        @if (error(); as message) {
          <p class="error" role="alert">{{ message }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancelar</button>
        <button mat-flat-button type="submit" [disabled]="saving()">Anular</button>
      </mat-dialog-actions>
    </form>
  `,
})
export class VoidDialog {
  private readonly api = inject(BudgetApi);
  private readonly dialogRef = inject<MatDialogRef<VoidDialog, Entry>>(MatDialogRef);
  protected readonly data = inject<VoidDialogData>(MAT_DIALOG_DATA);
  protected readonly form = inject(NonNullableFormBuilder).group({
    reason: ['', [Validators.required, Validators.pattern(/\S/)]],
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
    this.api
      .annul(this.data.budgetId, this.data.entryId, this.form.getRawValue().reason.trim())
      .subscribe({
        next: (entry) => this.dialogRef.close(entry),
        error: (error: unknown) => {
          this.saving.set(false);
          this.error.set(
            problemMessage(toProblem(error), {
              422: 'No se pudo anular: primero anula los documentos que salen de este.',
            }),
          );
        },
      });
  }
}
