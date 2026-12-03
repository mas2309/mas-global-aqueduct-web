import { CurrencyPipe, DatePipe } from '@angular/common';
import { HttpClient, httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { filter, Observable } from 'rxjs';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { SessionStore } from '../../../core/auth/session-store';
import { Notifier } from '../../../core/ui/notifier';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog';
import { formatCode } from '../../subscribers/subscriber.models';
import { CancelMeetingDialog } from '../cancel-meeting-dialog/cancel-meeting-dialog';
import {
  Absentee,
  acceptsExcuses,
  Meeting,
  MEETING_STATUS_LABELS,
  MeetingFine,
  MeetingRecord,
  MEETINGS_URL,
  RECORD_CHANNEL_LABELS,
  RECORD_METHOD_LABELS,
  recordLabel,
  Registration,
} from '../meeting.models';
import { RecordDialog, RecordDialogData } from '../record-dialog/record-dialog';

/** Resultado del último escaneo, para que quien toma la lista lo vea sin mirar la tabla. */
interface ScanFeedback {
  tone: 'ok' | 'warn' | 'error';
  message: string;
}

/**
 * Una reunión y su llamado a lista. Con la toma abierta, el campo de escaneo queda siempre listo: el lector USB
 * escribe el QR del recibo y envía, y el campo se limpia para el siguiente. El administrador habilita, cierra,
 * resuelve las excusas y liquida las multas.
 */
@Component({
  selector: 'aq-meeting-detail',
  imports: [
    CurrencyPipe,
    DatePipe,
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
  ],
  templateUrl: './meeting-detail.html',
  styleUrl: './meeting-detail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MeetingDetail {
  private readonly http = inject(HttpClient);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  protected readonly session = inject(SessionStore);

  /** Parámetro de ruta `:id`. */
  readonly id = input.required<string>();

  private readonly scanInput = viewChild<ElementRef<HTMLInputElement>>('scanInput');

  protected readonly meeting = httpResource<Meeting>(() => `${MEETINGS_URL}/${this.id()}`);
  protected readonly records = httpResource<MeetingRecord[]>(
    () => `${MEETINGS_URL}/${this.id()}/records`,
  );
  private readonly status = computed(() =>
    this.meeting.hasValue() ? this.meeting.value().status : null,
  );
  /** Cerrada: quiénes se multarían si se liquidara ahora. */
  protected readonly absentees = httpResource<Absentee[]>(() =>
    this.status() === 'CLOSED' ? `${MEETINGS_URL}/${this.id()}/absentees` : undefined,
  );
  /** Liquidada: las multas que se programaron. */
  protected readonly fines = httpResource<MeetingFine[]>(() =>
    this.status() === 'SETTLED' ? `${MEETINGS_URL}/${this.id()}/fines` : undefined,
  );

  protected readonly code = signal('');
  protected readonly scanning = signal(false);
  protected readonly feedback = signal<ScanFeedback | null>(null);
  protected readonly busy = signal(false);

  protected readonly pendingExcuses = computed(() =>
    this.records.hasValue() ? this.records.value().filter((r) => r.excuseStatus === 'PENDING') : [],
  );

  protected readonly statusLabels = MEETING_STATUS_LABELS;
  protected readonly methodLabels = RECORD_METHOD_LABELS;
  protected readonly channelLabels = RECORD_CHANNEL_LABELS;
  protected readonly recordLabel = recordLabel;
  protected readonly acceptsExcuses = acceptsExcuses;
  protected readonly formatCode = formatCode;

  constructor() {
    // El campo de escaneo queda listo en cuanto aparece (al abrir la toma o al entrar con ella abierta)
    effect(() => this.scanInput()?.nativeElement.focus());
  }

  /** Lo que escribió el lector (o la persona): el enlace del QR o solo su token. */
  protected scan(): void {
    const code = this.code().trim();
    if (!code || this.scanning()) {
      return;
    }
    this.scanning.set(true);
    this.http
      .post<Registration>(`${MEETINGS_URL}/${this.id()}/attendance/scan`, { code, channel: 'WEB' })
      .subscribe({
        next: ({ alreadyRegistered, record }) => {
          const who = `${formatCode(record.subscriberCode)} · ${record.subscriberName}`;
          this.feedback.set(
            alreadyRegistered
              ? { tone: 'warn', message: `${who} ya estaba registrado.` }
              : { tone: 'ok', message: `Asistencia registrada: ${who}` },
          );
          this.afterScan();
          if (!alreadyRegistered) {
            this.refresh();
          }
        },
        error: (error: unknown) => {
          this.feedback.set({
            tone: 'error',
            message: problemMessage(toProblem(error), {
              400: 'El código leído no es un QR de recibo.',
              404: 'Este QR no corresponde a ningún suscriptor de este acueducto. Regístralo a mano.',
              422: 'El llamado a lista de esta reunión no está abierto.',
            }),
          });
          this.afterScan();
        },
      });
  }

  protected register(kind: RecordDialogData['kind']): void {
    this.dialog
      .open<RecordDialog, RecordDialogData, MeetingRecord>(RecordDialog, {
        data: { meetingId: this.id(), kind },
        width: '520px',
      })
      .afterClosed()
      .subscribe((record) => {
        if (record) {
          this.notifier.success(
            kind === 'EXCUSE'
              ? `Excusa registrada: ${record.subscriberName}`
              : `Asistencia registrada: ${record.subscriberName}`,
          );
          this.refresh();
        }
      });
  }

  protected open(): void {
    this.act('open', 'Llamado a lista habilitado: ya se puede escanear');
  }

  protected close(meeting: Meeting): void {
    this.confirm({
      title: 'Cerrar el llamado a lista',
      message: `Hay ${meeting.attended} asistentes registrados. Al cerrar ya no se registra asistencia y no se puede reabrir. Si algún celular tiene escaneos sin enviar, sincronízalo antes.`,
      confirmLabel: 'Cerrar llamado a lista',
    }).subscribe(() => this.act('close', 'Llamado a lista cerrado'));
  }

  protected settle(meeting: Meeting, absent: number): void {
    const fine = meeting.fineAmount;
    const amount = new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      maximumFractionDigits: 0,
    }).format(fine);
    this.confirm({
      title: 'Liquidar la reunión',
      message:
        fine > 0
          ? `Se programará una multa de ${amount} en la próxima factura de ${absent} suscriptores que no asistieron ni tienen excusa aprobada. No se puede deshacer.`
          : 'La reunión no tiene multa: queda liquidada sin cobrar nada.',
      confirmLabel: 'Liquidar',
      danger: fine > 0,
    }).subscribe(() => this.act('settle', 'Reunión liquidada'));
  }

  protected cancel(meeting: Meeting): void {
    this.dialog
      .open<CancelMeetingDialog, Meeting, Meeting>(CancelMeetingDialog, {
        data: meeting,
        width: '480px',
      })
      .afterClosed()
      .subscribe((cancelled) => {
        if (cancelled) {
          this.meeting.set(cancelled);
          this.notifier.success('Reunión cancelada');
        }
      });
  }

  protected review(record: MeetingRecord, approved: boolean): void {
    this.http
      .post<MeetingRecord>(`${MEETINGS_URL}/${this.id()}/excuses/${record.id}/review`, { approved })
      .subscribe({
        next: () => {
          this.notifier.success(
            `Excusa de ${record.subscriberName} ${approved ? 'aprobada' : 'rechazada'}`,
          );
          this.refresh();
        },
        error: (error: unknown) =>
          this.notifier.apiError(error, {
            403: 'Solo el administrador del prestador resuelve las excusas.',
            422: 'La reunión ya no recibe cambios en las excusas.',
          }),
      });
  }

  private act(action: 'open' | 'close' | 'settle', done: string): void {
    this.busy.set(true);
    this.http.post<Meeting>(`${MEETINGS_URL}/${this.id()}/${action}`, {}).subscribe({
      next: (meeting) => {
        this.busy.set(false);
        this.meeting.set(meeting);
        this.feedback.set(null);
        this.records.reload();
        this.notifier.success(done);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.notifier.apiError(error, {
          403: 'Solo el administrador del prestador maneja la reunión.',
          422:
            action === 'settle'
              ? 'Resuelve las excusas pendientes antes de liquidar.'
              : 'La reunión cambió de estado. Recarga la página.',
        });
      },
    });
  }

  /** Emite solo si se confirma. */
  private confirm(data: ConfirmDialogData): Observable<boolean | undefined> {
    return this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data, width: '480px' })
      .afterClosed()
      .pipe(filter((confirmed) => confirmed === true));
  }

  private afterScan(): void {
    this.scanning.set(false);
    this.code.set('');
    this.scanInput()?.nativeElement.focus();
  }

  private refresh(): void {
    this.meeting.reload();
    this.records.reload();
    this.absentees.reload();
  }
}
