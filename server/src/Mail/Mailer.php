<?php

declare(strict_types=1);

namespace BlazingSun\Api\Mail;

interface Mailer
{
    /**
     * Sends one HTML e-mail. $to must already be a validated address.
     *
     * @throws \RuntimeException when the message could not be handed over
     */
    public function send(string $to, string $subject, string $html): void;
}
