<?php

declare(strict_types=1);

namespace BlazingSun\Api\Account;

use BlazingSun\Api\Mail\Mailer;
use BlazingSun\Api\View\Templates;

/** The e-mails an account receives, written as Twig templates in templates/emails. */
final readonly class AccountMails
{
    public function __construct(private Mailer $mailer, private Templates $templates, private string $siteUrl)
    {
    }

    /** The link that activates a new account. */
    public function activation(string $to, string $username, string $token): void
    {
        $this->send('activate', $to, ['username' => $username, 'link' => $this->siteUrl . '/login/?activate=' . $token]);
    }

    /** The link to choose a new password, valid for $minutes minutes. */
    public function forgotPassword(string $to, string $username, string $token, int $minutes): void
    {
        $this->send('forgot-password', $to, ['username' => $username, 'link' => $this->siteUrl . '/login/?reset=' . $token, 'minutes' => $minutes]);
    }

    /** Tells the owner that the password was changed (in the profile or through a reset link). */
    public function passwordUpdated(string $to, string $username): void
    {
        $this->send('password-updated', $to, ['username' => $username, 'link' => $this->siteUrl . '/login/']);
    }

    /** Tells the owner that someone tried to register a new account with their address. */
    public function registrationAttempt(string $to, string $username): void
    {
        $this->send('registration-attempt', $to, ['username' => $username, 'link' => $this->siteUrl . '/login/']);
    }

    /** @param array<string, string|int> $variables */
    private function send(string $name, string $to, array $variables): void
    {
        $template = "emails/$name.html.twig";
        $this->mailer->send($to, $this->templates->block($template, 'subject', $variables), $this->templates->render($template, $variables));
    }
}
