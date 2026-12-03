import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { Notifier } from '../../../core/ui/notifier';
import { saveFile } from '../../../shared/ui/save-file';
import { ImportAssistant } from '../import-assistant/import-assistant';

export const HISTORY_IMPORT_URL = '/api/v1/imports/consumption-history';

/**
 * Historial de consumos que trae un prestador de su sistema anterior (p. ej. los últimos 6 meses). No se factura:
 * completa el promedio de cada predio para detectar consumos inusuales y estimar desde la primera lectura. Como la
 * carga de suscriptores, acepta CSV o Excel, se revisa primero y se importa todo o nada.
 */
@Component({
  selector: 'aq-history-import',
  imports: [MatCardModule, MatButtonModule, MatIconModule, ImportAssistant],
  templateUrl: './history-import.html',
  styleUrl: '../subscriber-import/subscriber-import.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HistoryImport {
  private readonly http = inject(HttpClient);
  private readonly notifier = inject(Notifier);

  protected downloadTemplate(): void {
    this.http.get(`${HISTORY_IMPORT_URL}/template`, { responseType: 'blob' }).subscribe({
      next: (template) => saveFile(template, 'plantilla-historial-consumos.csv'),
      error: (error: unknown) => this.notifier.apiError(error),
    });
  }
}
