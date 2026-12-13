import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, Variable } from 'lucide-react';
import {
    Alert,
    Badge,
    Button,
    Dialog,
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
    Input,
    InputSpinner,
    NewButton,
    Spinner,
    TitledGreyBox,
    Tooltip,
    httpErrorToHuman,
    toast,
    useCurrentServerUuid,
    useDebouncedCallback,
    useServerPermission,
} from '@pterodactyl/sdk';
import {
    MAX_VALUE_LENGTH,
    READ_PERMISSION,
    UPDATE_PERMISSION,
    deleteVariable,
    fetchVariables,
    updateVariable,
    variablesQueryKey,
    type Conflict,
    type CustomVariable,
    type CustomVariables as CustomVariablesData,
} from './api';
import NewVariableDialog from './NewVariableDialog';

const CONFLICT_TEXT: Record<Conflict, string> = {
    built_in: 'Not set: the Panel sets a variable of this name itself.',
    defined: 'Not set: the egg of this server now defines a variable of this name, and that one is used.',
    blocked: 'Not set: an administrator does not allow this name.',
};

/** The value of one variable. It saves shortly after typing stops, as the egg's variables do. */
function VariableValue({
    serverUuid,
    variable,
    editable,
}: {
    serverUuid: string;
    variable: CustomVariable;
    editable: boolean;
}) {
    const queryClient = useQueryClient();
    const [draft, setDraft] = useState<string | null>(null);
    const [saving, setSaving] = useState(0);
    // Saves of one variable run one after another, so the last value typed is the one stored.
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const value = draft ?? variable.value;

    const save = useDebouncedCallback((next: string) => {
        setSaving((count) => count + 1);
        queue.current = queue.current
            .then(() => updateVariable(serverUuid, variable.id, next))
            .then((saved) => {
                queryClient.setQueryData<CustomVariablesData>(
                    variablesQueryKey(serverUuid),
                    (data) =>
                        data && { ...data, variables: data.variables.map((item) => (item.id === saved.id ? saved : item)) }
                );
                // A newer draft keeps showing until it has saved too.
                setDraft((current) => (current === next ? null : current));
            })
            .catch((cause: unknown) => {
                toast.error(httpErrorToHuman(cause));
            })
            .finally(() => setSaving((count) => count - 1));
    }, 500);

    const change = (next: string) => {
        setDraft(next);
        save(next);
    };

    return (
        <InputSpinner visible={saving > 0}>
            <Input
                name={variable.key}
                aria-label={`Value of ${variable.key}`}
                value={value}
                maxLength={MAX_VALUE_LENGTH}
                readOnly={!editable}
                autoComplete={'off'}
                spellCheck={false}
                onChange={(event) => editable && change(event.currentTarget.value)}
                onBlur={save.flush}
            />
        </InputSpinner>
    );
}

function VariableBox({
    serverUuid,
    variable,
    editable,
    onDelete,
}: {
    serverUuid: string;
    variable: CustomVariable;
    editable: boolean;
    onDelete: (variable: CustomVariable) => void;
}) {
    return (
        <TitledGreyBox
            title={
                <p className={'penv:min-w-0 penv:truncate penv:font-mono penv:text-sm'}>
                    {variable.conflict && (
                        <Badge tone={'warning'} className={'penv:mr-2 penv:mb-1 penv:rounded-full penv:font-sans'}>
                            Not set
                        </Badge>
                    )}
                    {variable.key}
                </p>
            }
            actions={
                editable && (
                    <Tooltip content={'Delete variable'}>
                        <Button.Text
                            type={'button'}
                            size={'xsmall'}
                            isSecondary
                            className={'penv:inline-flex penv:size-7 penv:items-center penv:justify-center penv:p-0'}
                            aria-label={`Delete ${variable.key}`}
                            onClick={() => onDelete(variable)}
                        >
                            <Trash2 aria-hidden={'true'} size={14} />
                        </Button.Text>
                    </Tooltip>
                )
            }
        >
            <VariableValue serverUuid={serverUuid} variable={variable} editable={editable} />
            {variable.conflict && (
                <p className={'penv:mt-1 penv:text-xs penv:text-muted-foreground'}>{CONFLICT_TEXT[variable.conflict]}</p>
            )}
        </TitledGreyBox>
    );
}

