import { ServiceType } from '../organizations/organization.models';

export const BUDGETS_URL = '/api/v1/budgets';

export type BudgetStatus = 'DRAFT' | 'APPROVED' | 'CLOSED';
export type BudgetGroup =
  | 'OPENING_BALANCE'
  | 'CURRENT_INCOME'
  | 'CAPITAL_RESOURCES'
  | 'OPERATING'
  | 'COMMERCIAL_OPERATION'
  | 'DEBT_SERVICE'
  | 'INVESTMENT';
export type ModificationType = 'ADDITION' | 'REDUCTION' | 'TRANSFER';
export type EntryStage = 'CERTIFICATE' | 'COMMITMENT' | 'OBLIGATION' | 'PAYMENT' | 'COLLECTION';

export interface Budget {
  id: string;
  year: number;
  status: BudgetStatus;
  /** Acto con que se aprobó; `null` en borrador. */
  approvalAct: string | null;
  approvedOn: string | null;
}

export interface BudgetItemRequest {
  group: BudgetGroup;
  code: string;
  name: string;
  fundingSource: string | null;
  initialAmount: number;
  /** El recaudo sale de las facturas pagadas de este servicio; `null` si se registra a mano. */
  invoiceService: ServiceType | null;
}

export interface BudgetItem extends BudgetItemRequest {
  id: string;
}

export interface BudgetAmounts {
  initial: number;
  additions: number;
  reductions: number;
  credits: number;
  counterCredits: number;
  definitive: number;
  certified: number;
  committed: number;
  obligated: number;
  paid: number;
  available: number;
  collected: number;
}

export interface BudgetRow {
  item: BudgetItem;
  amounts: BudgetAmounts;
}

export interface BudgetExecution {
  budget: Budget;
  /** Fecha de corte. */
  until: string;
  rows: BudgetRow[];
  incomeTotals: BudgetAmounts;
  expenseTotals: BudgetAmounts;
  /** Disponibilidad final: ingresos menos gastos definitivos. */
  finalBalance: number;
  /** Servicios con recaudo de facturas que ningún rubro recoge: no están en las cifras. */
  unlinkedServices: { serviceType: ServiceType; collected: number }[];
}

export interface ModificationLine {
  itemId: string;
  /** Negativo en reducciones y contracréditos. */
  amount: number;
}

export interface ModificationRequest {
  type: ModificationType;
  date: string;
  act: string;
  reason: string;
  lines: ModificationLine[];
}

export interface Modification extends ModificationRequest {
  id: string;
  number: number;
  /** Cambia el total de algún grupo: no basta con la junta directiva. */
  changesGroupTotals: boolean;
}

export interface EntryRequest {
  stage: EntryStage;
  /** El rubro, en certificados y recaudos; el documento del paso anterior, en los demás. */
  sourceId: string;
  date: string;
  amount: number;
  description: string;
  thirdPartyName: string | null;
  thirdPartyDocument: string | null;
}

export interface Entry {
  id: string;
  stage: EntryStage;
  number: number;
  parentId: string | null;
  itemId: string;
  itemCode: string;
  itemName: string;
  date: string;
  amount: number;
  /** Lo que se devolvió sin usar. */
  released: number;
  /** Lo que aún no pasa al paso siguiente. */
  balance: number;
  description: string;
  thirdPartyName: string | null;
  thirdPartyDocument: string | null;
  /** `null` si está vigente. */
  voidReason: string | null;
}

export const STATUS_LABELS: Record<BudgetStatus, string> = {
  DRAFT: 'Borrador',
  APPROVED: 'Aprobado',
  CLOSED: 'Cerrado',
};

export const INCOME_GROUPS: readonly BudgetGroup[] = [
  'OPENING_BALANCE',
  'CURRENT_INCOME',
  'CAPITAL_RESOURCES',
];

export const EXPENSE_GROUPS: readonly BudgetGroup[] = [
  'OPERATING',
  'COMMERCIAL_OPERATION',
  'DEBT_SERVICE',
  'INVESTMENT',
];

export const GROUP_LABELS: Record<BudgetGroup, string> = {
  OPENING_BALANCE: 'Disponibilidad inicial',
  CURRENT_INCOME: 'Ingresos corrientes',
  CAPITAL_RESOURCES: 'Recursos de capital',
  OPERATING: 'Gastos de funcionamiento',
  COMMERCIAL_OPERATION: 'Gastos de operación comercial',
  DEBT_SERVICE: 'Servicio de la deuda',
  INVESTMENT: 'Gastos de inversión',
};

export const MODIFICATION_LABELS: Record<ModificationType, string> = {
  ADDITION: 'Adición',
  REDUCTION: 'Reducción',
  TRANSFER: 'Traslado',
};

/** Cómo se llama cada documento y qué paso sigue después. */
export const STAGES: Record<
  EntryStage,
  { singular: string; plural: string; action: string; next: EntryStage | null }
> = {
  CERTIFICATE: {
    singular: 'Certificado de disponibilidad',
    plural: 'Certificados (CDP)',
    action: 'Expedir certificado (CDP)',
    next: 'COMMITMENT',
  },
  COMMITMENT: {
    singular: 'Registro presupuestal',
    plural: 'Registros (RP)',
    action: 'Registrar compromiso (RP)',
    next: 'OBLIGATION',
  },
  OBLIGATION: {
    singular: 'Obligación',
    plural: 'Obligaciones',
    action: 'Registrar obligación',
    next: 'PAYMENT',
  },
  PAYMENT: {
    singular: 'Pago',
    plural: 'Pagos',
    action: 'Registrar pago',
    next: null,
  },
  COLLECTION: {
    singular: 'Recaudo',
    plural: 'Recaudos',
    action: 'Registrar recaudo',
    next: null,
  },
};

export function isIncome(item: Pick<BudgetItem, 'group'>): boolean {
  return INCOME_GROUPS.includes(item.group);
}

/** Texto sin espacios sobrantes; `null` si quedó vacío. */
export function textOrNull(value: string): string | null {
  return value.trim() || null;
}
