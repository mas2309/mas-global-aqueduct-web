import { LocationSource, SERVICE_POINTS_URL } from '../geo.models';

/** Contratos de /api/v1/service-points/location-imports: carga de ubicaciones desde un archivo (KAN-32). */
export const LOCATION_IMPORTS_URL = `${SERVICE_POINTS_URL}/location-imports`;

/** Con qué dato del archivo se encuentra el predio de cada fila. */
export type CoordinateKey = 'METER' | 'LEGACY_CODE' | 'PROPERTY_CODE' | 'SUBSCRIBER_CODE';

export const COORDINATE_KEY_LABELS: Record<CoordinateKey, string> = {
  METER: 'Medidor',
  LEGACY_CODE: 'Código anterior',
  PROPERTY_CODE: 'NUIU (código del predio)',
  SUBSCRIBER_CODE: 'Código del suscriptor',
};

export type ImportRowStatus =
  | 'READY'
  | 'OUTLIER'
  | 'KEEPS_EXISTING'
  | 'MISSING_KEY'
  | 'DUPLICATE_KEY'
  | 'UNKNOWN_KEY'
  | 'AMBIGUOUS_KEY'
  | 'MISSING_COORDINATES'
  | 'INVALID_NUMBER'
  | 'LATITUDE_OUT_OF_RANGE'
  | 'LONGITUDE_OUT_OF_RANGE'
  | 'SWAPPED'
  | 'OUTSIDE_COLOMBIA';

/** En el orden en que se muestran: primero lo que se carga, después lo que hay que revisar. */
export const ROW_STATUS_LABELS: Record<ImportRowStatus, string> = {
  READY: 'Listas para cargar',
  OUTLIER: 'Lejos de los demás puntos',
  KEEPS_EXISTING: 'Conservan la ubicación de campo u oficina',
  SWAPPED: 'Latitud y longitud invertidas',
  OUTSIDE_COLOMBIA: 'Fuera de Colombia',
  LATITUDE_OUT_OF_RANGE: 'Latitud fuera de rango',
  LONGITUDE_OUT_OF_RANGE: 'Longitud fuera de rango',
  INVALID_NUMBER: 'Coordenadas que no son números',
  MISSING_COORDINATES: 'Sin coordenadas',
  DUPLICATE_KEY: 'Repetidas en el archivo',
  UNKNOWN_KEY: 'Predio no encontrado',
  AMBIGUOUS_KEY: 'Corresponden a varios predios',
  MISSING_KEY: 'Sin dato para encontrar el predio',
};

/** Un sistema de coordenadas que se puede elegir. */
export interface CoordinateSystemOption {
  epsg: number;
  label: string;
  /** Grados (latitud y longitud); si no, metros (este y norte). */
  geographic: boolean;
}

export interface CoordinateImportRow {
  line: number;
  /** El dato del archivo con que se buscó el predio. */
  key: string | null;
  status: ImportRowStatus;
  /** Por qué no se carga o qué revisar; null si está lista. */
  message: string | null;
  propertyId: string | null;
  subscriberName: string | null;
  /** Ya en WGS84; null si no se pudo leer. */
  latitude: number | null;
  longitude: number | null;
  /** Fuente de la ubicación que el predio ya tiene; null si no tiene. */
  replaces: LocationSource | null;
}

export interface CoordinateImportReview {
  format: 'CSV' | 'EXCEL' | 'KML' | 'SHAPEFILE';
  key: CoordinateKey;
  availableKeys: CoordinateKey[];
  /** null si hay que elegirlo ([systemRequired]). */
  system: CoordinateSystemOption | null;
  /** Coordenadas en metros sin saber de qué zona: hay que elegir el sistema. */
  systemRequired: boolean;
  counts: Partial<Record<ImportRowStatus, number>>;
  rows: CoordinateImportRow[];
  /** Solo al cargar: cuántas ubicaciones se guardaron. */
  loaded?: number | null;
}

/** Lo que decide quien carga el archivo; null se detecta del archivo. */
export interface CoordinateImportOptions {
  system: number | null;
  key: CoordinateKey | null;
  replaceExisting: boolean;
  includeOutliers: boolean;
}
