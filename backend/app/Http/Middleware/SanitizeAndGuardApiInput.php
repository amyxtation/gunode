<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Global API Input Security Guard:
 * - Denies all file uploads (Gunode API does not accept uploaded files).
 * - Denies script/HTML/XSS payloads and dangerous URI schemes across all fields.
 * - Denies URL inputs on non-URL text fields (only whitelisted URL fields may accept safe http/https URLs).
 * - Attaches baseline OWASP security headers to API responses.
 */
class SanitizeAndGuardApiInput
{
    /**
     * Secret fields exempt from character/URL pattern rejection (always hashed or AES-256 encrypted, never rendered raw).
     *
     * @var array<int, string>
     */
    private const SECRET_FIELDS = [
        'password',
        'snmp_community',
        'default_snmp_community',
        'smtp_password',
        'whatsapp_api_token',
    ];

    /**
     * Explicit allowlist of fields permitted to contain http(s) URLs.
     *
     * @var array<int, string>
     */
    private const ALLOWED_URL_FIELDS = [
        'whatsapp_api_url',
    ];

    public function handle(Request $request, Closure $next): Response
    {
        // 1. Explicitly deny any file upload on API routes
        if (! empty($request->allFiles())) {
            return response()->json([
                'message' => 'File uploads are not permitted.',
                'errors' => [
                    'file' => ['File uploads are denied by security policy.'],
                ],
            ], 415);
        }

        // 2. Recursively inspect all input payloads (body + query)
        $violation = $this->findViolation($request->all());
        if ($violation !== null) {
            return response()->json([
                'message' => $violation['message'],
                'errors' => [
                    $violation['field'] => [$violation['message']],
                ],
            ], 422);
        }

        $response = $next($request);

        // 3. Attach OWASP baseline security headers
        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'DENY');
        $response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');

        return $response;
    }

    /**
     * @param  array<string|int, mixed>  $data
     * @return array{field: string, message: string}|null
     */
    private function findViolation(array $data, string $prefix = ''): ?array
    {
        foreach ($data as $key => $value) {
            $fieldPath = $prefix === '' ? (string) $key : "{$prefix}.{$key}";
            $leafKey = is_string($key) ? $key : '';

            if (in_array($leafKey, self::SECRET_FIELDS, true)) {
                continue;
            }

            if (is_array($value)) {
                $nested = $this->findViolation($value, $fieldPath);
                if ($nested !== null) {
                    return $nested;
                }

                continue;
            }

            if (! is_string($value)) {
                continue;
            }

            $trimmed = trim($value);
            if ($trimmed === '') {
                continue;
            }

            // A. Deny script / HTML / XSS / dangerous schemes everywhere
            if ($this->containsScriptOrHtml($trimmed)) {
                return [
                    'field' => $fieldPath,
                    'message' => 'Script, HTML, or dangerous protocol input is not allowed.',
                ];
            }

            // B. Handle URL fields vs regular text fields
            if (in_array($leafKey, self::ALLOWED_URL_FIELDS, true)) {
                if (! $this->isSafeAllowedUrl($trimmed)) {
                    return [
                        'field' => $fieldPath,
                        'message' => 'URL must use http/https and cannot target loopback or metadata addresses.',
                    ];
                }
            } elseif ($this->containsUrl($trimmed)) {
                return [
                    'field' => $fieldPath,
                    'message' => 'URL input is not allowed in this field.',
                ];
            }
        }

        return null;
    }

    private function containsScriptOrHtml(string $value): bool
    {
        // HTML / script / SVG / iframe / comment / event-handler / dangerous protocol patterns
        if (preg_match('/<\/?[a-z][a-z0-9-]*(?:[\s\/][^>]*)?>|<!--|<![a-z]/i', $value)) {
            return true;
        }
        if (preg_match('/\b(?:javascript|vbscript|livescript)\s*:/i', $value)) {
            return true;
        }
        if (preg_match('/\bdata\s*:\s*(?:text\/html|application\/|image\/svg)/i', $value)) {
            return true;
        }
        if (preg_match('/\b(?:file|php|phar|gopher|dict|expect|ldap):\/\//i', $value)) {
            return true;
        }
        if (preg_match('/\bon(?:error|load|click|mouseover|focus|blur|submit|input|change)\s*=/i', $value)) {
            return true;
        }

        return false;
    }

    private function containsUrl(string $value): bool
    {
        return (bool) preg_match('/(?:https?|ftp):\/\/|\bwww\.[a-z0-9-]+(?:\.[a-z]{2,})+/i', $value);
    }

    private function isSafeAllowedUrl(string $url): bool
    {
        $parts = parse_url($url);
        if (! is_array($parts)) {
            return false;
        }

        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        if (! in_array($scheme, ['http', 'https'], true)) {
            return false;
        }

        $host = strtolower(trim((string) ($parts['host'] ?? ''), '[]'));
        if ($host === '') {
            return false;
        }

        // Deny loopback & cloud instance metadata SSRF targets
        $blockedHosts = [
            'localhost',
            '127.0.0.1',
            '0.0.0.0',
            '::1',
            '169.254.169.254',
            '169.254.170.2',
            'metadata.google.internal',
        ];
        if (in_array($host, $blockedHosts, true) || str_starts_with($host, '127.')) {
            return false;
        }

        return true;
    }
}
