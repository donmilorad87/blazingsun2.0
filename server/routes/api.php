<?php

declare(strict_types=1);

use BlazingSun\Api\Account\AccountMails;
use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Account\Avatars;
use BlazingSun\Api\Auth\AdminAuth;
use BlazingSun\Api\Auth\NativeSession;
use BlazingSun\Api\Chat\ChatRooms;
use BlazingSun\Api\Chess\ChessRooms;
use BlazingSun\Api\Config\Config;
use BlazingSun\Api\Content\ContentEditor;
use BlazingSun\Api\Content\ContentSeeder;
use BlazingSun\Api\Controllers\Admin\AuthController;
use BlazingSun\Api\Controllers\Admin\ContentController;
use BlazingSun\Api\Controllers\Admin\GdprAdminController;
use BlazingSun\Api\Controllers\Admin\MediaController;
use BlazingSun\Api\Controllers\AccountController;
use BlazingSun\Api\Controllers\BingoController;
use BlazingSun\Api\Controllers\ChatController;
use BlazingSun\Api\Controllers\ChessController;
use BlazingSun\Api\Controllers\CvController;
use BlazingSun\Api\Cv\CvImages;
use BlazingSun\Api\Controllers\DominoesController;
use BlazingSun\Api\Controllers\GdprController;
use BlazingSun\Api\Controllers\HealthController;
use BlazingSun\Api\Controllers\MigrationController;
use BlazingSun\Api\Controllers\RouletteController;
use BlazingSun\Api\Controllers\RoulettePhysicsController;
use BlazingSun\Api\Controllers\RoomMeshController;
use BlazingSun\Api\Controllers\RouletteRoomController;
use BlazingSun\Api\Controllers\SpaceController;
use BlazingSun\Api\Controllers\SpacePageController;
use BlazingSun\Api\Controllers\VisitController;
use BlazingSun\Api\Controllers\WeatherController;
use BlazingSun\Api\Database\Connection;
use BlazingSun\Api\Dominoes\DominoRooms;
use BlazingSun\Api\Gdpr\ConsentRecorder;
use BlazingSun\Api\Gdpr\GdprMails;
use BlazingSun\Api\Gdpr\PersonalData;
use BlazingSun\Api\Gdpr\Requests;
use BlazingSun\Api\Gdpr\Retention;
use BlazingSun\Api\Database\SqlMigrationRunner;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Http\Router;
use BlazingSun\Api\Controllers\JambController;
use BlazingSun\Api\Jamb\JambRooms;
use BlazingSun\Api\Live\Hub;
use BlazingSun\Api\Live\IceServers;
use BlazingSun\Api\Mail\FileMailer;
use BlazingSun\Api\Mail\NoMailer;
use BlazingSun\Api\Mail\SmtpMailer;
use BlazingSun\Api\Media\MediaStore;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\View\Templates;
use BlazingSun\Api\Models\ContentRepository;
use BlazingSun\Api\Models\GdprConsents;
use BlazingSun\Api\Models\GdprRecords;
use BlazingSun\Api\Models\GdprRequests;
use BlazingSun\Api\Models\GdprSettingsStore;
use BlazingSun\Api\Models\GdprSubjects;
use BlazingSun\Api\Models\LoginFailures;
use BlazingSun\Api\Models\PageVisit;
use BlazingSun\Api\Models\Profiles;
use BlazingSun\Api\Models\RoomRouletteStore;
use BlazingSun\Api\Models\SpaceStore;
use BlazingSun\Api\Page\Assets;
use BlazingSun\Api\Page\PageCache;
use BlazingSun\Api\Space\RoomEvents;
use BlazingSun\Api\Space\RoomHall;
use BlazingSun\Api\Space\RoomRoulette;
use BlazingSun\Api\Space\RouletteGame;
use BlazingSun\Api\Space\RoulettePhysics;
use BlazingSun\Api\Space\Stripe;
use BlazingSun\Api\Space\Wallet;
use BlazingSun\Api\Weather\OpenWeather;

