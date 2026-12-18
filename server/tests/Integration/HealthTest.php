<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Controllers\HealthController;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Live\Hub;
use BlazingSun\Api\Models\PageVisit;

/** GET /api/health: the deploy and check-live.sh read "hub" to see whether the live hub answers. */
final class HealthTest extends DatabaseTestCase
{
    public function testAHubThatDoesNotAnswerIsReportedDownWhileTheApiStaysOk(): void
    {
        $socket = sys_get_temp_dir() . '/no-hub-here-' . bin2hex(random_bytes(4)) . '.sock';
        $controller = new HealthController(new PageVisit($this->connection), new Hub($socket, static function (string $message): void {
        }));

        $response = $controller->show(new Request('GET', '/api/health'));

        self::assertSame(200, $response->status(), 'the API itself is fine: the deploy checks it before the hub starts');
        self::assertSame('ok', $response->payload()['status']);
        self::assertSame('down', $response->payload()['hub']);
    }
}
