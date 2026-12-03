/** Contratos de /api/v1/meetings (módulo meetings del backend). */

export const MEETINGS_URL = '/api/v1/meetings';

/**
 * Programada: aún no se toma asistencia. Abierta: llamado a lista habilitado. Cerrada: solo se resuelven excusas.
 * Liquidada: multas programadas. Cancelada: no fue válida y no multa.
 */
export type MeetingStatus = 'SCHEDULED' | 'OPEN' | 'CLOSED' | 'SETTLED' | 'CANCELLED';
export type RecordKind = 'ATTENDED' | 'EXCUSED';
export type RecordMethod = 'QR' | 'MANUAL';
export type RecordChannel = 'WEB' | 'APP';
export type ExcuseStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

/** Lo que trae el listado. */
export interface MeetingSummary {
  id: string;
  title: string;
  heldOn: string;
  fineAmount: number;
  status: MeetingStatus;
  openedAt: string | null;
  closedAt: string | null;
}

export interface Meeting extends MeetingSummary {
  createdAt: string;
  settledAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  attended: number;
  pendingExcuses: number;
  approvedExcuses: number;
  rejectedExcuses: number;
  fined: number;
}

/** Un asistente o una excusa. */
export interface MeetingRecord {
  id: string;
  subscriberId: string;
  subscriberCode: number;
  subscriberName: string;
  kind: RecordKind;
  method: RecordMethod;
  channel: RecordChannel;
  notes: string | null;
  excuseStatus: ExcuseStatus | null;
  reviewNotes: string | null;
  reviewedAt: string | null;
  registeredBy: string | null;
  registeredAt: string;
}

export interface Registration {
  /** Ya figuraba como asistente: no se registró de nuevo. */
  alreadyRegistered: boolean;
  record: MeetingRecord;
}

export interface Absentee {
  subscriberId: string;
  subscriberCode: number;
  subscriberName: string;
}

export interface MeetingFine extends Absentee {
  amount: number;
  chargeId: string;
}

export const MEETING_STATUSES: readonly MeetingStatus[] = [
  'SCHEDULED',
  'OPEN',
  'CLOSED',
  'SETTLED',
  'CANCELLED',
];

export const MEETING_STATUS_LABELS: Record<MeetingStatus, string> = {
  SCHEDULED: 'Programada',
  OPEN: 'Llamado a lista abierto',
  CLOSED: 'Cerrada',
  SETTLED: 'Liquidada',
  CANCELLED: 'Cancelada',
};

export const EXCUSE_STATUS_LABELS: Record<ExcuseStatus, string> = {
  PENDING: 'Excusa pendiente',
  APPROVED: 'Excusa aprobada',
  REJECTED: 'Excusa rechazada',
};

export const RECORD_METHOD_LABELS: Record<RecordMethod, string> = {
  QR: 'QR del recibo',
  MANUAL: 'Manual',
};

export const RECORD_CHANNEL_LABELS: Record<RecordChannel, string> = {
  WEB: 'Web',
  APP: 'App',
};

/** «Asistió», «Excusa pendiente», «Excusa aprobada» o «Excusa rechazada». */
export function recordLabel(record: Pick<MeetingRecord, 'kind' | 'excuseStatus'>): string {
  return record.kind === 'ATTENDED' || !record.excuseStatus
    ? 'Asistió'
    : EXCUSE_STATUS_LABELS[record.excuseStatus];
}

/** Las excusas se registran y se resuelven hasta liquidar. */
export function acceptsExcuses(meeting: Pick<MeetingSummary, 'status'>): boolean {
  return meeting.status === 'SCHEDULED' || meeting.status === 'OPEN' || meeting.status === 'CLOSED';
}
