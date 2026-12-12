import { CurrencyPipe, DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { filter, switchMap } from 'rxjs';
import { Notifier } from '../../../core/ui/notifier';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog';
import { BudgetApi } from '../budget-api';
import { Budget, BUDGETS_URL, Entry, EntryStage, STAGES } from '../budget.models';
import { EntryDialog, EntryDialogData } from '../entry-dialog/entry-dialog';
import { VoidDialog, VoidDialogData } from '../void-dialog/void-dialog';

const VOID_MESSAGES: Record<EntryStage, string> = {
  CERTIFICATE: 'Su valor vuelve a quedar disponible en el rubro.',
  COMMITMENT: 'Su valor vuelve al certificado de disponibilidad.',
  OBLIGATION: 'Su valor vuelve al registro presupuestal.',
  PAYMENT:
    'Su valor vuelve a la obligación. Si está en «Ingresos y gastos», el gasto se retira de allí con su soporte.',
  COLLECTION:
    'Deja de contar como recaudo. Si está en «Ingresos y gastos», el ingreso se retira de allí con su soporte.',
};

/** Los documentos de un paso de la ejecución. Desde cada uno se registra el siguiente. */
@Component({
  selector: 'aq-entry-list',
  imports: [
    CurrencyPipe,
    DatePipe,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
  ],
  templateUrl: './entry-list.html',
  styleUrl: '../budget-tables.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EntryList {
  private readonly api = inject(BudgetApi);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);

  readonly budget = input.required<Budget>();
  readonly stage = input.required<EntryStage>();
  readonly editable = input(false);
  /** Cambió la ejecución: la página debe refrescar sus cifras. */
  readonly changed = output();

  protected readonly names = computed(() => STAGES[this.stage()]);
  protected readonly nextAction = computed(() => {
    const next = this.names().next;
    return next ? STAGES[next].action : '';
  });
  protected readonly entries = httpResource<Entry[]>(() => ({
    url: `${BUDGETS_URL}/${this.budget().id}/entries`,
    params: { stage: this.stage() },
  }));

  /** Solo los certificados y los registros devuelven lo que no se va a usar. */
  protected releasable(entry: Entry): boolean {
    return (entry.stage === 'CERTIFICATE' || entry.stage === 'COMMITMENT') && entry.balance > 0;
  }

  protected advance(entry: Entry): void {
    const next = this.names().next;
    if (!next) {
      return;
    }
    this.dialog
      .open<EntryDialog, EntryDialogData, Entry>(EntryDialog, {
        data: {
          budget: this.budget(),
          stage: next,
          sourceId: entry.id,
          source: `${this.names().singular} N.º ${entry.number} · ${entry.itemCode} ${entry.itemName}`,
          balance: entry.balance,
          minDate: entry.date,
          description: entry.description,
          hint:
            next === 'PAYMENT' ? 'También quedará como gasto en «Ingresos y gastos».' : undefined,
        },
        width: '520px',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this.refresh(`${STAGES[next].singular} N.º ${saved.number} registrado`);
        }
      });
  }

  protected release(entry: Entry): void {
    const data: ConfirmDialogData = {
      title: `Liberar saldo del N.º ${entry.number}`,
      message:
        entry.stage === 'CERTIFICATE'
          ? 'Lo que no se comprometió vuelve a quedar disponible en el rubro.'
          : 'Lo que no se obligó vuelve al certificado de disponibilidad.',
      confirmLabel: 'Liberar saldo',
    };
    this.dialog
      .open(ConfirmDialog, { data, width: '440px' })
      .afterClosed()
      .pipe(
        filter((confirmed) => confirmed === true),
        switchMap(() => this.api.release(this.budget().id, entry.id)),
      )
      .subscribe({
        next: () => this.refresh('Saldo liberado'),
        error: (error: unknown) => this.notifier.apiError(error),
      });
  }

  protected annul(entry: Entry): void {
    this.dialog
      .open<VoidDialog, VoidDialogData, Entry>(VoidDialog, {
        data: {
          budgetId: this.budget().id,
          entryId: entry.id,
          message: VOID_MESSAGES[entry.stage],
          title: `Anular ${this.names().singular.toLowerCase()} N.º ${entry.number}`,
        },
        width: '440px',
      })
      .afterClosed()
      .subscribe((voided) => {
        if (voided) {
          this.refresh('Documento anulado');
        }
      });
  }

  private refresh(message: string): void {
    this.entries.reload();
    this.changed.emit();
    this.notifier.success(message);
  }
}
