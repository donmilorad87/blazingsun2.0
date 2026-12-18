<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Live\Hub;
use BlazingSun\Api\Models\PageVisit;

final readonly class HealthController
{
    public function __construct(private PageVisit $visits, private Hub $hub)
    {
    }

    /**
     * GET /api/health — used by the deploy smoke test; reads (never increments) the counter.
     * hub: "ok" when the live hub answers, else "down" (the API still answers 200: the deploy checks it before the hub
     * starts, and checks "hub" after it; check-live.sh reads it too).
     * webp: whether this host's GD can write WebP (admin uploads fall back to PNG only when it can't).
     */
    public function show(Request $request): JsonResponse
    {
        return new JsonResponse(200, [
            'status' => 'ok',
            'database' => 'ok',
            'visits' => $this->visits->total(),
            'webp' => function_exists('imagewebp') && (imagetypes() & IMG_WEBP) !== 0,
            'hub' => $this->hub->healthy() ? 'ok' : 'down',
        ]);
    }
}
