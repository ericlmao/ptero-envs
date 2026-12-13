<?php

namespace PteroEnvs\Services;

use Pterodactyl\Models\Server;
use Pterodactyl\Services\Servers\EnvironmentService;
use Throwable;

/**
 * The Panel's environment service with a server's custom variables added. The Panel builds
 * the environment it sends to Wings, and the one it reports through its APIs, from this
 * service, so adding the variables here puts them in the server's container.
 */
final class CustomEnvironmentService extends EnvironmentService
{
    public function __construct(
        private readonly EnvironmentService $inner,
        private readonly ServerVariables $variables,
    ) {}

    public function setEnvironmentKey(string $key, callable $closure): void
    {
        $this->inner->setEnvironmentKey($key, $closure);
    }

    public function forServer(Server $server): array
    {
        $environment = $this->inner->forServer($server);

        try {
            return $this->variables->addTo($server, $environment);
        } catch (Throwable $throwable) {
            // A server must still start when this extension's data cannot be read.
            report($throwable);

            return $environment;
        }
    }
}
