import { Page, ServiceType } from '../organizations/organization.models';

/** Contratos de /api/v1/invoices, /installment-plans y /billing-settings (módulo billing del backend). */

/** `OVERDUE`: pendiente y vencida. `CARRIED`: su total pasó como deuda anterior a la factura siguiente. */
export type InvoiceState = 'PENDING' | 'OVERDUE' | 'CARRIED' | 'PAID';
export type PaymentMethod = 'CASH' | 'BANK';

/**
 * Cuota de una financiación cobrada en la factura: «cuota 3 de 12». Con `otherCharge` es un otro cobro programado
 * por la oficina (una multa): se muestra entre los otros cobros, solo con su concepto.
 */
export interface InvoiceInstallment {
  planId: string;
  description: string;
  number: number;
  count: number;
  amount: number;
  otherCharge?: boolean;
}

/** `PENDING`: va en la próxima factura. `BILLED`: ya va en una. `REMOVED`: se quitó y no se cobrará. */
export type ScheduledChargeStatus = 'PENDING' | 'BILLED' | 'REMOVED';

export const SCHEDULED_CHARGE_STATUS_LABELS: Record<ScheduledChargeStatus, string> = {
  PENDING: 'Pendiente',
  BILLED: 'Facturado',
  REMOVED: 'Quitado',
};

/**
 * Otro cobro programado: un cobro suelto para un suscriptor (la multa por no asistir a una reunión) que su próxima
 * factura ya trae. No es un cobro global ni una financiación.
 */
export interface ScheduledCharge {
  id: string;
  subscriberId: string;
  description: string;
  amount: number;
  status: ScheduledChargeStatus;
  createdAt: string;
}

export interface ScheduledChargeRequest {
  subscriberId: string;
  description: string;
  amount: number;
}

/** Factura de un servicio de un predio en un periodo. Se genera sola al registrar la lectura. */
export interface Invoice {
  id: string;
  number: number;
  periodId: string;
  year: number;
  month: number;
  /** Meses que cubre el periodo: 1 si es mensual, 2 si es bimestral... */
  months: number;
  /** `null` en los servicios sin medidor, que se facturan al cerrar el periodo. */
  readingId: string | null;
  propertyId: string;
  subscriberId: string;
  subscriberCode: number;
  subscriberName: string;
  address: string;
  /** Medidor al facturar: distingue las facturas de un suscriptor con varios predios; null sin medidor. */
  meterSerial?: string | null;
  serviceType: ServiceType;
  previousReading: number;
  currentReading: number;
  consumption: number;
  /** El consumo es un promedio porque no se pudo medir. */
  estimated: boolean;
  fixedCharge: number;
  consumptionCharge: number;
  adjustmentPercent: number;
  /** Subsidio (negativo) o contribución (positivo). */
  adjustment: number;
  /** Total de la factura anterior si no se pagó. */
  previousDebt: number;
  /** Recargo por no haber pagado la factura anterior. */
  lateFee: number;
  otherCharges: number;
  otherChargesDescription: string | null;
  /** Porcentaje del subsidio sobre el total de la factura; 0 si no aplica. */
  invoiceDiscountPercent: number;
  /** Subsidio sobre toda la factura, deuda anterior incluida (negativo); `total` ya lo descuenta. */
  invoiceDiscount: number;
  /** Cuotas de financiación cobradas en la factura; vacío si no hay. */
  installments: InvoiceInstallment[];
  /** Lo que se cobra: ya descuenta `disputedAmount`. */
  total: number;
  /** Valor en reclamo que no se cobra mientras se resuelve. */
  disputedAmount: number;
  /** Fecha ISO `yyyy-MM-dd`. */
  dueDate: string;
  /** Fecha ISO en que se entregó al suscriptor; `null` si no se ha registrado. */
  deliveredOn: string | null;
  state: InvoiceState;
  paymentMethod: PaymentMethod | null;
  paidAt: string | null;
  issuedAt: string;
}

/** `PREPAID`: el suscriptor pagó por anticipado las cuotas que faltaban; deja de cobrarse en sus facturas. */
export type PlanStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'PREPAID';

/** Financiación de un suscriptor: se cobra una cuota en cada factura. */
export interface InstallmentPlan {
  id: string;
  subscriberId: string;
  description: string;
  totalAmount: number;
  installments: number;
  /** Cuotas ya cobradas en facturas. */
  billed: number;
  installmentAmount: number;
  pendingAmount: number;
  status: PlanStatus;
  /** Cobro global del que hace parte; `null` si es una financiación propia del suscriptor. */
  globalChargeId: string | null;
  createdAt: string;
}

export interface InstallmentPlanRequest {
  subscriberId: string;
  description: string;
  totalAmount: number;
  installments: number;
}

export interface BillingSettings {
  /** Día del mes siguiente al periodo hasta el que se paga sin que la factura quede vencida. */
  paymentDueDay: number;
  /** Recargo que se cobra cuando la factura anterior no se pagó. */
  lateFee: number;
  /** Aviso que sale al pie de todas las facturas; `null` si no hay. */
  invoiceNote?: string | null;
  /** Línea de la cabecera de la factura, bajo el nombre; `null` si no hay. */
  invoiceHeader?: string | null;
  /** El prestador ya subió su logo. Solo lectura: el logo se cambia con su propia operación. */
  hasLogo?: boolean;
  /** El fontanero cobra en campo desde la app; apagado, se recauda solo en oficina y puntos de recaudo. */
  fieldCollection?: boolean;
}

export const INVOICE_STATE_LABELS: Record<InvoiceState, string> = {
  PENDING: 'Pendiente',
  OVERDUE: 'Vencida',
  CARRIED: 'Incluida en la siguiente',
  PAID: 'Pagada',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  BANK: 'Banco',
};

export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = {
  ACTIVE: 'Activa',
  COMPLETED: 'Terminada',
  CANCELLED: 'Cancelada',
  PREPAID: 'Pagada por anticipado',
};

/** Solo la factura más reciente de una acometida, mientras no esté pagada, se puede cobrar o modificar. */
export function isOpen(invoice: Invoice): boolean {
  return invoice.state === 'PENDING' || invoice.state === 'OVERDUE';
}

/** Una financiación en la vista global, con su suscriptor. */
export interface PlanSummary {
  plan: InstallmentPlan;
  subscriberCode: number;
  subscriberName: string;
}

/** Vista global de las financiaciones del prestador. */
export interface PlanOverview {
  activePlans: number;
  /** Lo que falta por facturar entre todas las activas. */
  pendingAmount: number;
  plans: Page<PlanSummary>;
}

/** Cobro global: una cuota extraordinaria para todos los suscriptores activos, con su avance. */
export interface GlobalCharge {
  id: string;
  description: string;
  /** Lo que paga cada suscriptor. */
  amount: number;
  installments: number;
  active: boolean;
  subscribers: number;
  billedInstallments: number;
  totalAmount: number;
  /** Lo que falta por facturar a quienes lo siguen debiendo. */
  pendingAmount: number;
  createdAt: string;
}

export interface GlobalChargeRequest {
  description: string;
  amount: number;
  installments: number;
}
