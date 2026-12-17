/** Contratos de /api/v1/geo-settings (módulo geo del backend): georreferenciación y rutas de lectura. */

export const GEO_SETTINGS_URL = '/api/v1/geo-settings';

/** Precisión del GPS que acepta el backend, en metros. */
export const MIN_ACCURACY_METERS = 1;
export const MAX_ACCURACY_METERS = 100;

/** Si el prestador usa el módulo y cómo. Sin configurar viene apagado. */
export interface GeoSettings {
  enabled: boolean;
  /** La app registra el recorrido del operario mientras tiene la ruta iniciada. */
  trackRuns: boolean;
  /** Al ubicar un punto en campo hay que tomar la foto del medidor. */
  requireMeterPhoto: boolean;
  /** Precisión del GPS, en metros, desde la que la app acepta la ubicación sin pedir repetirla. */
  minAccuracyMeters: number;
}

/** Lo que no se envía se conserva. */
export type GeoSettingsRequest = Partial<GeoSettings>;
