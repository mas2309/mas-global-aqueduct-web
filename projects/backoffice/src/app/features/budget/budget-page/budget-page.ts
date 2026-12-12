import { CurrencyPipe, DatePipe, PercentPipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { filter, Observable, switchMap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session-store';
import { SERVICE_LABELS } from '../../../core/i18n/labels';
import { Notifier } from '../../../core/ui/notifier';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog';
import { DATEPICKER } from '../../../shared/ui/datepicker';
import { saveFile } from '../../../shared/ui/save-file';
import { ApprovalDialog } from '../approval-dialog/approval-dialog';
import { BudgetApi } from '../budget-api';
import {
  Budget,
  BudgetExecution,
  BudgetItem,
  BudgetRow,
  BUDGETS_URL,
  Entry,
  EntryStage,
  isIncome,
  Modification,
  STAGES,
  STATUS_LABELS,
} from '../budget.models';
import { EntryDialog, EntryDialogData } from '../entry-dialog/entry-dialog';
import { EntryList } from '../entry-list/entry-list';
import { ExecutionTable } from '../execution-table/execution-table';
import { ItemDialog, ItemDialogData } from '../item-dialog/item-dialog';
import {
  ModificationDialog,
  ModificationDialogData,
} from '../modification-dialog/modification-dialog';
import { ModificationList } from '../modification-list/modification-list';
import { YearDialog } from '../year-dialog/year-dialog';

type View = 'EXECUTION' | 'MODIFICATIONS' | EntryStage;

/** Presupuesto del prestador: se arma, se aprueba y se ejecuta desde aquí. */
@Component({
  selector: 'aq-budget-page',
  imports: [
    CurrencyPipe,
    DatePipe,
    PercentPipe,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    DATEPICKER,
    EntryList,
    ExecutionTable,
    ModificationList,
  ],
  templateUrl: './budget-page.html',
  styleUrl: './budget-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BudgetPage {
  private readonly api = inject(BudgetApi);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  protected readonly session = inject(SessionStore);

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly serviceLabels = SERVICE_LABELS;
  protected readonly stages: readonly { stage: EntryStage; label: string }[] = (
    ['CERTIFICATE', 'COMMITMENT', 'OBLIGATION', 'PAYMENT', 'COLLECTION'] as const
  ).map((stage) => ({ stage, label: STAGES[stage].plural }));

  private readonly selectedId = signal<string | null>(null);
  /** Fecha de corte; vacía para todo el año. */
  protected readonly until = signal('');
  protected readonly view = signal<View>('EXECUTION');

  protected readonly budgets = httpResource<Budget[]>(() =>
    this.session.organization()?.organizationId ? BUDGETS_URL : undefined,
  );
  /** El elegido o, por defecto, el del año en curso; si no hay, el más reciente. */
  protected readonly budget = computed(() => {
    const budgets = this.budgets.hasValue() ? this.budgets.value() : [];
    return (
      budgets.find((budget) => budget.id === this.selectedId()) ??
      budgets.find((budget) => budget.year === new Date().getFullYear()) ??
      budgets.at(0) ??
      null
    );
  });
  private readonly budgetId = computed(() => this.budget()?.id);
  protected readonly execution = httpResource<BudgetExecution>(() => {
    const budgetId = this.budgetId();
    if (!budgetId) {
      return undefined;
    }
    const until = this.until();
    const url = `${BUDGETS_URL}/${budgetId}/execution`;
    return until ? { url, params: { until } } : { url };
  });

  /** El paso elegido; `null` en las vistas que no son una lista de documentos. */
  protected readonly stage = computed<EntryStage | null>(() => {
    const view = this.view();
    return view === 'EXECUTION' || view === 'MODIFICATIONS' ? null : view;
  });
  protected readonly canEdit = computed(
    () => this.session.canAdministerOrganization() && this.budget()?.status !== 'CLOSED',
  );
  /** Con un corte puesto los saldos no son los de hoy: se consulta, no se registra. */
  protected readonly canExecute = computed(() => this.canEdit() && this.until() === '');
  protected readonly yearIsOver = computed(
    () => (this.budget()?.year ?? Infinity) < new Date().getFullYear(),
  );

  protected incomeRows(execution: BudgetExecution): BudgetRow[] {
    return execution.rows.filter((row) => isIncome(row.item));
  }

  protected expenseRows(execution: BudgetExecution): BudgetRow[] {
    return execution.rows.filter((row) => !isIncome(row.item));
  }

  protected itemsOf(execution: BudgetExecution): BudgetItem[] {
    return execution.rows.map((row) => row.item);
  }

  protected ratio(part: number, whole: number): number {
    return whole === 0 ? 0 : part / whole;
  }

  protected select(budgetId: string): void {
    this.selectedId.set(budgetId);
    this.until.set('');
    this.view.set('EXECUTION');
  }

  protected create(): void {
    this.dialog
      .open<YearDialog, void, Budget>(YearDialog, { width: '440px' })
      .afterClosed()
      .subscribe((created) => {
        if (created) {
          this.select(created.id);
          this.budgets.reload();
          this.notifier.success(`Presupuesto ${created.year} creado en borrador`);
        }
      });
  }

  protected approve(budget: Budget): void {
    this.dialog
      .open<ApprovalDialog, Budget, Budget>(ApprovalDialog, { data: budget, width: '480px' })
      .afterClosed()
      .subscribe((approved) => {
        if (approved) {
          this.reload(`Presupuesto ${approved.year} aprobado`);
        }
      });
  }

  protected close(budget: Budget): void {
    this.confirm(
      {
        title: `Cerrar presupuesto ${budget.year}`,
        message:
          'Ya no se podrá registrar ni modificar nada en este año. Los compromisos y las obligaciones sin pagar debes incluirlos como cuentas por pagar en el presupuesto siguiente. No se puede deshacer.',
        confirmLabel: 'Cerrar',
        danger: true,
      },
      () => this.api.close(budget.id),
      `Presupuesto ${budget.year} cerrado`,
    );
  }

  protected delete(budget: Budget): void {
    this.confirm(
      {
        title: `Eliminar borrador ${budget.year}`,
        message: 'Se elimina con todos sus rubros. No se puede deshacer.',
        confirmLabel: 'Eliminar',
        danger: true,
      },
      () => this.api.delete(budget.id),
      'Borrador eliminado',
    );
  }

  protected editItem(budget: Budget, item: BudgetItem | null): void {
    this.dialog
      .open<ItemDialog, ItemDialogData, BudgetItem>(ItemDialog, {
        data: { budget, item },
        width: '520px',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this.reload(item ? 'Rubro actualizado' : 'Rubro agregado');
        }
      });
  }

  protected removeItem(budget: Budget, item: BudgetItem): void {
    this.confirm(
      {
        title: 'Eliminar rubro',
        message: `Se elimina «${item.code} ${item.name}» del borrador.`,
        confirmLabel: 'Eliminar',
        danger: true,
      },
      () => this.api.removeItem(budget.id, item.id),
      'Rubro eliminado',
    );
  }

  protected modify(execution: BudgetExecution): void {
    this.dialog
      .open<ModificationDialog, ModificationDialogData, Modification>(ModificationDialog, {
        data: { budget: execution.budget, rows: execution.rows },
        width: '680px',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this.view.set('EXECUTION');
          this.reload(`Modificación N.º ${saved.number} registrada`);
        }
      });
  }

  /** Expide un certificado sobre un rubro de gasto o registra el recaudo de uno de ingreso. */
  protected register(budget: Budget, { item, amounts }: BudgetRow): void {
    const stage: EntryStage = isIncome(item) ? 'COLLECTION' : 'CERTIFICATE';
    this.dialog
      .open<EntryDialog, EntryDialogData, Entry>(EntryDialog, {
        data: {
          budget,
          stage,
          sourceId: item.id,
          source: `${item.code} ${item.name}`,
          balance: stage === 'CERTIFICATE' ? amounts.available : null,
          hint: stage === 'COLLECTION' ? collectionHint(item) : undefined,
        },
        width: '520px',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this.reload(`${STAGES[stage].singular} N.º ${saved.number} registrado`);
        }
      });
  }

  protected export(execution: BudgetExecution): void {
    this.api.export(execution.budget.id, execution.until).subscribe({
      next: (file) => saveFile(file, `ejecucion-presupuestal-${execution.until}.csv`),
      error: (error: unknown) => this.notifier.apiError(error),
    });
  }

  private confirm(
    data: ConfirmDialogData,
    action: () => Observable<unknown>,
    message: string,
  ): void {
    this.dialog
      .open(ConfirmDialog, { data, width: '440px' })
      .afterClosed()
      .pipe(
        filter((confirmed) => confirmed === true),
        switchMap(action),
      )
      .subscribe({
        next: () => this.reload(message),
        error: (error: unknown) => this.notifier.apiError(error),
      });
  }

  private reload(message: string): void {
    this.budgets.reload();
    this.execution.reload();
    this.notifier.success(message);
  }
}

function collectionHint(item: BudgetItem): string {
  return item.group === 'OPENING_BALANCE'
    ? 'Es saldo del año anterior: no pasa a «Ingresos y gastos».'
    : 'También quedará en «Ingresos y gastos». No registres aquí dinero de facturas: ese ya se suma solo y quedaría doble.';
}
