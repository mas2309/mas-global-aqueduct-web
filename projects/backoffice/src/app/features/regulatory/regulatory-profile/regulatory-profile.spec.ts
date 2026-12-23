import { TestBed } from '@angular/core/testing';
import { authResponse, user } from '../../../../testing/fixtures';
import { PageTestContext, settle, setUpPage, textOf } from '../../../../testing/setup';
import { ORGANIZATIONS_URL } from '../../organizations/organizations-api';
import { REGULATORY_PROFILE_URL, RegulatoryProfile, RegulatoryRules } from '../regulatory.models';
import { RegulatoryProfilePage } from './regulatory-profile';

const ID = 'org-1';
const PROFILE_URL = `${ORGANIZATIONS_URL}/${ID}/regulatory-profile`;

const FREE_RULES: RegulatoryRules = {
  basicConsumption: null,
  subsidyCaps: {},
  deviation: {
    threshold: 40,
    percentAtOrAbove: 35,
    percentBelow: 65,
    historyMonths: 6,
    reviewRequired: false,
    firstReadingCeiling: 50,
  },
  minDeliveryDaysBeforeDue: null,
  legalInvoiceContent: false,
  reportsToSui: false,
  contributionFloors: { stratum5: null, stratum6: null, commercial: null, industrial: null },
  invoiceDiscountsAllowed: true,
};

const FREE_PROFILE: RegulatoryProfile = {
  framework: 'NONE',
  methodology: null,
  altitudeBand: null,
  stratificationSource: null,
  census: null,
  classification: null,
  rules: FREE_RULES,
  preset: FREE_RULES,
  customizedRules: [],
  serviceAreasEnabled: false,
  usesServiceAreas: false,
};

