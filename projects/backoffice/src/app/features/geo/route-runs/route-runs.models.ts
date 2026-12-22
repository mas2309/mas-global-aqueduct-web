/** Contratos de /api/v1/route-runs (módulo geo del backend): recorridos reales de las rutas de lectura. */
import { LatLon, metersBetween } from '../geo-utils';

export const ROUTE_RUNS_URL = '/api/v1/route-runs';

export interface RunSummary {
  id: string;
  /** null si la ruta se borró después. */
  routeId: string | null;
  routeName: string;
  periodId: string | null;
  operatorId: string;
  startedAt: string;
  /** null mientras la ruta siga iniciada en el celular. */
  finishedAt: string | null;
  points: number;
  readings: number;
}

export interface TrackPoint {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  recordedAt: string;
}

/** Una lectura del recorrido, en el orden en que se tomó. */
export interface RunVisit {
  propertyId: string;
  /** Orden real, desde 1. */
  order: number;
  /** Su lugar en la ruta; null si ya no está en ella. */
  plannedSequence: number | null;
  at: string;
  latitude: number;
  longitude: number;
  /** Distancia al punto registrado del predio; null si no está ubicado. */
  metersFromLocation: number | null;
  far: boolean;
  outOfOrder: boolean;
}

export interface PlannedStop {
  propertyId: string;
  sequence: number;
  latitude: number | null;
  longitude: number | null;
}

export interface RunDetail {
  run: RunSummary;
  track: TrackPoint[];
  visits: RunVisit[];
  planned: PlannedStop[];
  startLatitude: number | null;
  startLongitude: number | null;
  /** En línea recta, en metros. */
  trackMeters: number;
  plannedMeters: number;
  durationMinutes: number;
  readingsPerHour: number;
  notVisited: string[];
  outOfOrder: number;
  farReadings: number;
  /** Desde cuántos metros una lectura se considera lejos de su punto. */
  farMeters: number;
}

export type SuggestionBasis = 'NEARBY' | 'LAST_RUN' | 'LAST_RUN_IMPROVED';

/** Una ubicación que conviene revisar: las lecturas del predio se toman, una y otra vez, en otro lugar. */
export interface LocationCorrection {
  propertyId: string;
  /** El promedio de dónde se tomaron las lecturas. */
  suggested: LatLon;
  /** Cuántos recorridos coinciden. */
  runs: number;
  /** A cuánto queda del punto registrado. */
  meters: number;
}

/** Las lecturas lejanas de un mismo predio deben caer a menos de esto entre sí para sugerir moverlo. */
export const CLUSTER_METERS = 50;

/**
 * Predios cuya lectura se tomó lejos de su punto registrado en al menos dos recorridos, y cada vez en el mismo
 * lugar: probablemente el punto está mal ubicado. Una sola vez, o cada vez en un sitio distinto, no basta (pudo ser
 * una lectura tomada desde otro lado o mala señal).
 */
export function locationCorrections(details: RunDetail[]): LocationCorrection[] {
  const byProperty = new Map<string, RunVisit[]>();
  for (const detail of details) {
    for (const visit of detail.visits) {
      if (visit.far) {
        byProperty.set(visit.propertyId, [...(byProperty.get(visit.propertyId) ?? []), visit]);
      }
    }
  }
  const corrections: LocationCorrection[] = [];
  for (const [propertyId, visits] of byProperty) {
    if (visits.length < 2) {
      continue;
    }
    const suggested: LatLon = {
      latitude: average(visits.map((visit) => visit.latitude)),
      longitude: average(visits.map((visit) => visit.longitude)),
    };
    const together = visits.every((a) =>
      visits.every((b) => metersBetween(a, b) <= CLUSTER_METERS),
    );
    if (together) {
      corrections.push({
        propertyId,
        suggested,
        runs: visits.length,
        meters: Math.round(average(visits.map((visit) => visit.metersFromLocation ?? 0))),
      });
    }
  }
  return corrections.sort((a, b) => b.meters - a.meters);
}

/** «1 h 25 min», «40 min». */
export function durationLabel(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const rest = minutes % 60;
  return rest === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${rest} min`;
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
