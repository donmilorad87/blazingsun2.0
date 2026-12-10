<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Page\Assets;
use BlazingSun\Api\Space\RouletteGame;
use BlazingSun\Api\Space\Wallet;
use BlazingSun\Api\View\Templates;
use Closure;

/**
 * The pages of Blazing Sun in Space (templates/space): whole documents with the product's own design and background,
 * shown in a frame between this site's header and footer (src/space/shell.js; the wallet in /profile/). They are served under
 * /api so that the account's session cookie reaches them. Visitors see the home page and the games; the wallet, and
 * playing a game, send a visitor who is not logged in to /login/.
 */
final readonly class SpacePageController
{
    /** page => its address on the site (the page around the frame; the wallet is a tab of the profile). */
    public const array PAGES = ['home' => '/space/', 'slot-machine' => '/games/slot/', 'roulette' => '/games/roulette/', 'wallet' => '/profile/#wallet'];

    /** @param Closure(string): Assets $assets the tags of one Vite entry */
    public function __construct(private Accounts $accounts, private Wallet $wallet, private Templates $templates, private Closure $assets)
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
        // Visitors see the home page and the games; the wallet is the account's, and playing needs it too (the
        // game's API answers 401 and frame.js sends the visitor to the login page).
        if ($user === null && $page === 'wallet') {
            return JsonResponse::html(401, $this->templates->render('space/login.html.twig', ['next' => '/login/?next=' . self::PAGES[$page]]));
        }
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
        if ($user !== null && $page === 'wallet') {
            $variables['flash'] = $this->wallet->finish($user, $request->query('session_id'), $request->query('topup'), $request->query('setup'));
            // The top-up just finished changed the balance.
            $variables['credits'] = $this->accounts->current()['credits'] ?? $user['credits'];
            $variables['cards'] = $this->wallet->cards($user['id']);
            $variables['stripe_configured'] = $this->wallet->isConfigured();
        }

        return JsonResponse::html(200, $this->templates->render("space/$page.html.twig", $variables));
    }
}
