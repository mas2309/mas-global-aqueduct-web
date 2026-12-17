/** Cálculos con coordenadas WGS84 que no dependen del mapa. */

export interface LatLon {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_METERS = 6_371_000;

/** Caja de Colombia, con San Andrés y Providencia: la misma que valida el backend. */
const COLOMBIA = { south: -4.3, north: 13.6, west: -82, east: -66.8 };

/** Distancia en línea recta (Haversine), en metros. */
export function metersBetween(a: LatLon, b: LatLon): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(h));
}

export function isInColombia(point: LatLon): boolean {
  return (
    point.latitude >= COLOMBIA.south &&
    point.latitude <= COLOMBIA.north &&
    point.longitude >= COLOMBIA.west &&
    point.longitude <= COLOMBIA.east
  );
}

/** Seis decimales (unos 11 cm), como los guarda el backend. */
export function roundCoordinate(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Una coordenada escrita a mano: acepta coma o punto decimal («4,9295» o «4.9295»). null si no es un número.
 */
export function parseCoordinate(text: string | null | undefined): number | null {
  const normalized = (text ?? '').trim().replace(',', '.');
  if (!/^[-+]?\d+(\.\d+)?$/.test(normalized)) {
    return null;
  }
  return Number(normalized);
}

/** «45 m» o «1,2 km», para decir cuánto se mueve un punto. */
export function distanceLabel(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} km`;
}
