<?php

declare(strict_types=1);

namespace BlazingSun\Api\Weather;

use BlazingSun\Api\Http\HttpException;
use Closure;
use JsonException;

/**
 * What OpenWeatherMap's free plan gives for a place, asked by the server so that the API key never reaches a
 * browser: the five-day forecast (a point every three hours), the weather right now, the air quality (now and
 * hour by hour for four days) and the tiles of its weather maps. A place's weather is trimmed to what the page
 * shows and kept in a file for ten minutes per place and language, a tile for as long: the key's quota is not
 * spent by reloads, or by anyone calling the endpoints in a loop.
 *
 * @phpstan-type Reply array{status: int, body: string}
 * @phpstan-type Point array{time: int, temp: float, feels: float, description: string, icon: string, pressure: int, humidity: int, wind: float, gust: float, direction: int, clouds: int, visibility: int, rain: int}
 * @phpstan-type Air array{aqi: int, components: array<string, float>, hours: list<array{time: int, aqi: int}>}
 * @phpstan-type Forecast array{city: string, country: string, timezone: int, lat: float|null, lon: float|null, sunrise: int, sunset: int, points: list<Point>, now: Point|null, air: Air|null}
 */
final readonly class OpenWeather
{
    /** The layers of the weather maps (Weather Maps 1.0). */
    public const array LAYERS = ['clouds_new', 'precipitation_new', 'pressure_new', 'wind_new', 'temp_new'];

    /** The nearest zoom of the page's map, and the furthest: some 5400 tiles a layer in all, which bounds what can be asked through us. */
    public const int MAP_ZOOM = 6;

    public const int MIN_ZOOM = 3;

    private const string API = 'https://api.openweathermap.org/data/2.5/';

    private const string TILES = 'https://tile.openweathermap.org/map/';

    private const string PNG_START = "\x89PNG";

    private const array AIR_COMPONENTS = ['pm2_5', 'pm10', 'no2', 'o3', 'so2', 'co', 'no', 'nh3'];

    /**
     * The languages the page has texts in => the language its descriptions ("light rain") are asked in.
     * OpenWeatherMap's Serbian is Cyrillic and the page is in Latin script: Croatian reads the same there.
     */
    private const array LANGUAGES = ['en' => 'en', 'sr' => 'hr'];

    private const int KEEP_SECONDS = 600;

    private const string UNAVAILABLE = 'The weather service is not available';

    /**
     * @param Closure(string, string, list<string>, string|null): Reply $http method, URL, header lines, body
     * @param Closure(): int $now the time, in seconds
     */
    public function __construct(private string $key, private Closure $http, private string $directory, private Closure $now)
    {
    }

    public function isConfigured(): bool
    {
        return $this->key !== '';
    }

    /**
     * Places are asked to two decimals (about a kilometre): near visitors share one forecast.
     *
     * @return Forecast
     */
    public function byCoordinates(float $latitude, float $longitude, string $language): array
    {
        assert($latitude >= -90 && $latitude <= 90, 'a latitude');
        assert($longitude >= -180 && $longitude <= 180, 'a longitude');

        return $this->forecast(['lat' => number_format($latitude, 2, '.', ''), 'lon' => number_format($longitude, 2, '.', '')], $language);
    }

    /** @return Forecast */
    public function byCity(string $city, string $language): array
    {
        assert(trim($city) !== '', 'a name');

        return $this->forecast(['q' => mb_strtolower(trim($city))], $language);
    }

    /** One 256 px tile of a weather map, as PNG bytes. */
    public function tile(string $layer, int $x, int $y, int $zoom = self::MAP_ZOOM): string
    {
        assert(in_array($layer, self::LAYERS, true), 'a layer of the maps');
        assert($zoom >= self::MIN_ZOOM && $zoom <= self::MAP_ZOOM, 'a zoom of the map');
        assert(min($x, $y) >= 0 && max($x, $y) < 2 ** $zoom, 'a tile of the zoom');

        $name = $layer . '/' . $zoom . "/$x/$y.png";
        $file = $this->directory . '/' . strtr($name, '/', '-');
        $now = ($this->now)();
        $kept = $this->kept($file, $now);
        if ($kept !== null) {
            return $kept;
        }
        try {
            $reply = ($this->http)('GET', self::TILES . $name . '?' . http_build_query(['appid' => $this->key]), [], null);
        } catch (HttpException $error) {
            error_log('[weather] map not reached: ' . $error->getMessage());
            throw new HttpException(502, self::UNAVAILABLE);
        }
        if ($reply['status'] !== 200 || !str_starts_with($reply['body'], self::PNG_START)) {
            error_log('[weather] map tile refused with status ' . $reply['status']);
            throw new HttpException(502, self::UNAVAILABLE);
        }
        $this->keep($file, $reply['body'], $now);

        return $reply['body'];
    }

    /**
     * @param array<string, string> $place
     * @return Forecast
     */
    private function forecast(array $place, string $language): array
    {
        $query = ['units' => 'metric', 'lang' => self::LANGUAGES[$language] ?? 'en', ...$place];
        $file = $this->directory . '/' . hash('sha256', http_build_query($query)) . '.json';
        $now = ($this->now)();
        $kept = json_decode($this->kept($file, $now) ?? '', true);
        if (is_array($kept)) {
            /** @var Forecast $kept */
            return $kept;
        }

        $forecast = self::trim($this->ask('forecast', $query, 'list'));
        // The rest is asked by where the forecast says the place is; without it the forecast is still shown.
        if ($forecast['lat'] !== null && $forecast['lon'] !== null) {
            $where = ['lat' => (string) $forecast['lat'], 'lon' => (string) $forecast['lon']];
            try {
                $forecast['now'] = self::point($this->ask('weather', [...$query, ...$where, 'q' => null], 'main'));
                $forecast['air'] = self::air($this->ask('air_pollution/forecast', $where, 'list'));
            } catch (HttpException $error) {
                error_log('[weather] only the forecast: ' . $error->getMessage());
            }
        }
        $this->keep($file, json_encode($forecast, JSON_THROW_ON_ERROR), $now);

        return $forecast;
    }

    /**
     * @param array<string, string|null> $query
     * @param string $must the key of the reply that holds its data
     * @return array<string, mixed>
     */
    private function ask(string $path, array $query, string $must): array
    {
        try {
            $reply = ($this->http)('GET', self::API . $path . '?' . http_build_query([...$query, 'appid' => $this->key]), [], null);
        } catch (HttpException $error) {
            error_log('[weather] not reached: ' . $error->getMessage());
            throw new HttpException(502, self::UNAVAILABLE);
        }
        if ($reply['status'] === 404) {
            throw new HttpException(404, 'Place not found');
        }
        try {
            $data = json_decode($reply['body'], true, 16, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            $data = null;
        }
        if ($reply['status'] !== 200 || !is_array($data) || !is_array($data[$must] ?? null)) {
            // The reply may quote the key: only its status is logged.
            error_log("[weather] $path refused with status " . $reply['status']);
            throw new HttpException(502, self::UNAVAILABLE);
        }

        return $data;
    }

    private static function number(mixed $value): float
    {
        return is_numeric($value) ? (float) $value : 0.0;
    }

    private static function text(mixed $value): string
    {
        return is_string($value) ? $value : '';
    }

    /**
     * The weather of one moment: an entry of the forecast, or the reply about right now (the same shape).
     *
     * @param mixed $entry
     * @return Point|null
     */
    private static function point(mixed $entry): ?array
    {
        if (!is_array($entry) || !is_array($entry['main'] ?? null) || !is_numeric($entry['dt'] ?? null)) {
            return null;
        }
        $sky = is_array($entry['weather'][0] ?? null) ? $entry['weather'][0] : [];

        return [
            'time' => (int) $entry['dt'],
            'temp' => round(self::number($entry['main']['temp'] ?? null), 1),
            'feels' => round(self::number($entry['main']['feels_like'] ?? null), 1),
            'description' => self::text($sky['description'] ?? null),
            'icon' => self::text($sky['icon'] ?? null),
            'pressure' => (int) self::number($entry['main']['pressure'] ?? null),
            'humidity' => (int) self::number($entry['main']['humidity'] ?? null),
            'wind' => round(self::number($entry['wind']['speed'] ?? null), 1),
            'gust' => round(self::number($entry['wind']['gust'] ?? null), 1),
            'direction' => (int) self::number($entry['wind']['deg'] ?? null),
            'clouds' => (int) self::number($entry['clouds']['all'] ?? null),
            'visibility' => (int) self::number($entry['visibility'] ?? null),
            'rain' => (int) round(self::number($entry['pop'] ?? null) * 100),
        ];
    }

    /**
     * The air: its index (1 good … 5 very poor) and what is in it (μg/m³) now, and the index of the hours to come.
     *
     * @param array<string, mixed> $data
     * @return Air|null
     */
    private static function air(array $data): ?array
    {
        $hours = [];
        foreach ($data['list'] as $entry) {
            if (is_array($entry) && is_numeric($entry['dt'] ?? null) && is_numeric($entry['main']['aqi'] ?? null)) {
                $hours[] = ['time' => (int) $entry['dt'], 'aqi' => (int) $entry['main']['aqi']];
            }
        }
        if ($hours === []) {
            return null;
        }
        $first = is_array($data['list'][0]['components'] ?? null) ? $data['list'][0]['components'] : [];
        $components = [];
        foreach (self::AIR_COMPONENTS as $name) {
            $components[$name] = round(self::number($first[$name] ?? null), 1);
        }

        return ['aqi' => $hours[0]['aqi'], 'components' => $components, 'hours' => $hours];
    }

    /**
     * @param array<string, mixed> $data
     * @return Forecast
     */
    private static function trim(array $data): array
    {
        $city = is_array($data['city'] ?? null) ? $data['city'] : [];
        $coordinate = static fn (string $name): ?float => is_numeric($city['coord'][$name] ?? null) ? (float) $city['coord'][$name] : null;

        return [
            'city' => self::text($city['name'] ?? null),
            'country' => self::text($city['country'] ?? null),
            'timezone' => (int) self::number($city['timezone'] ?? null),
            'lat' => $coordinate('lat'),
            'lon' => $coordinate('lon'),
            'sunrise' => (int) self::number($city['sunrise'] ?? null),
            'sunset' => (int) self::number($city['sunset'] ?? null),
            'points' => array_values(array_filter(array_map(self::point(...), $data['list']))),
            'now' => null,
            'air' => null,
        ];
    }

    /**
     * What is kept in a file and has not run out yet, or null.
     */
    private function kept(string $file, int $now): ?string
    {
        if (!is_file($file) || $now - (int) filemtime($file) >= self::KEEP_SECONDS) {
            return null;
        }
        $content = file_get_contents($file);

        return $content === false ? null : $content;
    }

    /**
     * Stores a reply and deletes the ones that ran out.
     * shortcut: every stored reply scans the directory, fine for hundreds of places; move to a table when thousands ask.
     */
    private function keep(string $file, string $content, int $now): void
    {
        if (!is_dir($this->directory) && !@mkdir($this->directory, 0o775, true) && !is_dir($this->directory)) {
            error_log('[weather] cannot create ' . $this->directory);

            return;
        }
        foreach (glob($this->directory . '/*') ?: [] as $old) {
            if ($now - (int) filemtime($old) >= self::KEEP_SECONDS) {
                @unlink($old);
            }
        }
        if (file_put_contents($file, $content, LOCK_EX) === false || !touch($file, $now)) {
            error_log('[weather] cannot write ' . $file);
        }
    }
}
