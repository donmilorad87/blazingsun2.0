<?php

declare(strict_types=1);

namespace BlazingSun\Api\Http;

use RuntimeException;

/** A request that cannot be served; the code is the HTTP status and the message is safe to show to the visitor. */
class HttpException extends RuntimeException
{
    public function __construct(int $status, string $message)
    {
        parent::__construct($message, $status);
    }
}
