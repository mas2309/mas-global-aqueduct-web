/** Contratos de /api/v1/reading-routes (módulo geo del backend): rutas de lectura y su orden de visita. */
import { ServicePoint } from '../geo.models';

export const READING_ROUTES_URL = '/api/v1/reading-routes';

export const MAX_ROUTE_NAME = 80;

export interface ReadingRoute {
  id: string;
  name: string;
  /** Dónde empieza el recorrido (p. ej. la oficina); null si empieza en el primer punto. */
  startLatitude: number | null;
  startLongitude: number | null;
  /** Puntos de la ruta. */
  stops: number;
  /** Cuántos tienen ubicación. */
  located: number;
}

/** El inicio va con sus dos coordenadas o sin ninguna. */
export interface RouteRequest {
  name: string;
  startLatitude: number | null;
  startLongitude: number | null;
}

export interface RouteStop {
  /** Posición en el orden de visita, desde 1. */
  sequence: number;
  point: ServicePoint;
}

export interface PropertiesRequest {
  propertyIds: string[];
}

export interface RouteSuggestion {
  /** Todos los predios de la ruta en el orden sugerido; los que no tienen ubicación van al final. */
  order: string[];
  /** Recorrido en línea recta con el orden actual, en metros. */
  metersBefore: number;
  metersAfter: number;
  unlocated: number;
  /** De dónde sale el orden: por cercanía o del último recorrido (KAN-34). */
  basedOn?: 'NEARBY' | 'LAST_RUN' | 'LAST_RUN_IMPROVED';
  /** El recorrido del que sale el orden; null si es por cercanía. */
  basedOnRunId?: string | null;
  basedOnRunStartedAt?: string | null;
}

export type BookKey = 'METER' | 'LEGACY_CODE' | 'PROPERTY_CODE' | 'SUBSCRIBER_CODE';

export const BOOK_KEY_LABELS: Record<BookKey, string> = {
  METER: 'serial del medidor',
  LEGACY_CODE: 'código anterior',
  PROPERTY_CODE: 'NUIU',
  SUBSCRIBER_CODE: 'código del suscriptor',
};

export interface BookRoute {
  name: string;
  stops: number;
  /** La ruta no existía: se crea al cargar. */
  created: boolean;
}

export interface BookProblem {
  line: number;
  key: string | null;
  message: string;
}

export interface BookResponse {
  key: BookKey;
  rows: number;
  routes: BookRoute[];
  problems: BookProblem[];
  /** Sin errores y sin validateOnly. */
  saved: boolean;
}
