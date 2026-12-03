<?php

declare(strict_types=1);

namespace BlazingSun\Api\Chat;

use RuntimeException;

/** A chat request that cannot be served; the code is the HTTP status and the message is safe to show. */
final class ChatException extends RuntimeException
{
    public function __construct(int $status, string $message)
    {
        parent::__construct($message, $status);
    }
}
