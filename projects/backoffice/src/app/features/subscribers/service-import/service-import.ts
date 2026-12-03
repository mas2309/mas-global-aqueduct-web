import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { Notifier } from '../../../core/ui/notifier';
import { saveFile } from '../../../shared/ui/save-file';
import { ImportAssistant } from '../import-assistant/import-assistant';

export const SERVICE_IMPORT_URL = '/api/v1/imports/services';

/**
 * Servicios que se conectan a predios ya cargados. No todos los suscriptores de acueducto tienen aseo o
 * alcantarillado: con esta carga el prestador dice cuáles sí (p. ej. 1.500 de 2.000) y desde ese momento se les
 * facturan. Lo que el predio ya tiene se deja igual. Como las demás cargas, se revisa primero y es todo o nada.
 */
@Component({
  selector: 'aq-service-import',
  imports: [MatCardModule, MatButtonModule, MatIconModule, ImportAssistant],
  templateUrl: './service-import.html',
  styleUrl: '../subscriber-import/subscriber-import.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServiceImport {
  private readonly http = inject(HttpClient);
  private readonly notifier = inject(Notifier);

  protected downloadTemplate(): void {
    this.http.get(`${SERVICE_IMPORT_URL}/template`, { responseType: 'blob' }).subscribe({
      next: (template) => saveFile(template, 'plantilla-servicios.csv'),
      error: (error: unknown) => this.notifier.apiError(error),
    });
  }
}
