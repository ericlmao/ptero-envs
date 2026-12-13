import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
    createExtensionTestHost,
    createTestServer,
    renderView,
    type ExtensionTestHost,
    type RenderedView,
} from '@pterodactyl/sdk/testing';
import * as api from './api';
import type { CustomVariable } from './api';
import CustomVariables from './CustomVariables';
import StartupVariables from './StartupVariables';

vi.mock('./api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./api')>()),
    fetchVariables: vi.fn(),
    createVariable: vi.fn(),
    updateVariable: vi.fn(),
    deleteVariable: vi.fn(),
}));

const SERVER_UUID = '11111111-1111-4111-8111-111111111111';

const variable = (overrides: Partial<CustomVariable> = {}): CustomVariable => ({
    id: 1,
    key: 'API_TOKEN',
    value: 'secret',
    conflict: null,
    updated_at: '2026-12-13T00:00:00+00:00',
    ...overrides,
});

/** A rejection shaped like the Panel's validation response. */
const validationError = (field: string, detail: string) =>
    Object.assign(new Error('Request failed with status code 422'), {
        response: { status: 422, data: { errors: [{ code: 'ValidationException', status: '422', detail, meta: { source_field: field } }] } },
    });

let host: ExtensionTestHost | undefined;
let view: RenderedView | undefined;

function renderSection(server = createTestServer()) {
    host = createExtensionTestHost({ extensionId: 'ptero-envs', prefix: 'penv', server });

    return render(<CustomVariables />, { wrapper: host.Wrapper });
}

beforeEach(() => {
    vi.mocked(api.fetchVariables).mockResolvedValue({ variables: [variable()], limit: 50 });
});

afterEach(() => {
    cleanup();
    host?.dispose();
    host = undefined;
    view?.unmount();
    view = undefined;
});

test('lists the custom variables of the server with their values', async () => {
    vi.mocked(api.fetchVariables).mockResolvedValue({
        variables: [variable(), variable({ id: 2, key: 'REGION', value: 'eu-west' })],
        limit: 50,
    });
    renderSection();

    expect(await screen.findByDisplayValue('secret')).toBeTruthy();
    expect(screen.getByDisplayValue('eu-west')).toBeTruthy();
    expect(screen.getByText('API_TOKEN')).toBeTruthy();
    expect(screen.getByText('REGION')).toBeTruthy();
    expect(api.fetchVariables).toHaveBeenCalledWith(SERVER_UUID);
});

test('shows nothing, and asks the server for nothing, without the startup read permission', () => {
    const { container } = renderSection(createTestServer({ owner: false, permissions: ['control.console', 'startup.update'] }));

    expect(container.textContent).toBe('');
    expect(api.fetchVariables).not.toHaveBeenCalled();
});

test('is read-only for a subuser who may only see the variables', async () => {
    renderSection(createTestServer({ owner: false, permissions: ['startup.read'] }));

    const input = (await screen.findByDisplayValue('secret')) as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'New variable' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete API_TOKEN' })).toBeNull();

    fireEvent.change(input, { target: { value: 'changed' } });
    fireEvent.blur(input);
    expect(api.updateVariable).not.toHaveBeenCalled();
});

test('saves a changed value when the field loses focus', async () => {
    vi.mocked(api.updateVariable).mockImplementation(async (_uuid, id, value) => variable({ id, value }));
    renderSection();

    const input = await screen.findByDisplayValue('secret');
    fireEvent.change(input, { target: { value: 'rotated' } });
    fireEvent.blur(input);

    await waitFor(() => expect(api.updateVariable).toHaveBeenCalledWith(SERVER_UUID, 1, 'rotated'));
    expect(await screen.findByDisplayValue('rotated')).toBeTruthy();
});

test('says why a variable is not set when its name is taken', async () => {
    vi.mocked(api.fetchVariables).mockResolvedValue({ variables: [variable({ conflict: 'defined' })], limit: 50 });
    renderSection();

    expect(await screen.findByText('Not set')).toBeTruthy();
    expect(screen.getByText(/the egg of this server now defines a variable of this name/)).toBeTruthy();
});

