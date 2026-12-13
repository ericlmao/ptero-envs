import { http } from '@pterodactyl/sdk';

/**
 * The Panel's own startup permissions, the ones that cover the egg's variables. The server owner
 * and administrators hold both.
 */
export const READ_PERMISSION = 'startup.read';
export const UPDATE_PERMISSION = 'startup.update';

export const MAX_NAME_LENGTH = 128;
export const MAX_VALUE_LENGTH = 4096;

/** Capital letters, digits and underscores, not starting with a digit. */
export const NAME_PATTERN = /^[A-Z_][A-Z0-9_]*$/;

/** Names the Panel or Wings sets on every server itself. */
const BUILT_IN_NAMES = ['TZ', 'STARTUP', 'SERVER_MEMORY', 'SERVER_IP', 'SERVER_PORT'];
const PANEL_PREFIX = 'P_';

export const isBuiltInName = (name: string): boolean => BUILT_IN_NAMES.includes(name) || name.startsWith(PANEL_PREFIX);

/**
 * Why the server does not get a variable: the Panel or Wings keeps the name, the egg (or the
 * Panel's configuration) defines it, or an administrator blocked it.
 */
export type Conflict = 'built_in' | 'defined' | 'blocked';

export interface CustomVariable {
    id: number;
    key: string;
    value: string;
    conflict: Conflict | null;
    updated_at: string;
}

export interface CustomVariables {
    variables: CustomVariable[];
    /** The most custom variables the server can have. */
    limit: number;
}

const endpoint = (serverUuid: string): string =>
    `/api/client/servers/${encodeURIComponent(serverUuid)}/extensions/ptero-envs/variables`;

export const variablesQueryKey = (serverUuid: string) => ['ext-ptero-envs', serverUuid, 'variables'] as const;

export const fetchVariables = async (serverUuid: string): Promise<CustomVariables> => {
    const body = (await http.get<{ data: CustomVariable[]; meta: { limit: number } }>(endpoint(serverUuid))).data;

    return { variables: body.data, limit: body.meta.limit };
};

export const createVariable = async (serverUuid: string, input: { key: string; value: string }): Promise<CustomVariable> =>
    (await http.post<{ data: CustomVariable }>(endpoint(serverUuid), input)).data.data;

export const updateVariable = async (serverUuid: string, id: number, value: string): Promise<CustomVariable> =>
    (await http.patch<{ data: CustomVariable }>(`${endpoint(serverUuid)}/${id}`, { value })).data.data;

export const deleteVariable = async (serverUuid: string, id: number): Promise<void> => {
    await http.delete(`${endpoint(serverUuid)}/${id}`);
};

/** Validation messages the server sent back, by the request field they belong to. */
export function fieldErrors(cause: unknown): Record<string, string> {
    const data = (cause as { response?: { data?: unknown } } | null)?.response?.data;
    const errors = (data as { errors?: unknown } | null | undefined)?.errors;
    if (!Array.isArray(errors)) return {};

    const messages: Record<string, string> = {};
    for (const error of errors as ({ detail?: unknown; meta?: { source_field?: unknown } } | null)[]) {
        const field = error?.meta?.source_field;
        if (typeof field === 'string' && typeof error?.detail === 'string' && !(field in messages)) {
            messages[field] = error.detail;
        }
    }

    return messages;
}
