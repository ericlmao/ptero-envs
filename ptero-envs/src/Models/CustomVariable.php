<?php

namespace PteroEnvs\Models;

use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Model;

/**
 * An environment variable a server has in addition to the ones its egg defines.
 *
 * @property int $id
 * @property int $server_id
 * @property string $key
 * @property string $value
 * @property CarbonInterface $created_at
 * @property CarbonInterface $updated_at
 */
class CustomVariable extends Model
{
    protected $table = 'ext_ptero_envs_variables';

    protected $fillable = ['server_id', 'key', 'value'];

    protected function casts(): array
    {
        return ['server_id' => 'integer'];
    }
}
