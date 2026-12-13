import { useEffect, useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Dialog, Form, httpErrorToHuman, toast, useAppForm } from '@pterodactyl/sdk';
import {
    MAX_NAME_LENGTH,
    MAX_VALUE_LENGTH,
    NAME_PATTERN,
    createVariable,
    fieldErrors,
    isBuiltInName,
    variablesQueryKey,
    type CustomVariable,
    type CustomVariables,
} from './api';

interface Props {
    open: boolean;
    onClose: () => void;
    serverUuid: string;
    /** The custom variables the server already has. */
    existing: readonly CustomVariable[];
}

interface FormValues {
    key: string;
    value: string;
}

const FIELDS = ['key', 'value'] as const;

/**
 * Names are written in capitals, and a space or dash between words becomes an underscore. The
 * field shows capitals while typing and takes this form when it loses focus.
 */
export const normalizeName = (input: string): string => input.trim().toUpperCase().replace(/[\s-]+/g, '_');

/** Mirrors the backend's rules for a name, which also checks it against the server's egg. */
export function validateName(name: string, existing: readonly CustomVariable[]): string | undefined {
    if (name === '') return 'Enter a name for the variable.';
    if (name.length > MAX_NAME_LENGTH) return `Use ${MAX_NAME_LENGTH} characters or fewer.`;
    if (!NAME_PATTERN.test(name)) return 'Use capital letters, digits and underscores, and do not start with a digit.';
    if (isBuiltInName(name)) return `The Panel sets ${name} itself, so it cannot be a custom variable.`;
    if (existing.some((variable) => variable.key === name)) {
        return `This server already has a custom variable named ${name}.`;
    }

    return undefined;
}

export function validateValue(value: string): string | undefined {
    if (value.length > MAX_VALUE_LENGTH) return `Use ${MAX_VALUE_LENGTH} characters or fewer.`;
    // An environment value is a single line of text.
    if (/[\u0000-\u001f\u007f]/.test(value)) return 'A value cannot contain line breaks or other control characters.';

    return undefined;
}

// A field is checked when it loses focus and on save. Once it shows an error, it is checked
// on every change, so the message goes away as soon as the value is fixed.
const recheckOnChange = {
    onChange: ({
        fieldApi,
    }: {
        fieldApi: { state: { meta: { errorMap: { onBlur?: unknown } } }; validate(cause: 'blur'): unknown };
    }) => {
        if (fieldApi.state.meta.errorMap.onBlur) void fieldApi.validate('blur');
    },
};

export default function NewVariableDialog({ open, onClose, serverUuid, existing }: Props) {
    const queryClient = useQueryClient();
    const formId = useId();
    const [formError, setFormError] = useState<string | null>(null);

    const form = useAppForm({
        defaultValues: { key: '', value: '' } satisfies FormValues as FormValues,
        onSubmit: async ({ value, formApi }) => {
            setFormError(null);

            let created: CustomVariable;
            try {
                created = await createVariable(serverUuid, { key: normalizeName(value.key), value: value.value });
            } catch (cause) {
                const errors = fieldErrors(cause);
                const fields = FIELDS.filter((field) => errors[field] !== undefined);
                if (fields.length === 0) {
                    setFormError(httpErrorToHuman(cause));
                }
                for (const field of fields) {
                    formApi.setFieldMeta(field, (meta) => ({
                        ...meta,
                        errorMap: { ...meta.errorMap, onSubmit: errors[field] },
                        errorSourceMap: { ...meta.errorSourceMap, onSubmit: 'field' },
                    }));
                }

                return;
            }

            const queryKey = variablesQueryKey(serverUuid);
            queryClient.setQueryData<CustomVariables>(
                queryKey,
                (data) =>
                    data && {
                        ...data,
                        variables: [...data.variables, created].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
                    }
            );
            toast.success(`Added ${created.key}. It is set the next time the server starts.`);
            onClose();
            await queryClient.invalidateQueries({ queryKey });
        },
    });

    // Every opening starts from an empty form.
    useEffect(() => {
        if (open) {
            form.reset();
            setFormError(null);
        }
    }, [open, form]);

    return (
        <form.Subscribe selector={(state) => state.isSubmitting}>
            {(isSubmitting) => (
                <Dialog
                    open={open}
                    onClose={onClose}
                    preventExternalClose={isSubmitting}
                    hideCloseIcon={isSubmitting}
                    title={'New variable'}
                    description={'An environment variable only this server has. It is set the next time the server starts.'}
                >
                    <Form form={form} id={formId} className={'penv:m-0 penv:grid penv:gap-5'}>
                        <form.AppField
                            name={'key'}
                            validators={{ onBlur: ({ value }) => validateName(normalizeName(value), existing) }}
                            listeners={{
                                ...recheckOnChange,
                                onBlur: ({ value, fieldApi }) => {
                                    if (normalizeName(value) !== value) fieldApi.setValue(normalizeName(value));
                                },
                            }}
                        >
                            {(field) => (
                                <field.TextField
                                    type={'text'}
                                    label={'Name'}
                                    description={'Capital letters, digits and underscores, such as API_TOKEN.'}
                                    placeholder={'MY_VARIABLE'}
                                    className={'penv:font-mono penv:uppercase penv:placeholder:normal-case'}
                                    maxLength={MAX_NAME_LENGTH}
                                    autoComplete={'off'}
                                    autoCapitalize={'characters'}
                                    spellCheck={false}
                                />
                            )}
                        </form.AppField>

                        <form.AppField
                            name={'value'}
                            validators={{ onBlur: ({ value }) => validateValue(value) }}
                            listeners={recheckOnChange}
                        >
                            {(field) => (
                                <field.TextField
                                    type={'text'}
                                    label={'Value'}
                                    description={'What the server reads from the variable. It can be left empty.'}
                                    maxLength={MAX_VALUE_LENGTH}
                                    autoComplete={'off'}
                                    spellCheck={false}
                                />
                            )}
                        </form.AppField>

                        {formError && <Alert type={'danger'}>{formError}</Alert>}
                    </Form>
                    <Dialog.Footer>
                        <Button.Text type={'button'} onClick={onClose} disabled={isSubmitting}>
                            Cancel
                        </Button.Text>
                        <form.AppForm>
                            <form.SubmitButton form={formId}>Add variable</form.SubmitButton>
                        </form.AppForm>
                    </Dialog.Footer>
                </Dialog>
            )}
        </form.Subscribe>
    );
}
