<?php

namespace PteroEnvs\Services;

use Illuminate\Contracts\Container\Container;
use Pterodactyl\Models\Server;
use Pterodactyl\Services\Extensions\ExtensionRepository;
use Pterodactyl\Services\Servers\EnvironmentService;
use PteroEnvs\Models\CustomVariable;

/**
 * Which custom variables a server gets, and which names a custom variable may not use.
 *
 * A custom variable only fills a name nothing else defines. The egg's variables, the Panel's
 * own and the ones Wings sets always keep their values, also when one of them appears after
 * the custom variable was created.
 */
final class ServerVariables
{
    public const int MAX_NAME_LENGTH = 128;

    public const int MAX_VALUE_LENGTH = 4096;

    /**
     * Capital letters, digits and underscores, not starting with a digit. Wings upper-cases
     * every name it receives, so a lower-case name would not be the one the server sees.
     */
    public const string NAME_PATTERN = '/^[A-Z_][A-Z0-9_]*$/';

    /** Wings sets these on every container itself and ignores a value sent for them. */
    public const array DAEMON_NAMES = ['TZ', 'STARTUP', 'SERVER_MEMORY', 'SERVER_IP', 'SERVER_PORT'];

    /** The Panel's own variables, such as P_SERVER_UUID, start with this. */
    public const string PANEL_PREFIX = 'P_';

    /** The Panel or Wings keeps the name for itself on every server. */
    public const string CONFLICT_BUILT_IN = 'built_in';

    /** The server's egg, or the Panel's configuration, already defines the name. */
    public const string CONFLICT_DEFINED = 'defined';

    /** An administrator does not allow the name. */
    public const string CONFLICT_BLOCKED = 'blocked';

    /** Set while the environment is read without custom variables. */
    private bool $suspended = false;

    public function __construct(
        private readonly Container $container,
        private readonly ExtensionRepository $extensions,
        private readonly Settings $settings,
    ) {}

    /**
     * The server's environment with its custom variables added.
     *
     * @param  array<string, mixed>  $environment  what the Panel resolved without this extension
     * @return array<string, mixed>
     */
    public function addTo(Server $server, array $environment): array
    {
        if ($this->suspended || ! $this->extensions->isAvailable(Settings::EXTENSION)) {
            return $environment;
        }

        $custom = CustomVariable::query()
            ->where('server_id', $server->id)
            ->orderBy('key')
            ->pluck('value', 'key')
            ->all();
        if ($custom === []) {
            return $environment;
        }

        $defined = $this->upperNames($environment);
        $blocked = $this->settings->blockedNames();
        foreach ($custom as $name => $value) {
            if ($this->conflictOf((string) $name, $defined, $blocked) === null) {
                $environment[(string) $name] = (string) $value;
            }
        }

        return $environment;
    }

    /**
     * Why the server cannot use each of these names for a custom variable: one of the
     * CONFLICT constants, or null for a name that is free.
     *
     * @param  list<string>  $names
     * @return array<string, string|null>
     */
    public function conflicts(Server $server, array $names): array
    {
        if ($names === []) {
            return [];
        }

        $defined = $this->upperNames($this->environmentWithoutCustom($server));
        $blocked = $this->settings->blockedNames();

        $conflicts = [];
        foreach ($names as $name) {
            $conflicts[$name] = $this->conflictOf($name, $defined, $blocked);
        }

        return $conflicts;
    }

    public function conflict(Server $server, string $name): ?string
    {
        return $this->conflicts($server, [$name])[$name];
    }

    /**
     * The environment as the Panel resolves it when this extension adds nothing. It is read
     * through the container, so variables other extensions add count as defined too.
     *
     * @return array<string, mixed>
     */
    private function environmentWithoutCustom(Server $server): array
    {
        $suspended = $this->suspended;
        $this->suspended = true;
        try {
            return $this->container->make(EnvironmentService::class)->forServer($server);
        } finally {
            $this->suspended = $suspended;
        }
    }

    /**
     * @param  array<string, true>  $defined
     * @param  array<string, true>  $blocked
     */
    private function conflictOf(string $name, array $defined, array $blocked): ?string
    {
        $name = mb_strtoupper($name);

        return match (true) {
            in_array($name, self::DAEMON_NAMES, true), str_starts_with($name, self::PANEL_PREFIX) => self::CONFLICT_BUILT_IN,
            isset($defined[$name]) => self::CONFLICT_DEFINED,
            isset($blocked[$name]) => self::CONFLICT_BLOCKED,
            default => null,
        };
    }

    /**
     * @param  array<string, mixed>  $environment
     * @return array<string, true>
     */
    private function upperNames(array $environment): array
    {
        $names = [];
        foreach (array_keys($environment) as $name) {
            $names[mb_strtoupper((string) $name)] = true;
        }

        return $names;
    }
}