/** Registers every API route. Paths are relative to /api. */
return static function (Router $router, Config $config, string $root): void {
    $connection = new Connection($config);
    $visits = new PageVisit($connection);
    $content = new ContentRepository($connection);
    $pages = new PageCache($config->path('cache', $root . '/storage/cache'));

    // The live hub (server/bin/hub.php, started by the deploy) tells the pages that wait (chat, games) of a change at once.
    $hub = new Hub($config->path('hub', $root . '/storage/hub.sock'), static function (string $message): void {
        error_log($message);
    });

    $router->add('POST', '/visits', [new VisitController($visits), 'record']);
    $router->add('GET', '/health', [new HealthController($visits, $hub), 'show']);
    // The forecast of /weather/: asked from OpenWeatherMap by the server, which keeps the key.
    $weather = new WeatherController(new OpenWeather($config->weatherKey(), Stripe::send(...), $config->path('weather', $root . '/storage/weather'), time(...)));
    $router->add('GET', '/weather', [$weather, 'show']);
    $router->add('GET', '/weather/map', [$weather, 'map']);
    $router->add('POST', '/migrations', [
        new MigrationController(
            new SqlMigrationRunner($connection, $root . '/migrations'),
            $config->migrationToken(),
            static function () use ($content, $pages, $root): bool {
                // Migrations may change what the page shows, so the rendered pages are dropped either way.
                $seeded = (new ContentSeeder($content, $root . '/content/seed.json'))->run();
                $pages->clear();

                return $seeded;
            },
        ),
        'run',
    ]);

    // Admin portal API: everything except login and session needs a logged-in admin; changes also need the CSRF token.
    // Secure cookies over HTTPS, also behind a TLS-terminating proxy (Hostinger's CDN, the local reverse proxy).
    $secure = ($_SERVER['HTTPS'] ?? '') === 'on' || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
    $auth = new AdminAuth(
        new NativeSession($secure),
        new LoginFailures($connection),
        $config->adminUsername(),
        $config->adminPasswordHash(),
        static fn (): int => time(),
    );
    $admin = static fn (callable $handler): Closure => static fn (Request $request): JsonResponse => $auth->guard($request) ?? $handler($request);
    $session = new AuthController($auth);
    $editor = new ContentController($content, new ContentEditor($content, $pages->clear(...)));
    $dist = $config->path('dist', dirname($root));
    $media = new MediaController(new MediaStore($content, $config->path('uploads', $dist . '/uploads')), is_uploaded_file(...));

    $router->add('POST', '/admin/login', [$session, 'login']);
    $router->add('GET', '/admin/session', [$session, 'show']);
    $router->add('POST', '/admin/logout', $admin([$session, 'logout']));
    $router->add('GET', '/admin/content', $admin([$editor, 'show']));
    $router->add('POST', '/admin/section', $admin([$editor, 'saveSection']));
    $router->add('POST', '/admin/settings', $admin([$editor, 'saveSettings']));
    $router->add('POST', '/admin/menu', $admin([$editor, 'saveMenu']));
    $router->add('POST', '/admin/languages', $admin([$editor, 'saveLanguage']));
    $router->add('POST', '/admin/languages/delete', $admin([$editor, 'deleteLanguage']));
    $router->add('POST', '/admin/languages/main', $admin([$editor, 'setMainLanguage']));
    $router->add('POST', '/admin/media', $admin([$media, 'upload']));

    // The roulette's admin (/games/roulette/admin): a login of its own (config roulette_admin, off when empty, its
    // own session), where the physics settings are saved; every game reads them (they are its defaults).
    $rouletteAuth = new AdminAuth(
        new NativeSession($secure, 'blazing_roulette_admin', '/api/roulette-admin'),
        new LoginFailures($connection),
        $config->rouletteAdmin()['username'],
        $config->rouletteAdmin()['password_hash'],
        static fn (): int => time(),
    );
    $rouletteAdmin = static fn (callable $handler): Closure => static fn (Request $request): JsonResponse => $rouletteAuth->guard($request) ?? $handler($request);
    $rouletteSession = new AuthController($rouletteAuth);
    $physics = new RoulettePhysicsController(new RoulettePhysics($config->path('roulette', $root . '/storage/roulette') . '/physics.json'));
    $router->add('GET', '/roulette/physics', [$physics, 'show']);
    $router->add('POST', '/roulette-admin/login', [$rouletteSession, 'login']);
    $router->add('GET', '/roulette-admin/session', [$rouletteSession, 'show']);
    $router->add('POST', '/roulette-admin/logout', $rouletteAdmin([$rouletteSession, 'logout']));
    $router->add('POST', '/roulette-admin/physics', $rouletteAdmin([$physics, 'save']));

    // Chat (messages through this API, passed on at once over /chat/events, polled while the live hub is down) and
    // video chat signaling (WebRTC): room files on disk, this browser's rooms in its own session. The
    // SameSite=Strict session cookie is the CSRF protection: other sites cannot make the browser send it.
    $chat = new ChatController(
        new ChatRooms($config->path('chat', $root . '/storage/chat'), static fn (): int => time()),
        new NativeSession($secure, 'blazing_chat', '/api/chat'),
        $hub,
    );
    $router->add('GET', '/chat/rooms', [$chat, 'rooms']);
    $router->add('POST', '/chat/enter', [$chat, 'enter']);
    $router->add('GET', '/chat/poll', [$chat, 'poll']);
    $router->add('GET', '/chat/events', [$chat, 'events']);
    $router->add('POST', '/chat/send', [$chat, 'send']);
    $router->add('POST', '/chat/signal', [$chat, 'signal']);
    $router->add('POST', '/chat/leave', [$chat, 'leave']);

    // Blazing Sun accounts (/login/, /settings/): one login for the whole site, with e-mail activation, a profile
    // and play credits. Like the chat, the SameSite=Strict session cookie is the CSRF protection.
    $smtp = $config->mail();
    // Without SMTP, e-mails go to a folder only where one is configured (local development, E2E tests). A live site
    // has none: there every e-mail is refused, and the visitor is told it could not be sent.
    $mailDirectory = $config->path('mail', '');
    $mailer = match (true) {
        $smtp !== null => new SmtpMailer($smtp['transport'], $smtp['username'], $smtp['password'], $smtp['from_address'], $smtp['from_name']),
        $mailDirectory !== '' => new FileMailer($mailDirectory),
        default => new NoMailer(),
    };
    $users = new Users($connection);
    $templates = new Templates($root . '/templates', $config->path('cache', $root . '/storage/cache') . '/twig');
    // Path /: the public pages read it too, to render the logged-in account's name (public/page.php).
    $accountSession = new NativeSession($secure, 'blazing_account', '/', '/api');
    // The Roulette Room's streams of an account end with its logout or erasure, not up to four minutes later.
    $endHallStreams = static function (int $id) use ($hub): void {
        $hub->publish(RouletteRoomController::topic(), RoomEvents::line(RoomEvents::logout($id)));
    };
    $accounts = new Accounts(
        $users,
        $accountSession,
        new LoginFailures($connection),
        new AccountMails($mailer, $templates, $config->siteUrl()),
        static fn (): int => time(),
        $endHallStreams,
    );
    $account = new AccountController($accounts, $users, new Avatars($config->path('uploads', $dist . '/uploads') . '/avatars'), is_uploaded_file(...));
    $router->add('GET', '/account/session', [$account, 'session']);
    $router->add('GET', '/account/transactions', [$account, 'transactions']);
    foreach (['register', 'activate', 'login', 'logout', 'forgot', 'reset', 'username', 'password', 'avatar', 'credits'] as $action) {
        $router->add('POST', "/account/$action", [$account, $action]);
    }
    $router->add('POST', '/account/avatar/remove', [$account, 'removeAvatar']);

    // An account's CV (/settings/cv/, /cv/{username}/): its profile, its own sections (the home page's content
    // tables, per account) and the CV as a PDF. The admin portal lists the accounts.
    $profiles = new Profiles($connection);
    // CV pages are rendered on every request (PageController::cvPage), so a save has no cached page to drop.
    $cv = new CvController($accounts, $users, $profiles, $content, static function (): void {
    }, $config->path('uploads', $dist . '/uploads') . '/avatars', $config->path('cache', $root . '/storage/cache') . '/pdf', new CvImages($config->path('uploads', $dist . '/uploads') . '/cv'), is_uploaded_file(...));
    $router->add('POST', '/account/cv/image', [$cv, 'image']);
    // The images of a CV's portfolio: the admin portal's upload (resized, WebP), for any logged-in account.
    $router->add('POST', '/account/media', static function (Request $request) use ($accounts, $media): JsonResponse {
        $accounts->require();

        return $media->upload($request);
    });
    $router->add('GET', '/account/profile', [$cv, 'profile']);
    $router->add('POST', '/account/profile', [$cv, 'saveProfile']);
    $router->add('GET', '/account/cv', [$cv, 'show']);
    $router->add('POST', '/account/cv/section', [$cv, 'saveSection']);
    $router->add('POST', '/account/cv/copy', [$cv, 'copyLanguage']);
    $router->add('GET', '/cv/pdf', [$cv, 'pdf']);
    $router->add('GET', '/admin/users', $admin(static fn (Request $request): JsonResponse => new JsonResponse(200, ['users' => $profiles->accounts()])));

    // GDPR (docs/ADMIN_PORTAL.md, "GDPR"): the consent endpoint, the guest's privacy requests, the account's privacy page, and the
    // admin portal's GDPR zone. Registered after the account's routes: its register and login go through here.
    $clock = static fn (): int => time();
    $throttle = new LoginFailures($connection);
    $gdprSettings = new GdprSettingsStore($connection);
    $gdprRequests = new GdprRequests($connection);
    $gdprConsents = new GdprConsents($connection);
    $gdprRecords = new GdprRecords($connection);
    $gdprMails = new GdprMails($mailer, $templates, $config->siteUrl());
    $personalData = new PersonalData(new GdprSubjects($connection), $gdprConsents, $gdprRequests, $gdprRecords, new Avatars($config->path('uploads', $dist . '/uploads') . '/avatars'), $clock, $endHallStreams);
    $desk = new Requests($gdprRequests, $gdprSettings, $gdprMails, $throttle, $clock);
    $gdpr = new GdprController($accounts, $account, $users, $profiles, $gdprSettings, new ConsentRecorder($gdprSettings, $gdprConsents, $gdprRecords, $throttle, $clock), $desk, $gdprRequests, $gdprConsents, $gdprRecords, $personalData, $gdprMails, $throttle, $clock);
    foreach (GdprController::ROUTES as [$method, $path, $action]) {
        $router->add($method, $path, [$gdpr, $action]);
    }
    $gdprAdmin = new GdprAdminController(
        $auth,
        $gdprSettings,
        $gdprRequests,
        $desk,
        $gdprConsents,
        $gdprRecords,
        $personalData,
        $users,
        new Retention($gdprSettings, $gdprConsents, $gdprRequests, $gdprRecords, $personalData, $desk, $gdprMails, $clock),
        $gdprMails,
        $pages->clear(...),
        static function () use ($content): bool {
            $snapshot = $content->snapshot();

            return trim($snapshot->text('legal', 'privacy_text', $snapshot->mainLanguage())) !== '';
        },
        $clock,
    );
    foreach (GdprAdminController::ROUTES as [$method, $path, $action]) {
        $router->add($method, $path, $admin([$gdprAdmin, $action]));
    }

    // Bingo (/bingo/): the game for the logged-in account.
    $bingo = new BingoController($accounts, $users, random_int(...));
    $router->add('GET', '/bingo/session', [$bingo, 'session']);
    $router->add('POST', '/bingo/play', [$bingo, 'play']);

    // Dominoes (/games/dominoes/): two logged-in accounts in a room with a password; room files on disk like the chat.
    $dominoes = new DominoesController($accounts, new DominoRooms($config->path('dominoes', $root . '/storage/dominoes'), static fn (): int => time(), random_int(...)), $hub);
    $router->add('POST', '/dominoes/enter', [$dominoes, 'enter']);
    $router->add('GET', '/dominoes/state', [$dominoes, 'state']);
    $router->add('GET', '/dominoes/tables', [$dominoes, 'tables']);
    $router->add('GET', '/dominoes/events', [$dominoes, 'events']);
    $router->add('POST', '/dominoes/act', [$dominoes, 'act']);

    // Chess (/games/chess/): two logged-in accounts in a room with a password, like dominoes (and the same live hub).
    $chess = new ChessController($accounts, new ChessRooms($config->path('chess', $root . '/storage/chess'), static fn (): int => time(), random_int(...)), $hub);
    $router->add('POST', '/chess/enter', [$chess, 'enter']);
    $router->add('GET', '/chess/state', [$chess, 'state']);
    $router->add('GET', '/chess/tables', [$chess, 'tables']);
    $router->add('GET', '/chess/events', [$chess, 'events']);
    $router->add('POST', '/chess/act', [$chess, 'act']);

    // Jamb (/games/jamb/): the dice game for two logged-in accounts in a room with a password; the server rolls the dice.
    $jamb = new JambController($accounts, new JambRooms($config->path('jamb', $root . '/storage/jamb'), static fn (): int => time(), random_int(...)), $hub);
    $router->add('POST', '/jamb/enter', [$jamb, 'enter']);
    $router->add('GET', '/jamb/state', [$jamb, 'state']);
    $router->add('GET', '/jamb/events', [$jamb, 'events']);
    $router->add('POST', '/jamb/act', [$jamb, 'act']);

    // Blazing Sun in Space (/space/): the slot machine with its mini game, the roulette and the wallet (Stripe), for the logged-in
    // account. Its pages are whole documents (the home page in a frame of the site); the webhook is called by Stripe.
    $store = new SpaceStore($connection);
    $wallet = new Wallet(new Stripe($config->stripeSecret(), Stripe::send(...)), $store, $users, $config->siteUrl(), static function (string $message): void {
        error_log($message);
    });
    $space = new SpaceController($accounts, $users, $store, $wallet, random_int(...), $config->stripeWebhookSecret(), static fn (): int => time());
    $spacePages = new SpacePageController($accounts, $templates, static fn (string $entry): Assets => Assets::load($dist . '/asset-manifest.json', $config->path('hot', $root . '/storage/hot'), $entry));
    foreach (array_keys(SpacePageController::PAGES) as $page) {
        $router->add('GET', "/space/page/$page", [$spacePages, 'show']);
    }
    foreach (array_keys(RouletteGame::TABLES) as $table) {
        $router->add('GET', "/space/page/roulette/$table", [$spacePages, 'show']);
    }
    $router->add('GET', '/space/page/roulette/admin', [$spacePages, 'rouletteAdmin']);
    $router->add('POST', '/space/games/slot-machine', [$space, 'game']);
    $router->add('GET', '/space/games/slot-machine/history', [$space, 'spins']);
    // The roulette (/games/roulette/): its page posts every action as form fields to this one address.
    $router->add('POST', '/space/games/roulette', [new RouletteController($accounts, $users, $store, random_int(...)), 'play']);
    // The Roulette Room (docs/roulette-room.md): the four tables' clock-driven rounds, everybody's bets and their settlement,
    // the seats, and the hall's live events (told to the hub, passed on by /roulette-room/events).
    $roomStore = new RoomRouletteStore($connection);
    $roomClock = static fn (): int => (int) (microtime(true) * 1000);
    $tellHall = RouletteRoomController::teller($hub);
    $room = new RouletteRoomController($accounts, new RoomRoulette($roomStore, $users, $roomClock, random_int(...), $tellHall), new RoomHall($roomStore, $accountSession, $roomClock), new LoginFailures($connection), $hub, $tellHall);
    foreach (RouletteRoomController::ROUTES as [$method, $path, $action]) {
        $router->add($method, $path, [$room, $action]);
    }
    // Its peer-to-peer mesh: the pages tell each other where they walk over WebRTC data channels; the server only
    // introduces them (the chat's room files, as the account's own peers) and hands out the ICE servers.
    $mesh = new RoomMeshController(
        $accounts->require(...),
        $accountSession,
        new ChatRooms($config->path('chat', $root . '/storage/chat'), static fn (): int => time()),
        new LoginFailures($connection),
        new IceServers($config->webrtc(), Stripe::send(...), static function (string $message): void {
            error_log($message);
        }, time(...)),
    );
    foreach (RoomMeshController::ROUTES as [$method, $path, $action]) {
        $router->add($method, $path, [$mesh, $action]);
    }
    $router->add('GET', '/space/wallet', [$space, 'wallet']);
    $router->add('GET', '/space/wallet/balance', [$space, 'balance']);
    $router->add('GET', '/space/wallet/transactions', [$space, 'transactions']);
    $router->add('POST', '/space/wallet/create-checkout-session', [$space, 'checkout']);
    $router->add('POST', '/space/wallet/create-setup-session', [$space, 'setup']);
    $router->add('POST', '/space/wallet/remove-card', [$space, 'removeCard']);
    $router->add('POST', '/space/wallet/stripe/webhook', [$space, 'webhook']);
};
