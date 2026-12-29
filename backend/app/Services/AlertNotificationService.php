<?php

namespace App\Services;

use App\Models\Device;
use App\Models\LibreNmsAlert;
use App\Models\PollerSetting;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

class AlertNotificationService
{
    public function notifyAlertTriggered(LibreNmsAlert $alert, Device $device, PollerSetting $settings): void
    {
        $siteName = $device->site?->name ?? 'Unassigned Site';
        $severity = strtoupper($alert->severity);
        $subject = "[Gunode {$severity}] {$device->name} — {$alert->rule}";
        $body = implode("\n", [
            "🚨 GUNODE ALERT ({$severity})",
            "Device  : {$device->name} ({$device->primary_ip})",
            "Site    : {$siteName}",
            "Rule    : {$alert->rule}",
            "Details : {$alert->message}",
            'Time    : '.now()->format('Y-m-d H:i:s T'),
        ]);

        $sentAny = false;

        if ($settings->notify_email_enabled) {
            $res = $this->sendEmail($settings, $subject, $body);
            if ($res['ok']) {
                $sentAny = true;
            }
        }

        if ($settings->notify_whatsapp_enabled) {
            $res = $this->sendWhatsApp($settings, $body, [
                'event' => 'alert_triggered',
                'severity' => $alert->severity,
                'device' => $device->name,
                'ip' => $device->primary_ip,
                'rule' => $alert->rule,
            ]);
            if ($res['ok']) {
                $sentAny = true;
            }
        }

        if ($sentAny) {
            $alert->update(['notified_at' => now()]);
        }
    }

    public function notifyAlertResolved(LibreNmsAlert $alert, Device $device, PollerSetting $settings): void
    {
        if (! $settings->notify_on_recovery) {
            return;
        }

        $siteName = $device->site?->name ?? 'Unassigned Site';
        $subject = "[Gunode RESOLVED] {$device->name} — {$alert->rule}";
        $body = implode("\n", [
            '✅ GUNODE RECOVERY (RESOLVED)',
            "Device  : {$device->name} ({$device->primary_ip})",
            "Site    : {$siteName}",
            "Rule    : {$alert->rule}",
            'Status  : Condition returned to normal.',
            'Time    : '.now()->format('Y-m-d H:i:s T'),
        ]);

        if ($settings->notify_email_enabled) {
            $this->sendEmail($settings, $subject, $body);
        }

        if ($settings->notify_whatsapp_enabled) {
            $this->sendWhatsApp($settings, $body, [
                'event' => 'alert_resolved',
                'severity' => 'resolved',
                'device' => $device->name,
                'ip' => $device->primary_ip,
                'rule' => $alert->rule,
            ]);
        }
    }

    /**
     * @return array{ok: bool, message: string}
     */
    public function sendTestEmail(PollerSetting $settings, ?string $overrideRecipient = null): array
    {
        $subject = '[Gunode Test] Email Alert Notification Verified';
        $body = implode("\n", [
            '✅ Gunode Native Monitoring — Email Notification Test',
            'Your SMTP alert configuration is working correctly.',
            'Sent at: '.now()->format('Y-m-d H:i:s T'),
        ]);

        return $this->sendEmail($settings, $subject, $body, $overrideRecipient);
    }

    /**
     * @return array{ok: bool, message: string}
     */
    public function sendTestWhatsApp(PollerSetting $settings, ?string $overrideTarget = null): array
    {
        $body = implode("\n", [
            '✅ *Gunode Native Monitoring*',
            'WhatsApp alert notification is connected and working.',
            'Sent at: '.now()->format('Y-m-d H:i:s T'),
        ]);

        return $this->sendWhatsApp($settings, $body, ['event' => 'test'], $overrideTarget);
    }

