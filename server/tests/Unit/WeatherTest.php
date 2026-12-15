<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Controllers\WeatherController;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Weather\OpenWeather;
use PHPUnit\Framework\TestCase;

final class WeatherTest extends TestCase
{
    private const string REPLY = '{"cod":"200","list":[{"dt":1700006400,"main":{"temp":11.46,"feels_like":10.71,"temp_min":10.2,"temp_max":12.9,"pressure":1017,"humidity":81},"weather":[{"description":"light rain","icon":"10d"}],"wind":{"speed":3.4,"gust":7.26,"deg":225},"clouds":{"all":75},"visibility":10000,"pop":0.62,"dt_txt":"2023-11-15 00:00:00"},{"dt":1700017200,"main":{"temp":9,"pressure":1016,"humidity":85},"weather":[],"dt_txt":"2023-11-15 03:00:00"}],"city":{"name":"Gornji Milanovac","coord":{"lat":44.0261,"lon":20.4615},"country":"RS","timezone":3600,"sunrise":1700026800,"sunset":1700061000,"population":23982}}';

    private const string NOW = '{"dt":1700000000,"main":{"temp":8.2,"feels_like":6.1,"pressure":1020,"humidity":70},"weather":[{"description":"few clouds","icon":"02d"}],"wind":{"speed":4,"deg":90},"clouds":{"all":20},"visibility":9000}';

    private const string AIR = '{"list":[{"dt":1700000000,"main":{"aqi":2},"components":{"co":149.47,"no":0,"no2":1.83,"o3":68.94,"so2":1.19,"pm2_5":1.5,"pm10":1.67,"nh3":0.46}},{"dt":1700003600,"main":{"aqi":4},"components":{}}]}';

    private const string PNG = "\x89PNG\r\n\x1a\n-a tile-";

    private string $directory;

    /** @var list<string> the addresses the service asked for */
    private array $asked = [];

    private int $now = 1_700_000_000;

    protected function setUp(): void
    {
        $this->directory = sys_get_temp_dir() . '/blazingsun-weather-' . bin2hex(random_bytes(6));
    }

    protected function tearDown(): void
    {
        array_map(unlink(...), glob($this->directory . '/*') ?: []);
        if (is_dir($this->directory)) {
            rmdir($this->directory);
        }
    }

    /** The service with OpenWeatherMap answered here: the forecast as given, the rest with $restStatus. */
    private function weather(string $key = 'secret-key', int $status = 200, string $body = self::REPLY, int $restStatus = 200): OpenWeather
    {
        return new OpenWeather($key, function (string $method, string $url) use ($status, $body, $restStatus): array {
            $this->asked[] = "$method $url";
            $path = (string) parse_url($url, PHP_URL_PATH);
            if ($path === '/data/2.5/forecast') {
                return ['status' => $status, 'body' => $body];
            }

            return ['status' => $restStatus, 'body' => ['/data/2.5/weather' => self::NOW, '/data/2.5/air_pollution/forecast' => self::AIR][$path] ?? self::PNG];
        }, $this->directory, fn (): int => $this->now);
    }

