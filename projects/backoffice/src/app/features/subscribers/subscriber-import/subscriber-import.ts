import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { Notifier } from '../../../core/ui/notifier';
import { saveFile } from '../../../shared/ui/save-file';
import { HistoryImport } from '../history-import/history-import';
import { ImportAssistant } from '../import-assistant/import-assistant';
import { ServiceImport } from '../service-import/service-import';

export const IMPORT_URL = '/api/v1/imports/subscribers';

/**
 * Carga inicial de suscriptores desde un CSV o un Excel, en la plantilla o como lo traiga el sistema anterior:
 * se revisa el archivo y, si no tiene errores, se importa completo. Con un solo error no se guarda ninguna fila.
 */
@Component({
  selector: 'aq-subscriber-import',
  imports: [
    RouterLink,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    HistoryImport,
    ImportAssistant,
    ServiceImport,
  ],
  templateUrl: './subscriber-import.html',
  styleUrl: './subscriber-import.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SubscriberImport {
  private readonly http = inject(HttpClient);
  private readonly notifier = inject(Notifier);

  protected downloadTemplate(): void {
    this.http.get(`${IMPORT_URL}/template`, { responseType: 'blob' }).subscribe({
      next: (template) => saveFile(template, 'plantilla-suscriptores.csv'),
      error: (error: unknown) => this.notifier.apiError(error),
    });
  }
}
