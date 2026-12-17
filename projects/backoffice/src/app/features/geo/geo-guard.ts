import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { SessionStore } from '../../core/auth/session-store';
import { GEO_SETTINGS_URL, GeoSettings } from './geo.models';

/**
 * Pantallas del módulo de georreferenciación y rutas: solo si el prestador seleccionado lo tiene activo. Consulta la
 * configuración en cada entrada, así que un enlace guardado no abre el módulo después de apagarlo.
 */
export const geoGuard: CanActivateFn = () => {
  const store = inject(SessionStore);
  const router = inject(Router);
  if (store.organization() === null) {
    return router.parseUrl(store.isPlatformAdmin() ? '/prestadores' : '/seleccionar-prestador');
  }
  return inject(HttpClient)
    .get<GeoSettings>(GEO_SETTINGS_URL)
    .pipe(
      map((settings) => settings.enabled || router.parseUrl('/inicio')),
      catchError(() => of(router.parseUrl('/inicio'))),
    );
};
