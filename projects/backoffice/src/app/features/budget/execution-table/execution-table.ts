import { CurrencyPipe, PercentPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { SERVICE_LABELS } from '../../../core/i18n/labels';
import {
  BudgetAmounts,
  BudgetRow,
  BudgetStatus,
  EXPENSE_GROUPS,
  GROUP_LABELS,
  INCOME_GROUPS,
} from '../budget.models';

/** Los rubros de ingresos o de gastos, agrupados, con lo presupuestado y lo ejecutado. */
@Component({
  selector: 'aq-execution-table',
  imports: [CurrencyPipe, PercentPipe, MatButtonModule, MatIconModule, MatTooltipModule],
  templateUrl: './execution-table.html',
  styleUrl: '../budget-tables.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExecutionTable {
  readonly rows = input.required<BudgetRow[]>();
  readonly totals = input.required<BudgetAmounts>();
  readonly income = input.required<boolean>();
  readonly status = input.required<BudgetStatus>();
  /** Muestra las acciones de cada rubro. */
  readonly editable = input(false);

  readonly edit = output<BudgetRow>();
  readonly remove = output<BudgetRow>();
  /** Expedir un certificado (gasto) o registrar un recaudo (ingreso). */
  readonly register = output<BudgetRow>();

  protected readonly serviceLabels = SERVICE_LABELS;
  protected readonly draft = computed(() => this.status() === 'DRAFT');
  /** Solo los grupos que tienen rubros. */
  protected readonly groups = computed(() =>
    (this.income() ? INCOME_GROUPS : EXPENSE_GROUPS)
      .map((group) => ({
        group,
        label: GROUP_LABELS[group],
        rows: this.rows().filter((row) => row.item.group === group),
      }))
      .filter(({ rows }) => rows.length > 0),
  );
  protected readonly columnCount = computed(() => (this.draft() ? 3 : this.income() ? 7 : 11));

  /** Adiciones, reducciones y traslados en un solo valor; el detalle va en el archivo para Excel. */
  protected changes(amounts: BudgetAmounts): number {
    return amounts.definitive - amounts.initial;
  }

  protected ratio(part: number, whole: number): number {
    return whole === 0 ? 0 : part / whole;
  }
}
