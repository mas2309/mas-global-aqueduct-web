/** Las cargas desde archivo, como aparecen en la URL de la API. */
export type ImportKind = 'subscribers' | 'consumption-history' | 'services';

/** Las columnas que entiende una carga (`GET /imports/{kind}/columns`). */
export interface ImportColumns {
  /** En el orden de la plantilla; `options` vacía si la columna es libre. */
  columns: { name: string; options: string[] }[];
  /** El archivo trae al menos una columna de cada grupo. */
  requiredGroups: string[][];
}

/**
 * Cómo leer un archivo que no viene en la plantilla. Se envía como la parte `mapping` al importar.
 * `columns`: columna del archivo → columna de la carga ('' = no cargarla).
 * `values`: columna de la carga → (valor del archivo → opción).
 * `fixed`: columna de la carga que el archivo no trae → el mismo valor para todas las filas.
 */
export interface ImportMapping {
  columns: Record<string, string>;
  values: Record<string, Record<string, string>>;
  fixed?: Record<string, string>;
}

export interface ValueAnalysis {
  value: string;
  /** Filas que traen el valor. */
  rows: number;
  /** Opción que le corresponde; null si no se reconoce. */
  suggestion: string | null;
}

export interface ColumnAnalysis {
  /** Encabezado tal como viene en el archivo. */
  header: string;
  /** Encabezado normalizado: la clave de `ImportMapping.columns`. */
  name: string;
  /** Columna de la carga que se propone; null si ninguna. */
  target: string | null;
  assigned: boolean;
  samples: string[];
  /** Solo si `target` acepta ciertos valores. */
  values: ValueAnalysis[];
  /** Hay más valores distintos que los listados. */
  moreValues: boolean;
}

export interface ImportAnalysis {
  rows: number;
  columns: ColumnAnalysis[];
  missing: string[][];
  /** No falta nada: se puede revisar tal cual. */
  ready: boolean;
  proposal: ImportMapping;
}

/** La propuesta con la ayuda del asistente (`POST /imports/{kind}/assist`). */
export interface ImportAssistance {
  analysis: ImportAnalysis;
  /** El asistente respondió; si no, la propuesta es solo por sinónimos. */
  assisted: boolean;
  /** Dudas del asistente para quien sube el archivo. */
  questions: string[];
}

const COLUMN_LABELS: Record<string, string> = {
  codigo_anterior: 'Código anterior',
  nombre: 'Nombre',
  tipo_documento: 'Tipo de documento',
  documento: 'Documento',
  telefono: 'Teléfono',
  correo: 'Correo',
  direccion: 'Dirección',
  sector: 'Sector o vereda',
  uso: 'Uso',
  estrato: 'Estrato',
  servicio: 'Servicio',
  medidor: 'Medidor',
  lectura_inicial: 'Lectura inicial',
  deuda_anterior: 'Deuda anterior',
  financiacion: 'Financiación',
  financiacion_saldo: 'Saldo de la financiación',
  financiacion_cuotas: 'Cuotas de la financiación',
  predio: 'Predio',
  suscriptor: 'Código de suscriptor',
  periodo: 'Periodo',
  ano: 'Año',
  consumo: 'Consumo',
};

/** Nombre de una columna de la carga para mostrar. */
export function columnLabel(name: string): string {
  return COLUMN_LABELS[name] ?? name.replaceAll('_', ' ');
}
