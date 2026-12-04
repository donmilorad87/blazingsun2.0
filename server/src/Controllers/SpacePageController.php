<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Page\Assets;
use BlazingSun\Api\Space\Wallet;
use BlazingSun\Api\View\Templates;
use Closure;

/**
 * The pages of Blazing Sun in Space (templates/space): whole documents with the product's own design and background,
 * shown in a frame between this site's header and footer (src/space/shell.js; the wallet in /profile/). They are served under
 * /api so that the account's session cookie reaches them; a visitor who is not logged in is sent to /login/.
 */
final readonly class SpacePageController
{
    /** page => its address on the site (the page around the frame; the wallet is a tab of the profile). */
    public const array PAGES = ['home' => '/space/', 'slot-machine' => '/games/slot/', 'wallet' => '/profile/#wallet'];

    /** @param Closure(string): Assets $assets the tags of one Vite entry */
    public function __construct(private Accounts $accounts, private Wallet $wallet, private Templates $templates, private Closure $assets)
    {
    }

    /** GET /api/space/page/{page} */
    public function show(Request $request): JsonResponse
    {
        $page = basename($request->path());
        assert(isset(self::PAGES[$page]), 'routed for the known pages only');
        $user = $this->accounts->current();
        if ($user === null) {
            return JsonResponse::html(401, $this->templates->render('space/login.html.twig', ['next' => '/login/?next=' . self::PAGES[$page]]));
        }
        $variables = [
            'page' => $page,
            'address' => self::PAGES[$page],
            'assets' => ($this->assets)("src/space/$page.js"),
            'user_id' => $user['id'],
            'credits' => $user['credits'],
        ];
        if ($page === 'wallet') {
            $variables['flash'] = $this->wallet->finish($user, $request->query('session_id'), $request->query('topup'), $request->query('setup'));
            // The top-up just finished changed the balance.
            $variables['credits'] = $this->accounts->current()['credits'] ?? $user['credits'];
            $variables['cards'] = $this->wallet->cards($user['id']);
            $variables['stripe_configured'] = $this->wallet->isConfigured();
        }

        return JsonResponse::html(200, $this->templates->render("space/$page.html.twig", $variables));
    }
}
