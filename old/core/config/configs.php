<?php

$mTime     = explode(' ', microtime());
$startTime = $mTime[1] + $mTime[0];

// 2026: this file is the only new one. In 2019 the database login was written here; now it is read from the
// configuration of the site this project is shown on (the site's API folder, next to this project's folder), and the
// project's address and its e-mails come from there too. The names the 2019 code uses are unchanged.
ini_set('display_errors', '0'); // 2019 code on today's PHP: notices must not end up in the JSON answers

// The site's API, beside the folder of the old projects: dist/api next to dist/legacy/blazing-sun/core/config.
$blazingSunApi = dirname(__DIR__, 4) . '/api';
$blazingSunSite = require (getenv('BLAZINGSUN_API_CONFIG') ?: $blazingSunApi . '/config/config.php');

define('DBHost', $blazingSunSite['db']['host']);
define('DBPort', $blazingSunSite['db']['port']);
define('DBName', $blazingSunSite['db']['name']);
define('DBUser', $blazingSunSite['db']['user']);
define('DBPassword', $blazingSunSite['db']['password']);
define('OldSiteUrl', rtrim($blazingSunSite['site_url'], '/') . '/legacy/blazing-sun');

/** Sends one HTML e-mail through the site's mail account; false when it could not be sent (the cause is logged). */
function oldBlazingSunMail($to, $subject, $html)
{
    global $blazingSunApi;
    try {
        require_once $blazingSunApi . '/src/autoload.php';
        $config = \BlazingSun\Api\Config\Config::fromFile(getenv('BLAZINGSUN_API_CONFIG') ?: $blazingSunApi . '/config/config.php');
        $smtp = $config->mail();
        $mailer = $smtp === null
            ? new \BlazingSun\Api\Mail\FileMailer($config->path('mail', $blazingSunApi . '/storage/mail'))
            : new \BlazingSun\Api\Mail\SmtpMailer($smtp['transport'], $smtp['username'], $smtp['password'], $smtp['from_address'], 'Blazing Sun Bingo');
        $mailer->send($to, $subject, $html);

        return true;
    } catch (\Throwable $error) {
        error_log('[old] activation e-mail failed: ' . $error->getMessage());

        return false;
    }
}

?>