function Section({ serverUuid, editable }: { serverUuid: string; editable: boolean }) {
    const queryClient = useQueryClient();
    const queryKey = variablesQueryKey(serverUuid);
    const { data, error, isPending, refetch, isRefetching } = useQuery({
        queryKey,
        queryFn: () => fetchVariables(serverUuid),
    });
    const [adding, setAdding] = useState(false);
    const [deleting, setDeleting] = useState<CustomVariable | null>(null);
    // The name stays in the dialog while it closes.
    const deleted = useRef<CustomVariable | null>(null);
    if (deleting) deleted.current = deleting;

    const remove = useMutation({
        mutationFn: (variable: CustomVariable) => deleteVariable(serverUuid, variable.id),
        onSuccess: async (_result, variable) => {
            queryClient.setQueryData<CustomVariablesData>(
                queryKey,
                (current) =>
                    current && { ...current, variables: current.variables.filter((item) => item.id !== variable.id) }
            );
            toast.success(`Deleted ${variable.key}.`);
            setDeleting(null);
            await queryClient.invalidateQueries({ queryKey });
        },
        onError: (cause) => {
            toast.error(httpErrorToHuman(cause));
        },
    });

    const variables = data?.variables ?? [];
    const full = data !== undefined && variables.length >= data.limit;
    const newButton = editable && data !== undefined && (
        <Tooltip
            content={`This server has the ${data.limit} custom variables it can have. Delete one to add another.`}
            disabled={!full}
        >
            <span className={'penv:inline-flex'}>
                <NewButton type={'button'} disabled={full} onClick={() => setAdding(true)}>
                    New variable
                </NewButton>
            </span>
        </Tooltip>
    );

    return (
        <section aria-labelledby={'ptero-envs-heading'}>
            <div
                className={
                    'penv:mt-8 penv:mb-4 penv:flex penv:flex-wrap penv:items-end penv:justify-between penv:gap-x-6 penv:gap-y-3'
                }
            >
                <div className={'penv:min-w-0'}>
                    <h3 id={'ptero-envs-heading'} className={'penv:text-2xl'}>
                        Custom Variables
                    </h3>
                    <p className={'penv:mt-1 penv:text-sm penv:text-muted-foreground'}>
                        Environment variables that only this server has, set next to the ones from its egg. A change
                        applies the next time the server starts.
                    </p>
                </div>
                {variables.length > 0 && newButton}
            </div>

            {isPending && (
                <div className={'penv:flex penv:justify-center penv:py-8'}>
                    <Spinner size={'large'} />
                </div>
            )}

            {error && !data && (
                <Alert type={'danger'}>
                    <div className={'penv:flex penv:flex-wrap penv:items-center penv:justify-between penv:gap-3'}>
                        <span>The custom variables could not be loaded. {httpErrorToHuman(error)}</span>
                        <Button.Text type={'button'} size={'small'} disabled={isRefetching} onClick={() => void refetch()}>
                            Try again
                        </Button.Text>
                    </div>
                </Alert>
            )}

            {data !== undefined && variables.length === 0 && (
                <Empty size={'compact'} className={'penv:border'}>
                    <EmptyHeader>
                        <EmptyMedia variant={'icon'}>
                            <Variable />
                        </EmptyMedia>
                        <EmptyTitle>No custom variables</EmptyTitle>
                        <EmptyDescription>
                            {editable
                                ? 'Add a variable to pass a setting to this server without changing its egg.'
                                : 'This server has no custom variables.'}
                        </EmptyDescription>
                    </EmptyHeader>
                    {newButton && <EmptyContent>{newButton}</EmptyContent>}
                </Empty>
            )}

            {variables.length > 0 && (
                <div className={'penv:grid penv:gap-8 penv:md:grid-cols-2'}>
                    {variables.map((variable) => (
                        <VariableBox
                            key={variable.id}
                            serverUuid={serverUuid}
                            variable={variable}
                            editable={editable}
                            onDelete={setDeleting}
                        />
                    ))}
                </div>
            )}

            {editable && (
                <>
                    <NewVariableDialog
                        open={adding}
                        onClose={() => setAdding(false)}
                        serverUuid={serverUuid}
                        existing={variables}
                    />
                    <Dialog.Confirm
                        open={deleting !== null}
                        onClose={() => setDeleting(null)}
                        title={'Delete variable'}
                        confirm={'Delete variable'}
                        onConfirmed={() => deleting && !remove.isPending && remove.mutate(deleting)}
                    >
                        <p className={'penv:m-0 penv:text-sm penv:leading-relaxed penv:text-muted-foreground'}>
                            <strong className={'penv:font-mono penv:text-foreground'}>{deleted.current?.key}</strong> will
                            no longer be set the next time the server starts.
                        </p>
                    </Dialog.Confirm>
                </>
            )}
        </section>
    );
}

/** The custom variables of the current server, for people who may see them. */
export default function CustomVariables() {
    const serverUuid = useCurrentServerUuid();
    const readable = useServerPermission(READ_PERMISSION);
    const editable = useServerPermission(UPDATE_PERMISSION);

    if (!serverUuid || !readable) {
        return null;
    }

    return <Section serverUuid={serverUuid} editable={editable} />;
}
