<?php

namespace App\Services;

use App\Models\User;

/**
 * What part of the business a user may see.
 * Admin and NSM see everything; RSM sees the subregions of their regions; ASM sees only their subregions.
 */
class Scope
{
    public function __construct(public readonly ?array $subregions, public readonly string $signature)
    {
    }

    public static function for(User $u, array $settings): self
    {
        if ($u->seesAll()) {
            return new self(null, 'all');
        }
        $subs = [];
        if ($u->role === 'rsm') {
            foreach ($u->regions ?? [] as $region) {
                // A region in the settings map brings its subregions; an unmapped SFA region is its own subregion.
                $subs = array_merge($subs, $settings['regions'][$region] ?? [$region]);
            }
        } else {
            $subs = $u->subregions ?? [];
        }
        $subs = array_values(array_unique($subs));
        sort($subs);

        return new self($subs, 'subs:'.md5(json_encode($subs)));
    }

    public function allows(?string $subregion): bool
    {
        return $this->subregions === null || in_array((string) $subregion, $this->subregions, true);
    }

    /** Keep only the subregions this scope may see. */
    public function filter(array $subregions): array
    {
        return $this->subregions === null ? $subregions : array_values(array_filter($subregions, fn ($s) => in_array($s, $this->subregions, true)));
    }
}
