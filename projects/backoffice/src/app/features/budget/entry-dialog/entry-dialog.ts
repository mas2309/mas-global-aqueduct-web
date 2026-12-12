import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { DATEPICKER } from '../../../shared/ui/datepicker';
import { MoneyInput } from '../../../shared/ui/money-input';
import { isoDate } from '../../reports/report.models';
import { BudgetApi } from '../budget-api';
import { Budget, Entry, EntryStage, STAGES, textOrNull } from '../budget.models';

export interface EntryDialogData {
  budget: Budget;
  stage: EntryStage;
  /** El rubro, en certificados y recaudos; el documento del paso anterior, en los demás. */
  sourceId: string;
  /** De dónde sale, para mostrarlo. */
  source: string;
  /** Lo máximo que se puede registrar; `null` en recaudos, que no tienen tope. */
  balance: number | null;
  minDate?: string;
  description?: string;
  /** Aclaración sobre lo que pasa al registrar. */
  hint?: string;
}

/** Registra un documento de la ejecución: certificado, registro, obligación, pago o recaudo. */
@Component({
  selector: 'aq-entry-dialog',
  imports: [
    CurrencyPipe,
    MoneyInput,
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    DATEPICKER,
  ],
  templateUrl: './entry-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EntryDialog {
  private readonly api = inject(BudgetApi);
  private readonly dialogRef = inject<MatDialogRef<EntryDialog, Entry>>(MatDialogRef);
  protected readonly data = inject<EntryDialogData>(MAT_DIALOG_DATA);
  protected readonly title = STAGES[this.data.stage].action;
  /** Desde la obligación, el beneficiario es el del registro. */
  protected readonly asksThirdParty =
    this.data.stage === 'COMMITMENT' || this.data.stage === 'COLLECTION';
  protected readonly thirdPartyLabel =
    this.data.stage === 'COMMITMENT' ? 'Beneficiario' : 'Quién paga (opcional)';
  /** Del 1 de enero (o el documento anterior) al 31 de diciembre, sin fechas futuras. */
  protected readonly minDate = this.data.minDate ?? `${this.data.budget.year}-01-01`;
  protected readonly maxDate = earliest(isoDate(new Date()), `${this.data.budget.year}-12-31`);

  protected readonly form = inject(NonNullableFormBuilder).group({
    date: [this.maxDate, Validators.required],
    amount: [
      this.data.balance ?? 0,
      [
        Validators.required,
        Validators.min(0.01),
        ...(this.data.balance === null ? [] : [Validators.max(this.data.balance)]),
      ],
    ],
    description: [this.data.description ?? '', [Validators.required, Validators.pattern(/\S/)]],
    thirdPartyName: ['', this.data.stage === 'COMMITMENT' ? Validators.pattern(/\S/) : []],
    thirdPartyDocument: [''],
  });
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    if (this.data.stage === 'COMMITMENT') {
      this.form.controls.thirdPartyName.addValidators(Validators.required);
      this.form.controls.thirdPartyName.updateValueAndValidity();
    }
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.api
      .register(this.data.budget.id, {
        stage: this.data.stage,
        sourceId: this.data.sourceId,
        date: value.date,
        amount: value.amount,
        description: value.description.trim(),
        thirdPartyName: textOrNull(value.thirdPartyName),
        thirdPartyDocument: textOrNull(value.thirdPartyDocument),
      })
      .subscribe({
        next: (entry) => this.dialogRef.close(entry),
        error: (error: unknown) => {
          this.saving.set(false);
          this.error.set(
            problemMessage(toProblem(error), {
              422: 'No se pudo registrar: el valor supera el saldo disponible o la fecha no corresponde. Actualiza la página y revisa el saldo.',
            }),
          );
        },
      });
  }
}

/** Las fechas ISO se comparan como texto. */
function earliest(a: string, b: string): string {
  return a < b ? a : b;
}
