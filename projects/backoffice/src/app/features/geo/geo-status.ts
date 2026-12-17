import { httpResource } from '@angular/common/http';
import { computed, inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { GEO_SETTINGS_URL, GeoSettings } from './geo.models';

/**
 * Si el prestador actual usa la georreferenciación y las rutas de lectura. El menú y las pantallas lo consultan para
 * mostrar el módulo solo a quien lo activó. Si la configuración no se puede leer, el módulo no se muestra: viene
 * apagado por defecto y el backend rechaza sus operaciones mientras lo esté.
 */
@Injectable({ providedIn: 'root' })
export class GeoStatus {
  private readonly session = inject(SessionStore);

  /** Un objeto nuevo en cada cambio de prestador: así se vuelve a consultar aunque la URL sea la misma. */
  private readonly settings = httpResource<GeoSettings>(() =>
    this.session.organization() ? { url: GEO_SETTINGS_URL } : undefined,
  );

  readonly enabled = computed(() => this.settings.hasValue() && this.settings.value().enabled);

  /** Tras cambiar la configuración, para que el menú se actualice sin recargar la página. */
  reload(): void {
    this.settings.reload();
  }
}
