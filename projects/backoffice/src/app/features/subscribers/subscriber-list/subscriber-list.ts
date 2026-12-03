import { HttpClient, httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatChipListboxChange, MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import { SessionStore } from '../../../core/auth/session-store';
import { SERVICE_LABELS } from '../../../core/i18n/labels';
import { Notifier } from '../../../core/ui/notifier';
import { saveFile } from '../../../shared/ui/save-file';
import { Page, ServiceType } from '../../organizations/organization.models';
import {
  ConnectionStatus,
  DOCUMENT_TYPE_LABELS,
  formatCode,
  ServiceCount,
  Subscriber,
} from '../subscriber.models';
import { SUBSCRIBERS_URL } from '../subscribers-api';

/** Estado de un servicio que no se factura, como se aclara junto a su nombre. */
const STATUS_NOTES: Record<ConnectionStatus, string | null> = {
  ACTIVE: null,
  SUSPENDED: 'suspendido',
  CUT: 'cortado',
};

@Component({
  selector: 'aq-subscriber-list',
  imports: [
    RouterLink,
    FormsModule,
    MatTableModule,
    MatPaginatorModule,
    MatButtonModule,
    MatChipsModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
  ],
  templateUrl: './subscriber-list.html',
  styleUrl: './subscriber-list.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SubscriberList {
  private readonly http = inject(HttpClient);
  private readonly notifier = inject(Notifier);
  protected readonly session = inject(SessionStore);

  /** Texto en el cuadro de búsqueda; se aplica al enviar, no en cada tecla (conexiones lentas). */
  protected readonly searchText = signal('');
  protected readonly query = signal('');
  /** Solo los que tienen ese servicio; `null`: todos. No todos los de acueducto tienen aseo o alcantarillado. */
  protected readonly service = signal<ServiceType | null>(null);
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(20);

  /** Se vuelve a consultar sola al cambiar la búsqueda, el servicio, la página o el prestador de la sesión. */
  protected readonly subscribers = httpResource<Page<Subscriber>>(() => {
    const organizationId = this.session.organization()?.organizationId;
    if (!organizationId) {
      return undefined;
    }
    const params: Record<string, string | number> = {
      page: this.pageIndex(),
      size: this.pageSize(),
    };
    if (this.query()) {
      params['q'] = this.query();
    }
    const service = this.service();
    if (service) {
      params['service'] = service;
    }
    return { url: SUBSCRIBERS_URL, params };
  });

  /** Cuántos suscriptores tienen cada servicio del prestador: sirve de filtro y para cuadrar con sus cifras. */
  protected readonly serviceCounts = httpResource<ServiceCount[]>(() =>
    this.session.organization()?.organizationId ? `${SUBSCRIBERS_URL}/service-counts` : undefined,
  );

  protected readonly columns = ['code', 'name', 'document', 'phone', 'services', 'status'];
  protected readonly formatCode = formatCode;

  // Las filas de mat-table no tienen tipo: este método conserva el tipado estricto
  protected documentOf(subscriber: Subscriber): string {
    return subscriber.documentType
      ? `${subscriber.documentType === 'PASSPORT' ? 'Pasaporte' : subscriber.documentType} ${subscriber.documentNumber}`
      : '—';
  }

  protected documentTitle(subscriber: Subscriber): string {
    return subscriber.documentType ? DOCUMENT_TYPE_LABELS[subscriber.documentType] : '';
  }

  /** Cada servicio con su nombre y, si no se le factura, por qué. */
  protected servicesOf(subscriber: Subscriber): { label: string; note: string | null }[] {
    return (subscriber.services ?? []).map((service) => ({
      label: SERVICE_LABELS[service.serviceType],
      note: STATUS_NOTES[service.status],
    }));
  }

  /** «Ningún suscriptor con aseo coincide con «gómez».», según lo que se filtró. */
  protected noMatches(): string {
    const service = this.service();
    const label = service ? SERVICE_LABELS[service].toLowerCase() : null;
    if (this.query()) {
      return `Ningún suscriptor${label ? ` con ${label}` : ''} coincide con «${this.query()}».`;
    }
    return `Ningún suscriptor tiene ${label ?? 'servicios'}.`;
  }

  protected countLabel(count: ServiceCount): string {
    return `${SERVICE_LABELS[count.serviceType]} · ${count.subscribers.toLocaleString('es-CO')}`;
  }

  protected countTitle(count: ServiceCount): string {
    const connections = count.connections.toLocaleString('es-CO');
    const active = count.active.toLocaleString('es-CO');
    return `${connections} predios conectados, ${active} activos (se les factura)`;
  }

  /** Descarga para Excel los suscriptores de la búsqueda y el servicio elegidos, con una columna por servicio. */
  protected export(): void {
    const params: Record<string, string> = {};
    if (this.query()) {
      params['q'] = this.query();
    }
    const service = this.service();
    if (service) {
      params['service'] = service;
    }
    this.http.get(`${SUBSCRIBERS_URL}/export`, { params, responseType: 'blob' }).subscribe({
      next: (file) => saveFile(file, 'suscriptores.csv'),
      error: (error: unknown) => this.notifier.apiError(error),
    });
  }

  protected search(): void {
    this.pageIndex.set(0);
    this.query.set(this.searchText().trim());
  }

  protected filterByService(change: MatChipListboxChange): void {
    this.pageIndex.set(0);
    this.service.set((change.value as ServiceType | undefined) ?? null);
  }

  protected clear(): void {
    this.searchText.set('');
    this.service.set(null);
    this.search();
  }

  protected changePage(event: PageEvent): void {
    this.pageIndex.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
  }
}
