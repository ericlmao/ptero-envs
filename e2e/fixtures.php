<?php
// Creates the accounts and the servers the end-to-end checks use, and prints what they need:
// the server, an API token for each kind of account, and the token Wings would use.
require '/app/vendor/autoload.php';
$app = require '/app/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use Pterodactyl\Models\Allocation;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\Location;
use Pterodactyl\Models\Node;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\Subuser;
use Pterodactyl\Models\User;

$token = function (User $user): string { $new = $user->createToken('e2e', []); return $new->accessToken->identifier.$new->plainTextToken; };

$egg = Egg::query()->where('name', 'Paper')->firstOrFail();
$location = Location::factory()->create();
// No Wings runs here: a closed local port refuses at once instead of holding a worker.
$node = Node::factory()->create(['location_id' => $location->id, 'fqdn' => '127.0.0.1', 'daemonListen' => 9]);
$allocation = Allocation::factory()->create(['node_id' => $node->id]);

$owner = User::factory()->create(['root_admin' => false, 'password' => Illuminate\Support\Facades\Hash::make('e2e-password')]);
$server = Server::factory()->create([
    'owner_id' => $owner->id,
    'node_id' => $node->id,
    'allocation_id' => $allocation->id,
    'egg_id' => $egg->id,
    'startup' => $egg->startup,
    'image' => array_values($egg->docker_images)[0],
]);
Allocation::query()->where('id', $allocation->id)->update(['server_id' => $server->id]);

$subuser = function (array $permissions) use ($server, $token): string {
    $user = User::factory()->create(['root_admin' => false]);
    Subuser::query()->create(['user_id' => $user->id, 'server_id' => $server->id, 'permissions' => $permissions]);

    return $token($user);
};

$other = Server::factory()->create([
    'owner_id' => User::factory()->create()->id,
    'node_id' => $node->id,
    'allocation_id' => ($second = Allocation::factory()->create(['node_id' => $node->id]))->id,
    'egg_id' => $egg->id,
]);
Allocation::query()->where('id', $second->id)->update(['server_id' => $other->id]);

echo json_encode([
    'server' => $server->uuid,
    'server_id' => $server->id,
    'server_identifier' => $server->uuidShort ?? substr($server->uuid, 0, 8),
    'owner_email' => $owner->email,
    'owner_password' => 'e2e-password',
    'other_server' => $other->uuid,
    'egg_variables' => $egg->variables()->pluck('env_variable')->all(),
    'owner' => $token($owner),
    'admin' => $token(User::factory()->create(['root_admin' => true])),
    'reader' => $subuser(['ext.ptero-envs.read']),
    'editor' => $subuser(['ext.ptero-envs.read', 'ext.ptero-envs.update']),
    'startup_only' => $subuser(['startup.read', 'startup.update']),
    'stranger' => $token(User::factory()->create(['root_admin' => false])),
    'node_token' => $node->daemon_token_id.'.'.$node->getDecryptedKey(),
], JSON_PRETTY_PRINT)."\n";
