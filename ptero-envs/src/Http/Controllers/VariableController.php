<?php

namespace PteroEnvs\Http\Controllers;

use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Enum\Permissions;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\Server;
use PteroEnvs\Models\CustomVariable;
use PteroEnvs\Services\ServerVariables;
use PteroEnvs\Services\Settings;

/**
 * A server's custom environment variables. Changes reach the server the next time it starts,
 * which is when Wings reads its configuration from the Panel.
 *
 * Access follows the Panel's own startup permissions, the ones that cover the egg's variables.
 */
class VariableController
{
    public function __construct(
        private readonly ServerVariables $variables,
        private readonly Settings $settings,
    ) {}

    public function index(Request $request, Server $server): JsonResponse
    {
        abort_unless($request->user()->can(Permissions::StartupRead->value, $server), 403, 'You do not have permission to see the startup variables of this server.');

        $variables = CustomVariable::query()->where('server_id', $server->id)->orderBy('key')->get();
        $conflicts = $this->variables->conflicts($server, $variables->pluck('key')->all());

        return new JsonResponse([
            'data' => $variables->map(fn (CustomVariable $variable): array => $this->present($variable, $conflicts[$variable->key] ?? null))->all(),
            'meta' => ['limit' => $this->settings->maxVariables()],
        ]);
    }

    public function store(Request $request, Server $server): JsonResponse
    {
        $this->authorizeUpdate($request, $server);

        $data = $request->validate([
            'key' => ['required', 'string', 'max:'.ServerVariables::MAX_NAME_LENGTH, 'regex:'.ServerVariables::NAME_PATTERN],
            'value' => $this->valueRules(),
        ], $this->messages());

        $name = $data['key'];
        $conflict = $this->variables->conflict($server, $name);
        if ($conflict !== null) {
            throw ValidationException::withMessages(['key' => $this->conflictMessage($conflict, $name)]);
        }

        $existing = CustomVariable::query()->where('server_id', $server->id);
        if ((clone $existing)->where('key', $name)->exists()) {
            throw $this->duplicate($name);
        }

        $limit = $this->settings->maxVariables();
        if ($existing->count() >= $limit) {
            throw ValidationException::withMessages(['key' => "A server can have at most {$limit} custom variables. Delete one to add another."]);
        }

        try {
            $variable = CustomVariable::query()->create([
                'server_id' => $server->id,
                'key' => $name,
                'value' => (string) ($data['value'] ?? ''),
            ]);
        } catch (UniqueConstraintViolationException) {
            // Another request created the same name first.
            throw $this->duplicate($name);
        }

        $this->log($server, $name, null, $variable->value, 'create');

        return new JsonResponse(['data' => $this->present($variable, null)], 201);
    }

    public function update(Request $request, Server $server, int $variable): JsonResponse
    {
        $this->authorizeUpdate($request, $server);

        $model = $this->find($server, $variable);
        $data = $request->validate(['value' => $this->valueRules()], $this->messages());

        $old = $model->value;
        $new = (string) ($data['value'] ?? '');
        if ($old !== $new) {
            $model->update(['value' => $new]);
            $this->log($server, $model->key, $old, $new, 'update');
        }

        return new JsonResponse(['data' => $this->present($model, $this->variables->conflict($server, $model->key))]);
    }

    public function destroy(Request $request, Server $server, int $variable): Response
    {
        $this->authorizeUpdate($request, $server);

        $model = $this->find($server, $variable);
        $model->delete();
        $this->log($server, $model->key, $model->value, null, 'delete');

        return new Response('', 204);
    }

    private function authorizeUpdate(Request $request, Server $server): void
    {
        abort_unless($request->user()->can(Permissions::StartupUpdate->value, $server), 403, 'You do not have permission to change the startup variables of this server.');
    }

    /** The variable when it belongs to this server; a 404 otherwise. */
    private function find(Server $server, int $id): CustomVariable
    {
        return CustomVariable::query()->where('server_id', $server->id)->findOrFail($id);
    }

    /** @return list<string> */
    private function valueRules(): array
    {
        // An environment value is a single line of text; an empty one is allowed.
        return ['present', 'nullable', 'string', 'max:'.ServerVariables::MAX_VALUE_LENGTH, 'not_regex:/[\x00-\x1F\x7F]/'];
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        return [
            'key.regex' => 'Use capital letters, digits and underscores, and do not start with a digit.',
            'value.not_regex' => 'A value cannot contain line breaks or other control characters.',
        ];
    }

    private function duplicate(string $name): ValidationException
    {
        return ValidationException::withMessages(['key' => "This server already has a custom variable named {$name}."]);
    }

    private function conflictMessage(string $conflict, string $name): string
    {
        return match ($conflict) {
            ServerVariables::CONFLICT_BUILT_IN => "The Panel sets {$name} itself, so it cannot be a custom variable.",
            ServerVariables::CONFLICT_BLOCKED => "An administrator does not allow custom variables named {$name}.",
            default => "This server already has a variable named {$name}, from its egg or from the Panel.",
        };
    }

    /**
     * The same activity entry the Panel writes for an egg variable, so the server's activity
     * feed describes the change.
     */
    private function log(Server $server, string $name, ?string $old, ?string $new, string $action): void
    {
        Activity::event('server:startup.edit')
            ->subject($server)
            ->property(['variable' => $name, 'old' => $old, 'new' => $new, 'custom' => true, 'action' => $action])
            ->log();
    }

    /** @return array<string, mixed> */
    private function present(CustomVariable $variable, ?string $conflict): array
    {
        return [
            'id' => $variable->id,
            'key' => $variable->key,
            'value' => $variable->value,
            // Why the server does not get this variable, or null when it does.
            'conflict' => $conflict,
            'updated_at' => $variable->updated_at->toAtomString(),
        ];
    }
}
