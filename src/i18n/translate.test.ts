import { describe, expect, it } from 'vitest';
import { ES } from './es';
import { isLanguage, translate } from './translate';

describe('translate', () => {
  it('returns the English text unchanged in English', () => {
    expect(translate('en', 'Sign out')).toBe('Sign out');
  });

  it('returns the Spanish text in Spanish', () => {
    expect(translate('es', 'Sign out')).toBe('Cerrar sesión');
  });

  it('keeps the English text when a sentence has no Spanish yet, so nothing goes blank', () => {
    expect(translate('es', 'A sentence nobody translated')).toBe('A sentence nobody translated');
  });

  it('fills in {names} after choosing the language', () => {
    expect(translate('en', 'Organisation: {name}. Change organisation', { name: 'NRC US' })).toBe('Organisation: NRC US. Change organisation');
    expect(translate('es', 'Organisation: {name}. Change organisation', { name: 'NRC US' })).toBe('Organización: NRC US. Cambiar organización');
  });

  it('leaves an unknown {name} as it is rather than printing undefined', () => {
    expect(translate('en', 'Hello {who}', {})).toBe('Hello {who}');
  });

  it('accepts only the two languages it has', () => {
    expect(isLanguage('en')).toBe(true);
    expect(isLanguage('es')).toBe(true);
    expect(isLanguage('fr')).toBe(false);
    expect(isLanguage(null)).toBe(false);
  });
});

describe('the Spanish list', () => {
  it('keeps every {name} of the English text in its Spanish text', () => {
    const names = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const [en, es] of Object.entries(ES)) expect(names(es), en).toBe(names(en));
  });

  it('has no empty Spanish text', () => {
    for (const [en, es] of Object.entries(ES)) expect(es.trim(), en).not.toBe('');
  });
});