test('offers to add the first variable when the server has none', async () => {
    vi.mocked(api.fetchVariables).mockResolvedValue({ variables: [], limit: 50 });
    renderSection();

    expect(await screen.findByText('No custom variables')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New variable' })).toBeTruthy();
});

test('adds a variable, writing its name in capitals', async () => {
    const user = userEvent.setup();
    vi.mocked(api.createVariable).mockImplementation(async (_uuid, input) => {
        const created = variable({ id: 2, ...input });
        // The list is fetched again after a change.
        vi.mocked(api.fetchVariables).mockResolvedValue({ variables: [variable(), created], limit: 50 });

        return created;
    });
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'New variable' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'max-players');
    await user.type(within(dialog).getByLabelText('Value'), '20');
    await user.click(within(dialog).getByRole('button', { name: 'Add variable' }));

    await waitFor(() => expect(api.createVariable).toHaveBeenCalledWith(SERVER_UUID, { key: 'MAX_PLAYERS', value: '20' }));
    expect(await screen.findByDisplayValue('20')).toBeTruthy();
    expect(screen.getByText('MAX_PLAYERS')).toBeTruthy();
});

test('refuses a name the Panel keeps for itself before asking the server', async () => {
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'New variable' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'SERVER_MEMORY');
    await user.click(within(dialog).getByRole('button', { name: 'Add variable' }));

    expect(await within(dialog).findByText('The Panel sets SERVER_MEMORY itself, so it cannot be a custom variable.')).toBeTruthy();
    expect(api.createVariable).not.toHaveBeenCalled();
});

test('shows the reason the server gives for refusing a name', async () => {
    const user = userEvent.setup();
    const reason = 'This server already has a variable named SERVER_JARFILE, from its egg or from the Panel.';
    vi.mocked(api.createVariable).mockRejectedValue(validationError('key', reason));
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'New variable' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'SERVER_JARFILE');
    await user.click(within(dialog).getByRole('button', { name: 'Add variable' }));

    expect(await within(dialog).findByText(reason)).toBeTruthy();
    expect(screen.queryByDisplayValue('SERVER_JARFILE')).toBeTruthy();
});

test('deletes a variable after confirming', async () => {
    const user = userEvent.setup();
    vi.mocked(api.deleteVariable).mockResolvedValue(undefined);
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Delete API_TOKEN' }));
    const dialog = await screen.findByRole('alertdialog').catch(() => screen.findByRole('dialog'));
    expect(api.deleteVariable).not.toHaveBeenCalled();

    vi.mocked(api.fetchVariables).mockResolvedValue({ variables: [], limit: 50 });
    await user.click(within(dialog).getByRole('button', { name: 'Delete variable' }));

    await waitFor(() => expect(api.deleteVariable).toHaveBeenCalledWith(SERVER_UUID, 1));
    expect(await screen.findByText('No custom variables')).toBeTruthy();
});

test('does not offer another variable once the server has as many as it can', async () => {
    vi.mocked(api.fetchVariables).mockResolvedValue({ variables: [variable()], limit: 1 });
    renderSection();

    const button = (await screen.findByRole('button', { name: 'New variable' })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
});

test('offers to try again when the variables cannot be loaded', async () => {
    vi.mocked(api.fetchVariables).mockRejectedValue(new Error('Network Error'));
    renderSection();

    expect(await screen.findByText(/The custom variables could not be loaded\./, undefined, { timeout: 10_000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});

test('keeps the variables of the egg on the Startup page', () => {
    // Stacked over classic as the views of a theme, the way the Panel stacks an extension's layer.
    view = renderView('server.startup.variables', {
        themes: [{ views: { 'server.startup.variables': StartupVariables } }],
        fixture: 'variables',
        prefix: 'penv',
    });

    expect(within(view.container).getByText('Variables')).toBeTruthy();
    expect(view.container.querySelectorAll('input').length).toBeGreaterThan(0);
});
