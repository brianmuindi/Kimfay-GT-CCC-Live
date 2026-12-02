<?php

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

/**
 * Roles:
 *  - admin: everything, including uploads, settings and users
 *  - nsm:   the whole country, every region (read, and issues)
 *  - rsm:   only the regions in `regions` (e.g. Lake Region)
 *  - asm:   only the subregions in `subregions` (e.g. West Nyanza)
 *  - dsr:   a sales rep: only MyGTApp, and only their own figures (the rep in `rep_key`)
 *  - viewer: a manager outside sales (e.g. marketing): only MyGTApp, nationwide figures, nothing to change
 */
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, Notifiable;

    public const ROLES = [
        'admin' => 'Admin',
        'nsm' => 'National Sales Manager',
        'rsm' => 'Regional Sales Manager',
        'asm' => 'Area Sales Manager',
        'dsr' => 'Sales Rep (DSR)',
        'viewer' => 'Manager (nationwide, view only)',
    ];

    protected $fillable = ['name', 'email', 'password', 'role', 'regions', 'subregions', 'active', 'rep_key', 'must_change_password'];

    protected $hidden = ['password', 'remember_token'];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'regions' => 'array',
            'subregions' => 'array',
            'active' => 'boolean',
            'must_change_password' => 'boolean',
        ];
    }

    public function isAdmin(): bool
    {
        return $this->role === 'admin';
    }

    /** Sees every region (admin and NSM). */
    public function seesAll(): bool
    {
        return in_array($this->role, ['admin', 'nsm', 'viewer'], true);
    }

    public function toPublic(): array
    {
        return [
            'id' => $this->id, 'name' => $this->name, 'email' => $this->email, 'role' => $this->role,
            'role_label' => self::ROLES[$this->role] ?? $this->role, 'regions' => $this->regions ?? [],
            'subregions' => $this->subregions ?? [], 'active' => (bool) $this->active, 'rep_key' => $this->rep_key,
            'must_change_password' => (bool) $this->must_change_password,
            'can' => [
                'upload' => $this->isAdmin(), 'settings' => $this->isAdmin(), 'users' => $this->isAdmin(),
                'all_regions' => $this->seesAll(), 'issues' => ! in_array($this->role, ['dsr', 'viewer'], true), 'dashboard' => ! in_array($this->role, ['dsr', 'viewer'], true),
            ],
        ];
    }
}
