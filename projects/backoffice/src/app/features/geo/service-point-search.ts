import { ServicePoint } from './geo.models';

/** Sin tildes ni mayúsculas: «pena» encuentra a «Ana Peña». */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Todas las palabras de la búsqueda aparecen en el código, nombre, dirección, sector, medidor o códigos. */
export function matchesQuery(point: ServicePoint, query: string): boolean {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return true;
  }
  const text = normalizeText(
    [
      point.subscriberCode,
      point.subscriberName,
      point.address,
      point.sector,
      point.meterSerial,
      point.legacyCode,
      point.propertyCode,
    ]
      .filter((value) => value !== null && value !== undefined)
      .join(' '),
  );
  return words.every((word) => text.includes(word));
}
