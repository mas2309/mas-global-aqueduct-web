import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { DATEPICKER } from '../../../shared/ui/datepicker';
import { MoneyInput } from '../../../shared/ui/money-input';
import { isoDate } from '../../reports/report.models';
import { BudgetApi } from '../budget-api';
import {
  Budget,
  BudgetGroup,
  BudgetRow,
  isIncome,
  Modification,
  ModificationLine,
  ModificationType,
} from '../budget.models';

export interface ModificationDialogData {
  budget: Budget;
  rows: BudgetRow[];
}

/**
 * Modifica el presupuesto aprobado. Los valores se escriben siempre en positivo: cada lado del formulario dice si
 * suman o restan. Lado A y lado B deben sumar lo mismo: ingresos y gastos, o contracréditos y créditos.
 */
@Component({
  selector: 'aq-modification-dialog',
  imports: [
    CurrencyPipe,
    MoneyInput,
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatIconModule,
    DATEPICKER,
  ],
  templateUrl: './modification-dialog.html',
  styleUrl: './modification-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModificationDialog {
  private readonly api = inject(BudgetApi);
  private readonly builder = inject(NonNullableFormBuilder);
  private readonly dialogRef = inject<MatDialogRef<ModificationDialog, Modification>>(MatDialogRef);
  protected readonly data = inject<ModificationDialogData>(MAT_DIALOG_DATA);
  protected readonly minDate = `${this.data.budget.year}-01-01`;
  protected readonly maxDate = [isoDate(new Date()), `${this.data.budget.year}-12-31`].sort()[0];

  protected readonly form = this.builder.group({
    type: ['TRANSFER' as ModificationType],
    date: [this.maxDate, Validators.required],
    act: ['', [Validators.required, Validators.pattern(/\S/)]],
    reason: ['', [Validators.required, Validators.pattern(/\S/)]],
    first: this.builder.array([this.line()]),
    second: this.builder.array([this.line()]),
  });
  private readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });

  protected readonly type = computed(() => this.value().type ?? 'TRANSFER');
  protected readonly sides = computed(() => {
    const expenses = this.data.rows.filter((row) => !isIncome(row.item));
    if (this.type() === 'TRANSFER') {
      return [
        { name: 'first' as const, title: 'Contracréditos (se quita de)', rows: expenses },
        { name: 'second' as const, title: 'Créditos (se pasa a)', rows: expenses },
      ];
    }
    const incomes = this.data.rows.filter((row) => isIncome(row.item));
    return [
      { name: 'first' as const, title: 'Ingresos', rows: incomes },
      { name: 'second' as const, title: 'Gastos', rows: expenses },
    ];
  });
  protected readonly totals = computed(() => ({
    first: sum(this.value().first),
    second: sum(this.value().second),
  }));
  protected readonly balanced = computed(() => {
    const { first, second } = this.totals();
    return Math.round((first - second) * 100) === 0;
  });
  /** El total de algún grupo cambia: lo aprueba una instancia distinta de la junta directiva. */
  protected readonly changesGroupTotals = computed(() => {
    const totals = new Map<BudgetGroup, number>();
    for (const line of this.signedLines()) {
      const group = this.data.rows.find((row) => row.item.id === line.itemId)?.item.group;
      if (group) {
        totals.set(group, (totals.get(group) ?? 0) + line.amount);
      }
    }
    return [...totals.values()].some((total) => Math.round(total * 100) !== 0);
  });
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected add(side: 'first' | 'second'): void {
    this.form.controls[side].push(this.line());
  }

  protected remove(side: 'first' | 'second', index: number): void {
    this.form.controls[side].removeAt(index);
  }

  /** Cambiar el tipo cambia qué rubros admite cada lado: se empieza de nuevo. */
  protected resetLines(): void {
    for (const side of [this.form.controls.first, this.form.controls.second]) {
      side.clear();
      side.push(this.line());
    }
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const lines = this.signedLines();
    if (!this.balanced()) {
      this.error.set('Los dos lados deben sumar lo mismo.');
      return;
    }
    if (new Set(lines.map((line) => line.itemId)).size !== lines.length) {
      this.error.set('Cada rubro puede aparecer una sola vez.');
      return;
    }
    const value = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.api
      .modify(this.data.budget.id, {
        type: value.type,
        date: value.date,
        act: value.act.trim(),
        reason: value.reason.trim(),
        lines,
      })
      .subscribe({
        next: (modification) => this.dialogRef.close(modification),
        error: (error: unknown) => {
          this.saving.set(false);
          this.error.set(
            problemMessage(toProblem(error), {
              422: 'No se pudo modificar: a un rubro no se le puede quitar más de lo que tiene disponible.',
            }),
          );
        },
      });
  }

  private signedLines(): ModificationLine[] {
    const { type, first = [], second = [] } = this.value();
    const signed = (lines: typeof first, negative: boolean) =>
      lines
        .map((line) => ({
          itemId: line.itemId ?? '',
          amount: (negative ? -1 : 1) * (line.amount ?? 0),
        }))
        .filter((line) => line.itemId !== '');
    return [...signed(first, type !== 'ADDITION'), ...signed(second, type === 'REDUCTION')];
  }

  private line() {
    return this.builder.group({
      itemId: ['', Validators.required],
      amount: [0, [Validators.required, Validators.min(0.01)]],
    });
  }
}

function sum(lines: { amount?: number | null }[] = []): number {
  return lines.reduce((total, line) => total + (line.amount ?? 0), 0);
}
