<?php

namespace PteroEnvs;

use Illuminate\Contracts\Foundation\Application;
use Pterodactyl\Extensions\ExtensionProvider;
use Pterodactyl\Services\Extensions\ExtensionSettingDefinition;
use Pterodactyl\Services\Extensions\ExtensionSettingsDefinition;
use Pterodactyl\Services\Servers\EnvironmentService;
use PteroEnvs\Services\CustomEnvironmentService;
use PteroEnvs\Services\ServerVariables;
use PteroEnvs\Services\Settings;

class PteroEnvsProvider extends ExtensionProvider
{
    public function register(): void
    {
        // One instance, so reading the environment without custom variables holds for the
        // environment service below too.
        $this->app->singleton(ServerVariables::class);

        // The Panel builds the environment it sends to Wings from this service.
        $this->app->extend(
            EnvironmentService::class,
            fn (EnvironmentService $service, Application $app): EnvironmentService => $service instanceof CustomEnvironmentService
                ? $service
                : new CustomEnvironmentService($service, $app->make(ServerVariables::class)),
        );
    }

    public function boot(): void
    {
        $this->loadExtensionMigrations();

        // routes/server.php -> /api/client/servers/{server}/extensions/ptero-envs
        $this->registerApiRoutes();

        $this->registerPermissions('Custom environment variables of the server.', [
            'read' => 'See the custom environment variables and their values.',
            'update' => 'Add, change and delete custom environment variables.',
        ]);

        $this->registerSettings(new ExtensionSettingsDefinition($this->settings(), [
            ExtensionSettingDefinition::make('max_variables', 'max_variables', Settings::DEFAULT_MAX_VARIABLES, ['required', 'integer', 'min:1', 'max:500'])
                ->label('Custom variables per server')
                ->help('The most custom environment variables one server can have.')
                ->field('number'),
            ExtensionSettingDefinition::make('blocked_names', 'blocked_names', [], ['array'])
                ->label('Blocked names')
                ->help('Names nobody can use for a custom variable, such as LD_PRELOAD. A variable that already has one of these names stops being set.')
                ->list(['max:'.ServerVariables::MAX_NAME_LENGTH, 'regex:/^[A-Za-z_][A-Za-z0-9_]*$/'], 200),
        ]));
    }
}
