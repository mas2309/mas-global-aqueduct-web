import { CurrencyPipe, DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { BudgetItem, BUDGETS_URL, Modification, MODIFICATION_LABELS } from '../budget.models';

/** Las modificaciones del presupuesto, con el acto que autorizó cada una. */
@Component({
  selector: 'aq-modification-list',
  imports: [CurrencyPipe, DatePipe, MatButtonModule, MatProgressBarModule],
  templateUrl: './modification-list.html',
  styleUrl: '../budget-tables.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModificationList {
  readonly budgetId = input.required<string>();
  readonly items = input.required<BudgetItem[]>();

  protected readonly typeLabels = MODIFICATION_LABELS;
  protected readonly modifications = httpResource<Modification[]>(
    () => `${BUDGETS_URL}/${this.budgetId()}/modifications`,
  );
  private readonly names = computed(
    () => new Map(this.items().map((item) => [item.id, `${item.code} ${item.name}`])),
  );

  protected nameOf(itemId: string): string {
    return this.names().get(itemId) ?? 'Rubro';
  }
}
