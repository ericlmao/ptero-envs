import { expect, test } from 'vitest';
import { fieldErrors, isBuiltInName, type CustomVariable } from './api';
import { normalizeName, validateName, validateValue } from './NewVariableDialog';

const existing: CustomVariable[] = [
    { id: 1, key: 'API_TOKEN', value: 'secret', conflict: null, updated_at: '2026-12-13T00:00:00+00:00' },
];

test('writes a typed name in capitals with underscores between words', () => {
    expect(normalizeName('  max-players ')).toBe('MAX_PLAYERS');
    expect(normalizeName('api token')).toBe('API_TOKEN');
    expect(normalizeName('ALREADY_FINE_1')).toBe('ALREADY_FINE_1');
});

test('accepts a free name and refuses the others with a reason', () => {
    expect(validateName('MAX_PLAYERS', existing)).toBeUndefined();
    expect(validateName('_PRIVATE', existing)).toBeUndefined();
    expect(validateName('', existing)).toMatch(/Enter a name/);
    expect(validateName('1ST', existing)).toMatch(/do not start with a digit/);
    expect(validateName('WITH.DOT', existing)).toMatch(/capital letters, digits and underscores/);
    expect(validateName('A'.repeat(129), existing)).toMatch(/128 characters/);
    expect(validateName('API_TOKEN', existing)).toMatch(/already has a custom variable named API_TOKEN/);
    expect(validateName('STARTUP', existing)).toMatch(/The Panel sets STARTUP itself/);
    expect(validateName('P_SERVER_UUID', existing)).toMatch(/The Panel sets P_SERVER_UUID itself/);
});

test('knows the names the Panel and Wings set on every server', () => {
    for (const name of ['TZ', 'STARTUP', 'SERVER_MEMORY', 'SERVER_IP', 'SERVER_PORT', 'P_SERVER_LOCATION']) {
        expect(isBuiltInName(name)).toBe(true);
    }
    expect(isBuiltInName('SERVER_JARFILE')).toBe(false);
    expect(isBuiltInName('PATH')).toBe(false);
});

test('accepts an empty value and refuses line breaks and overlong values', () => {
    expect(validateValue('')).toBeUndefined();
    expect(validateValue('with spaces and = signs')).toBeUndefined();
    expect(validateValue('two\nlines')).toMatch(/line breaks/);
    expect(validateValue('x'.repeat(4097))).toMatch(/4096 characters/);
});

test('reads validation messages from the response by field', () => {
    const cause = {
        response: {
            data: {
                errors: [
                    { detail: 'First key message.', meta: { source_field: 'key' } },
                    { detail: 'Second key message.', meta: { source_field: 'key' } },
                    { detail: 'Value message.', meta: { source_field: 'value' } },
                    { detail: 'No field.' },
                ],
            },
        },
    };

    expect(fieldErrors(cause)).toEqual({ key: 'First key message.', value: 'Value message.' });
    expect(fieldErrors(new Error('Network Error'))).toEqual({});
});