    public function testAForecastIsAskedWithTheKeyAndTrimmedToWhatThePageShows(): void
    {
        $forecast = $this->weather()->byCoordinates(44.0244, 20.4612, 'sr');

        // The forecast, then the weather now and the air where the forecast says the place is.
        self::assertSame([
            'GET https://api.openweathermap.org/data/2.5/forecast?units=metric&lang=hr&lat=44.02&lon=20.46&appid=secret-key',
            'GET https://api.openweathermap.org/data/2.5/weather?units=metric&lang=hr&lat=44.0261&lon=20.4615&appid=secret-key',
            'GET https://api.openweathermap.org/data/2.5/air_pollution/forecast?lat=44.0261&lon=20.4615&appid=secret-key',
        ], $this->asked);
        self::assertSame(['city' => 'Gornji Milanovac', 'country' => 'RS', 'timezone' => 3600, 'lat' => 44.0261, 'lon' => 20.4615, 'sunrise' => 1700026800, 'sunset' => 1700061000], array_diff_key($forecast, ['points' => 0, 'now' => 0, 'air' => 0]));
        self::assertSame([
            ['time' => 1700006400, 'temp' => 11.5, 'feels' => 10.7, 'description' => 'light rain', 'icon' => '10d', 'pressure' => 1017, 'humidity' => 81, 'wind' => 3.4, 'gust' => 7.3, 'direction' => 225, 'clouds' => 75, 'visibility' => 10000, 'rain' => 62],
            ['time' => 1700017200, 'temp' => 9.0, 'feels' => 0.0, 'description' => '', 'icon' => '', 'pressure' => 1016, 'humidity' => 85, 'wind' => 0.0, 'gust' => 0.0, 'direction' => 0, 'clouds' => 0, 'visibility' => 0, 'rain' => 0],
        ], $forecast['points']);
        self::assertSame(['time' => 1700000000, 'temp' => 8.2, 'feels' => 6.1, 'description' => 'few clouds', 'icon' => '02d', 'pressure' => 1020, 'humidity' => 70, 'wind' => 4.0, 'gust' => 0.0, 'direction' => 90, 'clouds' => 20, 'visibility' => 9000, 'rain' => 0], $forecast['now']);
        self::assertSame(['aqi' => 2, 'components' => ['pm2_5' => 1.5, 'pm10' => 1.7, 'no2' => 1.8, 'o3' => 68.9, 'so2' => 1.2, 'co' => 149.5, 'no' => 0.0, 'nh3' => 0.5], 'hours' => [['time' => 1700000000, 'aqi' => 2], ['time' => 1700003600, 'aqi' => 4]]], $forecast['air']);
        self::assertStringNotContainsString('secret-key', (string) json_encode($forecast), 'the key never leaves the server');
    }

    public function testAForecastIsKeptForTenMinutesPerPlaceAndLanguage(): void
    {
        $weather = $this->weather();
        $first = $weather->byCoordinates(44.0244, 20.4612, 'en');
        // Kept as JSON, where 9.0 is 9: equal, not identical.
        self::assertEquals($first, $weather->byCoordinates(44.0199, 20.4649, 'en'), 'the same place to two decimals');
        self::assertCount(3, $this->asked);

        $weather->byCoordinates(44.0244, 20.4612, 'sr');
        $weather->byCity('  BEOGRAD ', 'en');
        $weather->byCity('beograd', 'en');
        self::assertCount(9, $this->asked, 'another language and a city are asked once each');
        self::assertStringContainsString('&q=beograd&', $this->asked[6]);
        self::assertStringNotContainsString('q=', $this->asked[7], 'the weather now is asked by where the place is');

        $this->now += 601;
        $weather->byCoordinates(44.0244, 20.4612, 'en');
        self::assertCount(12, $this->asked, 'asked again once the ten minutes are over');
        self::assertCount(1, glob($this->directory . '/*.json') ?: [], 'the three forecasts that ran out are deleted when the new one is stored');
    }

    public function testAnUnknownLanguageIsAskedInEnglish(): void
    {
        $this->weather()->byCity('Paris', 'xx');
        self::assertStringContainsString('lang=en&', $this->asked[0]);
    }

    public function testFailuresBecomeErrorsThePageCanShowWithoutTheKey(): void
    {
        foreach ([[404, '{"cod":"404","message":"city not found"}', 404, 'Place not found'], [401, '{"cod":401,"message":"Invalid API key secret-key"}', 502, 'The weather service is not available'], [200, 'not json', 502, 'The weather service is not available']] as [$status, $body, $expected, $message]) {
            try {
                $this->weather('secret-key', $status, $body)->byCity('Nowhere' . $status . strlen($body), 'en');
                self::fail('expected an error');
            } catch (HttpException $error) {
                self::assertSame([$expected, $message], [$error->getCode(), $error->getMessage()]);
            }
        }
        self::assertSame([], glob($this->directory . '/*.json') ?: [], 'a failure is not kept');
    }

    public function testWithoutTheWeatherNowAndTheAirTheForecastIsStillGiven(): void
    {
        $forecast = $this->weather(restStatus: 500)->byCity('Beograd', 'en');
        self::assertSame(['Gornji Milanovac', null, null], [$forecast['city'], $forecast['now'], $forecast['air']]);
        self::assertCount(2, $forecast['points']);
    }

