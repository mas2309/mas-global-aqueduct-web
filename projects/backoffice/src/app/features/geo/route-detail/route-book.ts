import { ServicePoint } from '../geo.models';

/**
 * El libro de ruta en CSV (punto y coma, con BOM para que Excel lo abra bien en español). Se puede volver a cargar
 * tal cual: el predio se encuentra por su NUIU, y el medidor y el código anterior van como referencia con nombres de
 * columna que la carga no usa para buscar.
 */
export function routeBookCsv(routeName: string, points: ServicePoint[]): string {
  const header = [
    'Ruta',
    'Secuencia',
    'NUIU',
    'Código suscriptor',
    'Nombre',
    'Dirección',
    'Sector',
    'Medidor (ref.)',
    'Código anterior (ref.)',
    'Latitud',
    'Longitud',
  ];
  const rows = points.map((point, index) => [
    routeName,
    String(index + 1),
    String(point.propertyCode),
    String(point.subscriberCode),
    point.subscriberName,
    point.address,
    point.sector ?? '',
    point.meterSerial ?? '',
    point.legacyCode ?? '',
    point.location ? String(point.location.latitude) : '',
    point.location ? String(point.location.longitude) : '',
  ]);
  return '\uFEFF' + [header, ...rows].map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n';
}

function cell(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
