<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Space\RoulettePhysics;
use InvalidArgumentException;

/** The roulette's physics settings: read by every game, saved by the roulette's admin (/games/roulette/admin). */
final readonly class RoulettePhysicsController
{
    public function __construct(private RoulettePhysics $physics)
    {
    }

    /** GET /api/roulette/physics → {settings: {name: number}|null} */
    public function show(Request $request): JsonResponse
    {
        return (new JsonResponse(200, ['settings' => $this->physics->load()]))->withHeader('Cache-Control', 'no-cache');
    }

    /** POST /api/roulette-admin/physics {settings: {name: number}} (the admin, with the CSRF token) → {settings} */
    public function save(Request $request): JsonResponse
    {
        try {
            return new JsonResponse(200, ['settings' => $this->physics->save($request->json()['settings'] ?? null)]);
        } catch (InvalidArgumentException $error) {
            return JsonResponse::error(400, $error->getMessage());
        }
    }
}
