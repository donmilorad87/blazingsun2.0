<?php

declare(strict_types=1);

namespace BlazingSun\Api;

use BlazingSun\Api\Content\ValidationException;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Http\Router;
use Closure;
use Throwable;

final readonly class Application
{
    /** @param Closure(string): void $log */
    public function __construct(
        private Router $router,
        private Closure $log,
    ) {
    }

    #[\NoDiscard('the response must be sent')]
    public function handle(Request $request): JsonResponse
    {
        if (self::isWriteFromAnotherOrigin($request)) {
            return JsonResponse::error(403, 'Requests from other sites are not allowed');
        }
        try {
            return $this->router->dispatch($request);
        } catch (ValidationException $error) {
            return new JsonResponse(422, ['error' => 'Please fix the highlighted fields', 'fields' => $error->errors]);
        } catch (HttpException $error) {
            return JsonResponse::error($error->getCode(), $error->getMessage());
        } catch (\JsonException) {
            return JsonResponse::error(400, 'The request body must be JSON');
        } catch (Throwable $error) {
            // Full detail goes to the server log; the client only gets a generic message.
            ($this->log)(sprintf('[api] %s %s failed: %s in %s:%d', $request->method(), $request->path(), $error->getMessage(), $error->getFile(), $error->getLine()));

            return JsonResponse::error(500, 'Internal server error');
        }
    }

    /**
     * CSRF guard: the session cookie is SameSite=Strict, but the sibling product subdomains count as the same site,
     * so a browser write must come from this very origin. No header (servers such as the Stripe webhook) passes.
     */
    private static function isWriteFromAnotherOrigin(Request $request): bool
    {
        $site = $request->header('Sec-Fetch-Site');

        return !in_array($request->method(), ['GET', 'HEAD', 'OPTIONS'], true)
            && in_array($site, ['same-site', 'cross-site'], true);
    }
}
