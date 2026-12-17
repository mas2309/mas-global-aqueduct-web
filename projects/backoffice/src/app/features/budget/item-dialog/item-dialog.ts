import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { SERVICE_LABELS } from '../../../core/i18n/labels';
import { MoneyInput } from '../../../shared/ui/money-input';
import { SERVICE_TYPES, ServiceType } from '../../organizations/organization.models';
import { BudgetApi } from '../budget-api';
import {
  Budget,
  BudgetGroup,
  BudgetItem,
  BudgetItemRequest,
  EXPENSE_GROUPS,
  GROUP_LABELS,
  INCOME_GROUPS,
  textOrNull,
} from '../budget.models';

export interface ItemDialogData {
  budget: Budget;
  /** El rubro a corregir; `null` para agregar uno. */
  item: BudgetItem | null;
}

/** Agrega o corrige un rubro. En un presupuesto aprobado el rubro nuevo entra en cero. */
@Component({
  selector: 'aq-item-dialog',
  imports: [
    MoneyInput,
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
  ],
  templateUrl: './item-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemDialog {
  private readonly api = inject(BudgetApi);
  private readonly dialogRef = inject<MatDialogRef<ItemDialog, BudgetItem>>(MatDialogRef);
  protected readonly data = inject<ItemDialogData>(MAT_DIALOG_DATA);
  protected readonly draft = this.data.budget.status === 'DRAFT';
  protected readonly incomeGroups = INCOME_GROUPS;
  protected readonly expenseGroups = EXPENSE_GROUPS;
  protected readonly groupLabels = GROUP_LABELS;
  protected readonly services = SERVICE_TYPES;
  protected readonly serviceLabels = SERVICE_LABELS;

  protected readonly form = inject(NonNullableFormBuilder).group({
    group: [this.data.item?.group ?? ('OPERATING' as BudgetGroup), Validators.required],
    code: [this.data.item?.code ?? '', [Validators.required, Validators.pattern(/\S/)]],
    name: [this.data.item?.name ?? '', [Validators.required, Validators.pattern(/\S/)]],
    fundingSource: [this.data.item?.fundingSource ?? ''],
    initialAmount: [this.data.item?.initialAmount ?? 0, [Validators.required, Validators.min(0)]],
    invoiceService: [this.data.item?.invoiceService ?? ('' as ServiceType | '')],
  });
  private readonly group = toSignal(this.form.controls.group.valueChanges, {
    initialValue: this.form.controls.group.value,
  });
  /** Solo los ingresos corrientes se recaudan con las facturas. */
  protected readonly canUseInvoices = computed(() => this.group() === 'CURRENT_INCOME');
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const request: BudgetItemRequest = {
      group: value.group,
      code: value.code.trim(),
      name: value.name.trim(),
      fundingSource: textOrNull(value.fundingSource),
      initialAmount: this.draft ? value.initialAmount : 0,
      invoiceService: (this.canUseInvoices() && value.invoiceService) || null,
    };
    const { budget, item } = this.data;
    this.saving.set(true);
    this.error.set(null);
    const saved = item
      ? this.api.updateItem(budget.id, item.id, request)
      : this.api.addItem(budget.id, request);
    saved.subscribe({
      next: (result) => this.dialogRef.close(result),
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(
          problemMessage(toProblem(error), {
            409: 'Ya hay un rubro con ese código, o ese servicio ya se recauda en otro rubro.',
          }),
        );
      },
    });
  }
}
