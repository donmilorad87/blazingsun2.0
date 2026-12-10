<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

use InvalidArgumentException;
use JsonException;

/**
 * The roulette's physics settings the admin saved (/games/roulette/admin): the defaults every player's game starts
 * from (src/space/PhysicsSettings.js puts them in, each clamped to its slider's range). Kept as one JSON file.
 * Only an object of named numbers is kept; which names and ranges the game uses is the game's business.
 */
final readonly class RoulettePhysics
{
    public const int MAX_SETTINGS = 64;

    public function __construct(private string $file)
    {
    }

    /** @return array<string, float>|null null: nothing saved (or the file cannot be read) */
    public function load(): ?array
    {
        if (!is_file($this->file)) {
            return null;
        }
        $json = file_get_contents($this->file);
        try {
            return $json === false ? null : self::valid(json_decode($json, true, 4, JSON_THROW_ON_ERROR));
        } catch (JsonException | InvalidArgumentException $error) {
            error_log("Roulette physics: {$this->file} cannot be read: {$error->getMessage()}");

            return null;
        }
    }

    /**
     * Keeps these settings (all of them, in place of the last ones).
     *
     * @return array<string, float> what was kept
     * @throws InvalidArgumentException when they are not an object of named finite numbers
     */
    public function save(mixed $settings): array
    {
        $valid = self::valid($settings);
        $directory = dirname($this->file);
        if (!is_dir($directory) && !mkdir($directory, 0775, true) && !is_dir($directory)) {
            throw new \RuntimeException("Roulette physics: cannot create $directory");
        }
        // Written beside it and moved in: a reader never sees half a file.
        $temporary = $this->file . '.' . bin2hex(random_bytes(4));
        if (file_put_contents($temporary, json_encode($valid, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION)) === false || !rename($temporary, $this->file)) {
            @unlink($temporary);
            throw new \RuntimeException("Roulette physics: cannot write {$this->file}");
        }

        return $valid;
    }

    /** @return array<string, float> */
    private static function valid(mixed $settings): array
    {
        if (!is_array($settings) || $settings === [] || array_is_list($settings) || count($settings) > self::MAX_SETTINGS) {
            throw new InvalidArgumentException('The settings must be an object of up to ' . self::MAX_SETTINGS . ' named numbers');
        }
        $valid = [];
        foreach ($settings as $name => $value) {
            if (!is_string($name) || preg_match('/^[A-Za-z][A-Za-z0-9]{0,39}$/', $name) !== 1) {
                throw new InvalidArgumentException('A setting has a name that is not allowed');
            }
            if ((!is_int($value) && !is_float($value)) || !is_finite((float) $value)) {
                throw new InvalidArgumentException("The setting $name must be a number");
            }
            $valid[$name] = (float) $value;
        }

        return $valid;
    }
}
