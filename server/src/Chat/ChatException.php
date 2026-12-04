<?php

declare(strict_types=1);

namespace BlazingSun\Api\Chat;

use BlazingSun\Api\Http\HttpException;

/** A chat request that cannot be served. */
final class ChatException extends HttpException
{
}
