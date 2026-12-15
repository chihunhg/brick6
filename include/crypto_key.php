<?php
declare(strict_types=1);

/**
 * 編碼金鑰只從「網站目錄與專案目錄之外」的檔案讀取。
 * 不讀 .env，也不把金鑰寫在程式裡。
 */

if (!function_exists('app_crypto_project_root')) {
    function app_crypto_project_root(): string
    {
        return dirname(__DIR__);
    }
}

if (!function_exists('app_crypto_normalize_path')) {
    function app_crypto_normalize_path(string $path): string
    {
        return strtolower(rtrim(str_replace('\\', '/', $path), '/'));
    }
}

if (!function_exists('app_crypto_location_is_allowed')) {
    /**
     * 金鑰檔不可位於專案目錄，也不可位於網站公開目錄。
     */
    function app_crypto_location_is_allowed(string $realPath, string $projectRoot): bool
    {
        $path = app_crypto_normalize_path($realPath);
        $root = app_crypto_normalize_path($projectRoot);
        if ($path === '' || $root === '') {
            return false;
        }
        if ($path === $root || str_starts_with($path, $root . '/')) {
            return false;
        }
        if (preg_match('#/(?:httpdocs|public_html|wwwroot|htdocs)(?:/|$)#', $path) === 1) {
            return false;
        }

        return true;
    }
}

if (!function_exists('app_crypto_resolve_existing_file')) {
    /**
     * @throws RuntimeException 路徑在網站／專案內，或檔案無法讀取
     */
    function app_crypto_resolve_existing_file(string $candidate, string $projectRoot): string
    {
        $candidate = trim($candidate);
        if ($candidate === '') {
            throw new RuntimeException('編碼金鑰路徑是空的。');
        }
        if (!preg_match('#^(?:[A-Za-z]:[\\\\/]|/)#', $candidate)) {
            $candidate = $projectRoot . '/' . ltrim($candidate, '/\\');
        }
        if (!is_file($candidate) || !is_readable($candidate)) {
            throw new RuntimeException('編碼金鑰檔不存在或無法讀取。');
        }
        $real = realpath($candidate);
        $projectReal = realpath($projectRoot);
        if ($real === false || $projectReal === false || !app_crypto_location_is_allowed($real, $projectReal)) {
            throw new RuntimeException('編碼金鑰不可放在網站目錄或專案目錄內。');
        }

        return $real;
    }
}

if (!function_exists('app_crypto_secret_path')) {
    /**
     * @throws RuntimeException 沒有可用的金鑰檔
     */
    function app_crypto_secret_path(): string
    {
        $project = app_crypto_project_root();
        $pointer = $project . '/config/crypto.path.php';
        if (is_file($pointer)) {
            $pointed = include $pointer;
            if (!is_string($pointed)) {
                throw new RuntimeException('config/crypto.path.php 必須回傳金鑰檔路徑。');
            }

            return app_crypto_resolve_existing_file($pointed, $project);
        }

        $parent = dirname($project);
        $fallbacks = [
            $parent . '/private/app_secret.key',
            $parent . '/brick6-secrets/app_secret.key',
        ];
        foreach ($fallbacks as $candidate) {
            if (!is_file($candidate) || !is_readable($candidate)) {
                continue;
            }
            try {
                return app_crypto_resolve_existing_file($candidate, $project);
            } catch (RuntimeException) {
                continue;
            }
        }

        throw new RuntimeException('找不到編碼金鑰檔。請將金鑰放在網站與專案目錄外，並用 config/crypto.path.php 指向該檔。');
    }
}

if (!function_exists('app_crypto_secret')) {
    /**
     * 編碼用金鑰原文。呼叫端再自行雜湊，不要寫入 $_ENV。
     *
     * @throws RuntimeException 金鑰檔無效
     */
    function app_crypto_secret(): string
    {
        static $cached = null;
        if (is_string($cached) && $cached !== '') {
            return $cached;
        }

        $path = app_crypto_secret_path();
        $size = filesize($path);
        if ($size === false || $size < 1 || $size > 4096) {
            throw new RuntimeException('編碼金鑰檔無法讀取。');
        }
        $raw = file_get_contents($path);
        if (!is_string($raw)) {
            throw new RuntimeException('編碼金鑰檔無法讀取。');
        }
        if (str_starts_with($raw, "\xEF\xBB\xBF")) {
            $raw = substr($raw, 3);
        }
        $raw = trim($raw);
        if (
            (str_starts_with($raw, '"') && str_ends_with($raw, '"'))
            || (str_starts_with($raw, "'") && str_ends_with($raw, "'"))
        ) {
            $raw = substr($raw, 1, -1);
        }
        $raw = trim($raw);
        if ($raw === '' || str_contains($raw, "\0") || str_contains($raw, '<?php')) {
            throw new RuntimeException('編碼金鑰檔內容無效。');
        }

        $cached = $raw;

        return $cached;
    }
}

if (!function_exists('app_crypto_scrub_env_secret')) {
    /** 清掉已載入的 APP_SECRET_KEY，避免金鑰留在共用環境變數裡。 */
    function app_crypto_scrub_env_secret(): void
    {
        unset($_ENV['APP_SECRET_KEY'], $_SERVER['APP_SECRET_KEY']);
        putenv('APP_SECRET_KEY');
    }
}
