<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Weather\OpenWeather;

/** The weather for the page /weather/ (src/weather): for where the visitor is, or for a place they name; and its map. */
final readonly class WeatherController
{
    private const int MAX_CITY_LENGTH = 80;

    public function __construct(private OpenWeather $weather)
    {
    }

    /** GET /api/weather?lat=…&lon=… or ?city=…, with &lang=en|sr — the forecast, the weather now and the air (OpenWeather). */
    public function show(Request $request): JsonResponse
    {
        if (!$this->weather->isConfigured()) {
            return JsonResponse::error(503, 'Weather is not set up on this server');
        }
        $language = $request->query('lang');
        $city = trim($request->query('city'));
        // Letters, digits and the punctuation of place names only: nothing that could add a parameter of its own.
        if ($city !== '' && mb_strlen($city) <= self::MAX_CITY_LENGTH && preg_match('/^[\p{L}\p{M}\p{N} .,\'-]+$/u', $city) === 1) {
            return new JsonResponse(200, $this->weather->byCity($city, $language));
        }
        $latitude = self::coordinate($request->query('lat'), 90);
        $longitude = self::coordinate($request->query('lon'), 180);
        if ($request->query('city') !== '' || $latitude === null || $longitude === null) {
            return JsonResponse::error(422, 'Give a place: lat and lon, or city');
        }

        return new JsonResponse(200, $this->weather->byCoordinates($latitude, $longitude, $language));
    }

    /** GET /api/weather/map?layer=…&x=…&y=…[&z=…] — one tile of a weather map (PNG), at a zoom the page draws it at (the nearest without z). */
    public function map(Request $request): JsonResponse
    {
        if (!$this->weather->isConfigured()) {
            return JsonResponse::error(503, 'Weather is not set up on this server');
        }
        $layer = $request->query('layer');
        [$x, $y] = [$request->query('x'), $request->query('y')];
        $z = $request->query('z') === '' ? (string) OpenWeather::MAP_ZOOM : $request->query('z');
        if (preg_match('/^\d$/', $z) !== 1 || (int) $z < OpenWeather::MIN_ZOOM || (int) $z > OpenWeather::MAP_ZOOM) {
            return JsonResponse::error(422, 'Give a zoom the map has');
        }
        $inZoom = static fn (string $value): bool => preg_match('/^\d{1,3}$/', $value) === 1 && (int) $value < 2 ** (int) $z;
        if (!in_array($layer, OpenWeather::LAYERS, true) || !$inZoom($x) || !$inZoom($y)) {
            return JsonResponse::error(422, 'Give a tile: layer, x and y');
        }

        return JsonResponse::file($this->weather->tile($layer, (int) $x, (int) $y, (int) $z), 'image/png', 'tile.png')
            ->withHeader('Cache-Control', 'public, max-age=600');
    }

    /** A decimal number within ±$limit, or null. */
    private static function coordinate(string $value, int $limit): ?float
    {
        if (preg_match('/^-?\d{1,3}(\.\d{1,10})?$/', $value) !== 1) {
            return null;
        }
        $number = (float) $value;

        return abs($number) <= $limit ? $number : null;
    }
}
