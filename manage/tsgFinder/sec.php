<?php
declare(strict_types=1);

/** CKEditor 圖庫彈窗使用的跨來源安全標頭。 */

if (!function_exists('_is_https')) {
/** 是否為 HTTPS（含常見反代 header） */
    function _is_https(): bool {
        if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') return true;
        if (isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443) return true;
        $xfp = strtolower($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '');
        if ($xfp === 'https') return true;
        return false;
    }
}

if (!function_exists('is_trustworthy_origin')) {
/**
 * 是否為「可信來源」（COOP / COEP 等僅在此時由瀏覽器採用）
 * HTTPS，或 HTTP 的 localhost / 127.0.0.1 / [::1]
 *
 * @see https://www.w3.org/TR/powerful-features/#potentially-trustworthy-origin
 */
    function is_trustworthy_origin(): bool {
        if (_is_https()) {
            return true;
        }
        $host = strtolower((string)($_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? ''));
        if ($host === '') {
            return false;
        }
        $hostname = $host;
        if (str_contains($host, ':')) {
            $parsed = parse_url('http://' . $host);
            if (!empty($parsed['host'])) {
                $hostname = strtolower((string)$parsed['host']);
            } else {
                $hostname = strtolower((string)explode(':', $host, 2)[0]);
            }
        }
        return in_array($hostname, ['localhost', '127.0.0.1', '[::1]'], true);
    }
}

if (!function_exists('security_cross_origin_headers')) {
/** COOP / COEP / CORP：僅在可信來源送出，避免 HTTP 非 localhost 時主控台警告 */
    function security_cross_origin_headers(bool $includeCoep = false): array {
        if (!is_trustworthy_origin()) {
            return [];
        }
        $headers = [
            'Cross-Origin-Opener-Policy'   => 'same-origin',
            'Cross-Origin-Resource-Policy' => 'same-site',
        ];
        if ($includeCoep) {
            $headers['Cross-Origin-Embedder-Policy'] = 'require-corp';
        }
        return $headers;
    }
}