    public function testAMapTileIsAskedWithTheKeyAndKeptForTenMinutes(): void
    {
        $weather = $this->weather();
        self::assertSame(self::PNG, $weather->tile('clouds_new', 35, 23));
        $weather->tile('clouds_new', 35, 23); // the second time from the kept file: asked once, below
        self::assertSame(['GET https://tile.openweathermap.org/map/clouds_new/6/35/23.png?appid=secret-key'], $this->asked);

        $response = new WeatherController($weather)->map(new Request('GET', '/api/weather/map?layer=clouds_new&x=35&y=23'));
        self::assertSame([200, 'image/png', 'public, max-age=600', self::PNG], [$response->status(), $response->headers()['Content-Type'], $response->headers()['Cache-Control'], $response->body()]);
        self::assertCount(1, $this->asked);

        // Further out: the tile of that zoom.
        new WeatherController($weather)->map(new Request('GET', '/api/weather/map?layer=clouds_new&z=3&x=7&y=2'));
        self::assertSame(['GET https://tile.openweathermap.org/map/clouds_new/3/7/2.png?appid=secret-key'], array_slice($this->asked, 1));
    }

    public function testTheMapRefusesWhatIsNotOneOfItsTilesAndWhatIsNotAPicture(): void
    {
        $controller = new WeatherController($this->weather());
        foreach (['', '?layer=clouds_new&x=64&y=1', '?layer=clouds_new&x=1&y=-1', '?layer=clouds_new&x=1', '?layer=../../x&x=1&y=1', '?layer=temp&x=1&y=1', '?layer=temp_new&x=1.5&y=1', '?layer=temp_new%26appid%3Dx&x=1&y=1', '?layer=clouds_new&z=2&x=1&y=1', '?layer=clouds_new&z=7&x=1&y=1', '?layer=clouds_new&z=3&x=8&y=1', '?layer=clouds_new&z=x&x=1&y=1'] as $query) {
            self::assertSame(422, $controller->map(new Request('GET', '/api/weather/map' . $query))->status(), $query);
        }
        self::assertSame([], $this->asked);

        // An error page of the map service is not passed on as a picture.
        $this->expectExceptionObject(new HttpException(502, 'The weather service is not available'));
        new OpenWeather('secret-key', static fn (): array => ['status' => 200, 'body' => '<html>'], $this->directory, fn (): int => $this->now)->tile('wind_new', 1, 1);
    }

    public function testWithoutAKeyNothingIsAsked(): void
    {
        $weather = $this->weather('');
        self::assertFalse($weather->isConfigured());
        $response = new WeatherController($weather)->show(new Request('GET', '/api/weather?lat=44&lon=20'));
        self::assertSame([503, ['error' => 'Weather is not set up on this server']], [$response->status(), $response->payload()]);
        self::assertSame(503, new WeatherController($weather)->map(new Request('GET', '/api/weather/map?layer=clouds_new&x=1&y=1'))->status());
        self::assertSame([], $this->asked);
    }

    public function testTheEndpointAnswersForCoordinatesOrACity(): void
    {
        $controller = new WeatherController($this->weather());

        $byPlace = $controller->show(new Request('GET', '/api/weather?lat=44.0244&lon=20.4612&lang=sr'));
        self::assertSame([200, 'Gornji Milanovac'], [$byPlace->status(), $byPlace->payload()['city']]);
        $byCity = $controller->show(new Request('GET', '/api/weather?city=Gornji%20Milanovac'));
        self::assertSame(200, $byCity->status());
        self::assertStringContainsString('&q=gornji+milanovac&', $this->asked[3]);
    }

    public function testTheEndpointRefusesWhatIsNotAPlace(): void
    {
        $controller = new WeatherController($this->weather());
        foreach (['', '?lat=91&lon=20', '?lat=44&lon=181', '?lat=abc&lon=20', '?lat=44', '?lat=1e999&lon=2', '?city=' . str_repeat('a', 81), '?city=%3Cscript%3E', '?city=a%26appid%3Dx', '?city=%20'] as $query) {
            $response = $controller->show(new Request('GET', '/api/weather' . $query));
            self::assertSame(422, $response->status(), $query);
        }
        self::assertSame([], $this->asked);
    }
}
