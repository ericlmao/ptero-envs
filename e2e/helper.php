<?php
// Things the end-to-end checks do to the panel that have no API a token can call.
require '/app/vendor/autoload.php';
$app = require '/app/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use Illuminate\Support\Facades\DB;
use Pterodactyl\Models\EggVariable;
use Pterodactyl\Models\Server;
use Pterodactyl\Services\Extensions\ExtensionSettingsRegistry;
use Pterodactyl\Services\Servers\ServerConfigurationStructureService;

[$action, $a, $b, $c] = array_pad(array_slice($argv, 1), 4, null);

$result = match ($action) {
    // What the admin settings form saves.
    'settings' => (function () use ($app, $a) {
        $app->make(ExtensionSettingsRegistry::class)->get('ptero-envs')->update(json_decode($a, true, flags: JSON_THROW_ON_ERROR));

        return ['saved' => true];
    })(),
    'egg-var-add' => (function () use ($a, $b, $c) {
        $server = Server::query()->findOrFail((int) $a);

        return ['id' => EggVariable::query()->forceCreate([
            'egg_id' => $server->egg_id, 'name' => $b, 'description' => 'Added by the end-to-end checks.',
            'env_variable' => $b, 'default_value' => $c, 'user_viewable' => true, 'user_editable' => true, 'rules' => 'nullable|string',
        ])->id];
    })(),
    'egg-var-del' => ['deleted' => EggVariable::query()->where('env_variable', $a)->delete()],
    'environment' => $app->make(ServerConfigurationStructureService::class)->forServer(Server::query()->findOrFail((int) $a))['environment'],
    'legacy-environment' => $app->make(ServerConfigurationStructureService::class)->legacyForServer(Server::query()->findOrFail((int) $a))['build']['env'],
    'count' => ['rows' => DB::table('ext_ptero_envs_variables')->where('server_id', (int) $a)->count()],
    'delete-server' => (function () use ($a) {
        Server::query()->findOrFail((int) $a)->delete();

        return ['rows' => DB::table('ext_ptero_envs_variables')->where('server_id', (int) $a)->count()];
    })(),
    default => throw new InvalidArgumentException("Unknown action {$action}"),
};

echo json_encode($result)."\n";
