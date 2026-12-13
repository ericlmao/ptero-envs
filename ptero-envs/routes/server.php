<?php

use Illuminate\Support\Facades\Route;
use PteroEnvs\Http\Controllers\VariableController;

// Base: /api/client/servers/{server}/extensions/ptero-envs
Route::get('/variables', [VariableController::class, 'index'])->name('variables.index');
Route::post('/variables', [VariableController::class, 'store'])->name('variables.store');
Route::patch('/variables/{variable}', [VariableController::class, 'update'])->whereNumber('variable')->name('variables.update');
Route::delete('/variables/{variable}', [VariableController::class, 'destroy'])->whereNumber('variable')->name('variables.destroy');
