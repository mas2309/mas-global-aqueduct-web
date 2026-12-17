import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  Budget,
  BudgetItem,
  BudgetItemRequest,
  BUDGETS_URL,
  Entry,
  EntryRequest,
  Modification,
  ModificationRequest,
} from './budget.models';

/** Operaciones de escritura y descargas. Las lecturas se hacen con `httpResource` en cada pantalla. */
@Injectable({ providedIn: 'root' })
export class BudgetApi {
  private readonly http = inject(HttpClient);

  create(year: number): Observable<Budget> {
    return this.http.post<Budget>(BUDGETS_URL, { year });
  }

  /** Solo un borrador, con sus rubros. */
  delete(budgetId: string): Observable<void> {
    return this.http.delete<void>(`${BUDGETS_URL}/${budgetId}`);
  }

  approve(budgetId: string, act: string, approvedOn: string): Observable<Budget> {
    return this.http.post<Budget>(`${BUDGETS_URL}/${budgetId}/approve`, { act, approvedOn });
  }

  close(budgetId: string): Observable<Budget> {
    return this.http.post<Budget>(`${BUDGETS_URL}/${budgetId}/close`, {});
  }

  addItem(budgetId: string, request: BudgetItemRequest): Observable<BudgetItem> {
    return this.http.post<BudgetItem>(`${BUDGETS_URL}/${budgetId}/items`, request);
  }

  updateItem(budgetId: string, itemId: string, request: BudgetItemRequest): Observable<BudgetItem> {
    return this.http.put<BudgetItem>(`${BUDGETS_URL}/${budgetId}/items/${itemId}`, request);
  }

  removeItem(budgetId: string, itemId: string): Observable<void> {
    return this.http.delete<void>(`${BUDGETS_URL}/${budgetId}/items/${itemId}`);
  }

  modify(budgetId: string, request: ModificationRequest): Observable<Modification> {
    return this.http.post<Modification>(`${BUDGETS_URL}/${budgetId}/modifications`, request);
  }

  register(budgetId: string, request: EntryRequest): Observable<Entry> {
    return this.http.post<Entry>(`${BUDGETS_URL}/${budgetId}/entries`, request);
  }

  /** Devuelve el saldo sin usar de un certificado o un registro. */
  release(budgetId: string, entryId: string): Observable<Entry> {
    return this.http.post<Entry>(`${BUDGETS_URL}/${budgetId}/entries/${entryId}/release`, {});
  }

  annul(budgetId: string, entryId: string, reason: string): Observable<Entry> {
    return this.http.post<Entry>(`${BUDGETS_URL}/${budgetId}/entries/${entryId}/void`, {
      reason,
    });
  }

  /** Ejecución por rubro en CSV para Excel, con corte a la fecha. */
  export(budgetId: string, until: string): Observable<Blob> {
    return this.http.get(`${BUDGETS_URL}/${budgetId}/execution/export`, {
      params: { until },
      responseType: 'blob',
    });
  }
}