describe('RegulatoryProfilePage', () => {
  let context: PageTestContext;
  let element: HTMLElement;

  afterEach(() => context.http.verify());

  async function open(): Promise<RegulatoryProfilePage> {
    context = setUpPage({
      session: authResponse({
        user: user({ platformAdmin: true }),
        organization: null,
        organizations: [],
      }),
    });
    const fixture = TestBed.createComponent(RegulatoryProfilePage);
    fixture.componentRef.setInput('id', ID);
    element = fixture.nativeElement;
    await settle();
    context.http.expectOne(PROFILE_URL).flush(FREE_PROFILE);
    await settle();
    return fixture.componentInstance;
  }

  it('la plataforma guarda el perfil del prestador enviando todas las reglas', async () => {
    const page = await open();

    expect(textOf(element)).toContain('Perfil regulatorio');
    page['form'].controls.stratificationSource.setValue('MUNICIPAL_DECREE');
    page['form'].controls.serviceAreasEnabled.setValue(true);
    page['form'].controls.rules.controls.deviation.controls.percentBelow.setValue(100);
    page['form'].controls.rules.controls.caps.controls.s1.setValue(70);
    page['form'].controls.rules.controls.contributionFloors.controls.stratum6.setValue(60);
    page['form'].controls.rules.controls.invoiceDiscountsAllowed.setValue(false);
    page['submit']();

    const request = context.http.expectOne(PROFILE_URL);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      framework: 'NONE',
      altitudeBand: null,
      stratificationSource: 'MUNICIPAL_DECREE',
      serviceAreasEnabled: true,
      census: null,
      rules: {
        ...FREE_RULES,
        subsidyCaps: { '1': 70 },
        deviation: { ...FREE_RULES.deviation, percentBelow: 100 },
        contributionFloors: { ...FREE_RULES.contributionFloors, stratum6: 60 },
        invoiceDiscountsAllowed: false,
      },
    });
    request.flush({
      ...FREE_PROFILE,
      framework: 'LARGE_PROVIDERS',
      stratificationSource: 'MUNICIPAL_DECREE',
      customizedRules: ['subsidyCaps'],
    });
    await settle();
    // El conteo de reglas ajustadas sale en la confirmación y en la tarjeta, con el nombre de la regla
    expect(document.body.textContent).toContain(
      'Perfil regulatorio guardado. Reglas ajustadas respecto a los valores por defecto: 1.',
    );
    expect(document.body.textContent).toContain('topes de subsidio');
  });

  it('propone los valores por defecto del marco elegido', async () => {
    const page = await open();

    page['form'].controls.framework.setValue('LARGE_PROVIDERS');
    page['form'].controls.altitudeBand.setValue('ABOVE_2000');
    page['applyPreset']();

    const request = context.http.expectOne(
      (candidate) =>
        candidate.url === `${REGULATORY_PROFILE_URL}/presets` &&
        candidate.params.get('framework') === 'LARGE_PROVIDERS' &&
        candidate.params.get('altitudeBand') === 'ABOVE_2000',
    );
    request.flush({
      ...FREE_RULES,
      basicConsumption: 11,
      subsidyCaps: { '1': 70, '2': 40 },
      deviation: { ...FREE_RULES.deviation, reviewRequired: true },
      contributionFloors: { stratum5: 50, stratum6: 60, commercial: 50, industrial: 30 },
      invoiceDiscountsAllowed: false,
    });
    await settle();

    const rules = page['form'].controls.rules.getRawValue();
    expect(rules.basicConsumption).toBe(11);
    expect(rules.caps.s2).toBe(40);
    expect(rules.deviation.reviewRequired).toBe(true);
    expect(rules.contributionFloors.industrial).toBe(30);
    expect(rules.invoiceDiscountsAllowed).toBe(false);
  });
  it('con pequeños prestadores no envía sin altitud ni suscriptores y dice qué falta', async () => {
    const page = await open();

    page['form'].controls.framework.setValue('SMALL_PROVIDERS');
    page['form'].controls.census.controls.waterSubscribers.setValue(3000);
    page['submit']();
    await settle();

    // Sin request: el servidor solo devolvería un mensaje genérico
    context.http.expectNone(PROFILE_URL);
    expect(document.body.textContent).toContain(
      'Falta la altitud del municipio, los suscriptores de alcantarillado (0 si no presta el servicio).',
    );
    expect(textOf(element)).toContain('Obligatorio: 0 si no presta alcantarillado');
  });

  it('avisa que más de 5.000 suscriptores urbanos corresponden a la CRA 688', async () => {
    const page = await open();

    page['form'].controls.framework.setValue('SMALL_PROVIDERS');
    page['form'].controls.altitudeBand.setValue('BETWEEN_1000_AND_2000');
    page['form'].controls.census.patchValue({ waterSubscribers: 6000, sewerageSubscribers: 0 });
    page['submit']();
    await settle();

    context.http.expectNone(PROFILE_URL);
    expect(document.body.textContent).toContain('«Más de 5.000 suscriptores (CRA 688)»');
  });

  it('con pequeños prestadores completos envía las condiciones', async () => {
    const page = await open();

    page['form'].controls.framework.setValue('SMALL_PROVIDERS');
    page['form'].controls.altitudeBand.setValue('BETWEEN_1000_AND_2000');
    page['form'].controls.census.patchValue({ waterSubscribers: 3000, sewerageSubscribers: 0 });
    page['submit']();

    const request = context.http.expectOne(PROFILE_URL);
    expect(request.request.body.census).toEqual({
      waterSubscribers: 3000,
      sewerageSubscribers: 0,
      ruralMajority: false,
      onlyRural: false,
      communityManager: false,
      communityInFirstSegment: false,
    });
    request.flush(FREE_PROFILE);
    await settle();
  });

  it('sin marco regulado no exige la altitud ni las condiciones', async () => {
    const page = await open();

    page['form'].controls.framework.setValue('SMALL_PROVIDERS');
    page['form'].controls.framework.setValue('NONE');
    page['submit']();

    context.http.expectOne(PROFILE_URL).flush(FREE_PROFILE);
    await settle();
  });
});