    /**
     * @return array{ok: bool, message: string}
     */
    private function sendEmail(
        PollerSetting $settings,
        string $subject,
        string $body,
        ?string $overrideRecipient = null
    ): array {
        $recipients = $this->parseCsv($overrideRecipient ?? (string) $settings->alert_email_recipients);
        if (empty($recipients)) {
            return ['ok' => false, 'message' => 'No alert email recipients configured.'];
        }
        if (empty($settings->smtp_host)) {
            return ['ok' => false, 'message' => 'SMTP host is not configured.'];
        }

        try {
            $encryption = strtolower((string) ($settings->smtp_encryption ?: 'tls'));
            $scheme = match ($encryption) {
                'ssl', 'smtps' => 'smtps',
                default => 'smtp',
            };

            $mailer = Mail::build([
                'transport' => 'smtp',
                'scheme' => $scheme,
                'auto_tls' => $encryption !== 'none',
                'host' => $settings->smtp_host,
                'port' => (int) ($settings->smtp_port ?: 587),
                'username' => $settings->smtp_username ?: null,
                'password' => $settings->decryptedSmtpPassword() ?: null,
                'timeout' => 10,
            ]);

            $fromAddress = $settings->smtp_from_address ?: ($settings->smtp_username ?: 'alerts@gunode.local');
            $fromName = $settings->smtp_from_name ?: 'Gunode Alerts';

            $mailer->raw($body, function ($message) use ($recipients, $subject, $fromAddress, $fromName): void {
                $message->from($fromAddress, $fromName)
                    ->to($recipients)
                    ->subject($subject);
            });

            return [
                'ok' => true,
                'message' => 'Test email sent to '.implode(', ', $recipients).'.',
            ];
        } catch (Throwable $e) {
            Log::warning('Gunode email alert failed', ['error' => $e->getMessage()]);

            return [
                'ok' => false,
                'message' => 'SMTP delivery failed: '.$e->getMessage(),
            ];
        }
    }

    /**
     * @param  array<string, mixed>  $meta
     * @return array{ok: bool, message: string}
     */
    private function sendWhatsApp(
        PollerSetting $settings,
        string $text,
        array $meta = [],
        ?string $overrideTarget = null
    ): array {
        $targets = $this->parseCsv($overrideTarget ?? (string) $settings->whatsapp_targets);
        if (empty($targets)) {
            return ['ok' => false, 'message' => 'No WhatsApp recipient numbers/groups configured.'];
        }

        $provider = strtolower((string) ($settings->whatsapp_provider ?: 'fonnte'));
        $token = $settings->decryptedWhatsappToken();
        $url = trim((string) ($settings->whatsapp_api_url ?? ''));

        if ($url === '' && $provider === 'fonnte') {
            $url = 'https://api.fonnte.com/send';
        }
        if ($url === '') {
            return ['ok' => false, 'message' => 'WhatsApp API URL is not configured.'];
        }

        $sentCount = 0;
        $lastError = '';

        foreach ($targets as $target) {
            try {
                $response = match ($provider) {
                    'fonnte' => Http::withHeaders(['Authorization' => $token])
                        ->timeout(10)
                        ->asForm()
                        ->post($url, [
                            'target' => $target,
                            'message' => $text,
                        ]),
                    'wablas' => Http::withHeaders(['Authorization' => $token])
                        ->timeout(10)
                        ->post($url, [
                            'phone' => $target,
                            'message' => $text,
                        ]),
                    'waha' => Http::withHeaders(array_filter([
                        'X-Api-Key' => $token !== '' ? $token : null,
                        'Accept' => 'application/json',
                    ]))
                        ->timeout(10)
                        ->post(rtrim($url, '/').'/api/sendText', [
                            'session' => $settings->whatsapp_session ?: 'default',
                            'chatId' => str_contains($target, '@') ? $target : "{$target}@c.us",
                            'text' => $text,
                        ]),
                    default => Http::withHeaders(array_filter([
                        'Authorization' => $token !== '' ? "Bearer {$token}" : null,
                        'Accept' => 'application/json',
                    ]))
                        ->timeout(10)
                        ->post($url, array_merge($meta, [
                            'target' => $target,
                            'message' => $text,
                            'sent_at' => now()->toIso8601String(),
                        ])),
                };

                if ($response->successful()) {
                    $sentCount++;
                } else {
                    $lastError = "HTTP {$response->status()}: ".mb_substr($response->body(), 0, 180);
                }
            } catch (Throwable $e) {
                $lastError = $e->getMessage();
                Log::warning('Gunode WhatsApp alert failed', [
                    'provider' => $provider,
                    'target' => $target,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        if ($sentCount === 0) {
            return [
                'ok' => false,
                'message' => "WhatsApp delivery failed ({$provider}): {$lastError}",
            ];
        }

        return [
            'ok' => true,
            'message' => "WhatsApp alert sent to {$sentCount}/".count($targets)." target(s) via {$provider}.",
        ];
    }

    /**
     * @return array<int, string>
     */
    private function parseCsv(string $raw): array
    {
        return array_values(array_filter(
            array_map('trim', preg_split('/[,;\n]+/', $raw) ?: []),
            fn (string $v) => $v !== ''
        ));
    }
}
