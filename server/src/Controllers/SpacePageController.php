<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Page\Assets;
use BlazingSun\Api\Space\RouletteGame;
use BlazingSun\Api\View\Templates;
use Closure;

/**
 * The pages of Blazing Sun in Space (templates/space): whole documents with the product's own design and background.
 * The home page is shown in a frame between this site's header and footer (src/space/shell.js); the games (slot
 * machine, roulette) are the whole page at their own address (/games/slot/, /games/roulette/…: public/page.php sends
 * those requests here), and so is the hall of roulettes (/games/roulette-room/). Visitors see the home page and the
 * games; playing a game sends a visitor who is not logged in to /login/. (The wallet is a page of the site, /settings/wallet/: src/account/WalletApp.js.)
 */
final readonly class SpacePageController
{
    /** page => its address on the site (the page around the frame, or the game's own). */
    public const array PAGES = ['home' => '/space/', 'slot-machine' => '/games/slot/', 'roulette' => '/games/roulette/', 'roulette-room' => '/games/roulette-room/'];

    /** @param Closure(string): Assets $assets the tags of one Vite entry */
    public function __construct(private Accounts $accounts, private Templates $templates, private Closure $assets)
    {
    }

    /**
     * GET /api/space/page/roulette/admin: the roulette's admin page, where its physics settings are saved (its login
     * and saving are the API's, /api/roulette-admin/*: the page itself shows nothing of them).
     */
    public function rouletteAdmin(Request $request): JsonResponse
    {
        return JsonResponse::html(200, $this->templates->render('space/roulette-admin.html.twig', [
            'page' => 'roulette',
            'address' => self::PAGES['roulette'] . 'admin/',
            'assets' => ($this->assets)('src/space/roulette-admin.js'),
        ]));
    }

    /** GET /api/space/page/{page}, and the roulette's tables: /api/space/page/roulette/{table} (RouletteGame::TABLES) */
    public function show(Request $request): JsonResponse
    {
        $table = basename($request->path());
        $page = isset(RouletteGame::TABLES[$table]) ? 'roulette' : $table;
        $table = $page === $table ? null : $table;
        assert(isset(self::PAGES[$page]), 'routed for the known pages only');
        $user = $this->accounts->current();
        // Visitors see the home page and the games; playing needs the account (the game's API answers 401 and
        // frame.js sends the visitor to the login page).
        $variables = [
            'page' => $page,
            'address' => self::PAGES[$page] . ($table === null ? '' : "$table/"),
            'assets' => ($this->assets)("src/space/$page.js"),
            'user_id' => $user['id'] ?? 0,
            // A visitor's game shows what a new account starts with.
            'credits' => $user['credits'] ?? Accounts::GIFT_CREDITS,
            // The roulette starts with the menu of its tables; a table is the game with its wheel.
            'wheel' => $table === null ? null : RouletteGame::TABLES[$table],
        ];

        return JsonResponse::html(200, $this->templates->render("space/$page.html.twig", $variables));
    }
}
