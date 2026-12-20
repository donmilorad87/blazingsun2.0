<?php

declare(strict_types=1);

// The daily GDPR task (docs/ADMIN_PORTAL.md, "GDPR", Gdpr\Retention): deletes expired consent records and requests, warns and erases
// inactive accounts (when enabled) and e-mails the admin the overdue requests and urgent breaches. Run from cron:
//   15 3 * * *  php /path/to/api/bin/gdpr-retention.php
// Uses the config file from BLAZINGSUN_API_CONFIG (or config/config.php). Prints the summary as JSON.

use BlazingSun\Api\Account\Avatars;
use BlazingSun\Api\Config\Config;
use BlazingSun\Api\Controllers\RouletteRoomController;
use BlazingSun\Api\Database\Connection;
use BlazingSun\Api\Gdpr\GdprMails;
use BlazingSun\Api\Gdpr\PersonalData;
use BlazingSun\Api\Gdpr\Requests;
use BlazingSun\Api\Live\Hub;
use BlazingSun\Api\Gdpr\Retention;
use BlazingSun\Api\Mail\FileMailer;
use BlazingSun\Api\Mail\NoMailer;
use BlazingSun\Api\Mail\SmtpMailer;
use BlazingSun\Api\Models\GdprConsents;
use BlazingSun\Api\Models\GdprRecords;
use BlazingSun\Api\Models\GdprRequests;
use BlazingSun\Api\Models\GdprSettingsStore;
use BlazingSun\Api\Models\GdprSubjects;
use BlazingSun\Api\Models\LoginFailures;
use BlazingSun\Api\Space\RoomEvents;
use BlazingSun\Api\View\Templates;

// Deployed: bin/ sits next to src/ in public_html/api. In the repo: server/bin.
$root = dirname(__DIR__);
require $root . '/src/autoload.php';

try {
    $config = Config::fromFile(getenv('BLAZINGSUN_API_CONFIG') ?: $root . '/config/config.php');
    $connection = new Connection($config);
    // The same choice of mailer as routes/api.php.
    $smtp = $config->mail();
    $mailDirectory = $config->path('mail', '');
    $mailer = match (true) {
        $smtp !== null => new SmtpMailer($smtp['transport'], $smtp['username'], $smtp['password'], $smtp['from_address'], $smtp['from_name']),
        $mailDirectory !== '' => new FileMailer($mailDirectory),
        default => new NoMailer(),
    };
    $clock = static fn (): int => time();
    $dist = $config->path('dist', dirname($root));
    $settings = new GdprSettingsStore($connection);
    $consents = new GdprConsents($connection);
    $requests = new GdprRequests($connection);
    $records = new GdprRecords($connection);
    $mails = new GdprMails($mailer, new Templates($root . '/templates', $config->path('cache', $root . '/storage/cache') . '/twig'), $config->siteUrl());
    // An erased account's Roulette Room streams end at once, as in routes/api.php (a hub that is down holds none).
    $hub = new Hub($config->path('hub', $root . '/storage/hub.sock'), static function (string $message): void {
        error_log($message);
    });
    $personalData = new PersonalData(new GdprSubjects($connection), $consents, $requests, $records, new Avatars($config->path('uploads', $dist . '/uploads') . '/avatars'), $clock, static function (int $id) use ($hub): void {
        $hub->publish(RouletteRoomController::topic(), RoomEvents::line(RoomEvents::logout($id)));
    });
    $desk = new Requests($requests, $settings, $mails, new LoginFailures($connection), $clock);

    $summary = (new Retention($settings, $consents, $requests, $records, $personalData, $desk, $mails, $clock))->run();
    echo json_encode($summary, JSON_THROW_ON_ERROR) . "\n";
} catch (Throwable $error) {
    // The class and place only: an SQL error's message can quote the personal data it was working on.
    error_log(sprintf('[gdpr] the retention task failed: %s in %s:%d', $error::class, $error->getFile(), $error->getLine()));
    fwrite(STDERR, "The GDPR retention task failed; see the error log.\n");
    exit(1);
}
