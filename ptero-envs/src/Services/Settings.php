<?php

namespace PteroEnvs\Services;

use Pterodactyl\Services\Extensions\ExtensionSettingsRegistry;

/**
 * The extension's admin settings, with their defaults while the Panel has none registered.
 */
final class Settings
{
    public const string EXTENSION = 'ptero-envs';

    public const int DEFAULT_MAX_VARIABLES = 50;

    public function __construct(private readonly ExtensionSettingsRegistry $registry) {}

    /** How many custom variables one server may have. */
    public function maxVariables(): int
    {
        $value = $this->registry->get(self::EXTENSION)?->get('max_variables');

        return is_numeric($value) ? max(0, (int) $value) : self::DEFAULT_MAX_VARIABLES;
    }

    /**
     * Names an administrator does not allow as custom variables, in upper case.
     *
     * @return array<string, true>
     */
    public function blockedNames(): array
    {
        $value = $this->registry->get(self::EXTENSION)?->get('blocked_names');

        $names = [];
        foreach (is_array($value) ? $value : [] as $name) {
            if (is_string($name) && trim($name) !== '') {
                $names[mb_strtoupper(trim($name))] = true;
            }
        }

        return $names;
    }
}
