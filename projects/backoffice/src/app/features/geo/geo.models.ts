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

/** Contratos de /api/v1/service-points: los predios de suscriptores activos y su ubicación. */
export const SERVICE_POINTS_URL = '/api/v1/service-points';

export type LocationSource = 'IMPORT' | 'FIELD_GPS' | 'MANUAL';

export const LOCATION_SOURCE_LABELS: Record<LocationSource, string> = {
  IMPORT: 'Importada de archivo',
  FIELD_GPS: 'GPS en campo',
  MANUAL: 'Ajustada en oficina',
};

/** Coordenadas WGS84 (las del GPS), con seis decimales. */
export interface PointLocation {
  latitude: number;
  longitude: number;
  /** Precisión que reportó el GPS, en metros; null si no se tomó con GPS. */
  accuracyMeters: number | null;
  source: LocationSource;
  capturedAt: string;
  capturedBy: string;
  hasPhoto: boolean;
}

export interface ServicePoint {
  propertyId: string;
  subscriberId: string;
  subscriberCode: number;
  subscriberName: string;
  address: string;
  sector: string | null;
  propertyCode: number;
  legacyCode: string | null;
  meterSerial: string | null;
  /** null mientras no esté ubicado. */
  location: PointLocation | null;
}

export interface LocationChange {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  source: LocationSource;
  capturedAt: string;
  capturedBy: string;
  recordedAt: string;
}

/** Desde la oficina siempre es MANUAL; la importación y el GPS tienen su propio camino. */
export interface ManualLocationRequest {
  latitude: number;
  longitude: number;
  source: 'MANUAL';
}
