import { ServiceType } from '../organizations/organization.models';

/** Contratos de /api/v1/subscribers y /api/v1/properties (módulo subscribers del backend). */

export type DocumentType = 'CC' | 'CE' | 'NIT' | 'TI' | 'PASSPORT';

export type SubscriberStatus = 'ACTIVE' | 'INACTIVE';

export interface Subscriber {
  id: string;
  /** Consecutivo dentro del prestador: el número que conocen el fontanero y el usuario. */
  code: number;
  fullName: string;
  documentType: DocumentType | null;
  documentNumber: string | null;
  email: string | null;
  phone: string | null;
  status: SubscriberStatus;
  /** Asociado del gestor comunitario: solo a ellos se cobra el reconocimiento de inversiones. */
  associate: boolean;
  /**
   * Servicios del suscriptor sumando sus predios, con el mejor estado entre ellos. Solo en el listado: no todos
   * los de acueducto tienen aseo o alcantarillado.
   */
  services?: SubscriberService[] | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriberRequest {
  fullName: string;
  documentType: DocumentType | null;
  documentNumber: string | null;
  email: string | null;
  phone: string | null;
}

export type PropertyUsage = 'RESIDENTIAL' | 'COMMERCIAL' | 'INDUSTRIAL' | 'OFFICIAL' | 'SPECIAL';

/** `CUT`: corte, más grave que la suspensión; se restablece reinstalando el servicio. */
export type ConnectionStatus = 'ACTIVE' | 'SUSPENDED' | 'CUT';

/** Acometida: un servicio conectado a un predio. */
export interface PropertyService {
  serviceType: ServiceType;
  meterSerial: string | null;
  status: ConnectionStatus;
  connectedAt: string;
}

/**
 * Lectura de arranque del medidor: la que marcaba al llegar a la plataforma. La primera lectura parte de ella en
 * lugar de 0.
 */
export interface InitialReading {
  /** `null` si no se cargó: la primera lectura parte de 0. */
  value: number | null;
  /** El predio aún no tiene lecturas del servicio: todavía se puede cambiar. */
  editable: boolean;
}

export interface Property {
  id: string;
  subscriberId: string;
  /** Su NUIU: el código único del predio. */
  code: number;
  address: string;
  sector: string | null;
  usage: PropertyUsage;
  /** Estrato 1 a 6; solo en predios residenciales. */
  stratum: number | null;
  /** Número predial nacional de 30 dígitos. */
  cadastralNumber: string | null;
  cadastralAddress: string | null;
  /** Código DANE del municipio, de 5 dígitos. */
  municipalityCode: string | null;
  /** Centro poblado, de 3 dígitos. */
  settlementCode: string | null;
  serviceAreaId: string | null;
  /** Número de usuario o de cuenta en el sistema anterior del prestador. */
  legacyCode: string | null;
  services: PropertyService[];
  createdAt: string;
  updatedAt: string;
}

/** Sin datos catastrales, área ni código anterior, el servidor conserva los que el predio ya tenga. */
export interface PropertyRequest {
  address: string;
  sector: string | null;
  usage: PropertyUsage;
  stratum: number | null;
  cadastralNumber?: string;
  cadastralAddress?: string;
  municipalityCode?: string;
  settlementCode?: string;
  serviceAreaId?: string;
  legacyCode?: string;
}

export const DOCUMENT_TYPES: readonly DocumentType[] = ['CC', 'CE', 'NIT', 'TI', 'PASSPORT'];

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  CC: 'Cédula de ciudadanía',
  CE: 'Cédula de extranjería',
  NIT: 'NIT',
  TI: 'Tarjeta de identidad',
  PASSPORT: 'Pasaporte',
};

export const PROPERTY_USAGES: readonly PropertyUsage[] = [
  'RESIDENTIAL',
  'COMMERCIAL',
  'INDUSTRIAL',
  'OFFICIAL',
  'SPECIAL',
];

export const PROPERTY_USAGE_LABELS: Record<PropertyUsage, string> = {
  RESIDENTIAL: 'Residencial',
  COMMERCIAL: 'Comercial',
  INDUSTRIAL: 'Industrial',
  OFFICIAL: 'Oficial',
  SPECIAL: 'Especial',
};

export const STRATA: readonly number[] = [1, 2, 3, 4, 5, 6];

/** Servicios que se facturan por lectura de medidor (igual que `ServiceType.isMetered` en el backend). */
export const METERED_SERVICES: ReadonlySet<ServiceType> = new Set<ServiceType>([
  'WATER',
  'NATURAL_GAS',
  'ELECTRICITY',
]);

/** Código con ceros a la izquierda, como se imprime en las facturas: 000042. */
export function formatCode(code: number): string {
  return String(code).padStart(6, '0');
}

/** Enlace del portal público del suscriptor; `null` si el portal no está configurado en el ambiente. */
export interface PortalLink {
  url: string | null;
}

/** Resultado de la carga inicial: con un solo error no se importa ninguna fila. */
export interface ImportResult {
  /** Filas con datos en el archivo. */
  rows: number;
  imported: number;
  /** `line` es la línea del archivo; la 1 es el encabezado. */
  errors: { line: number; message: string }[];
}

/** Un servicio de un suscriptor en el listado: activo si se le factura en alguno de sus predios. */
export interface SubscriberService {
  serviceType: ServiceType;
  status: ConnectionStatus;
}

/** Cuántos tienen cada servicio del prestador (`GET /subscribers/service-counts`). */
export interface ServiceCount {
  serviceType: ServiceType;
  /** Suscriptores con al menos un predio conectado. */
  subscribers: number;
  /** Predios conectados, en cualquier estado. */
  connections: number;
  /** Acometidas activas: las que se facturan. */
  active: number;
}
