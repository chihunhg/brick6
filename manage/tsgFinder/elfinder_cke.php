<?php

declare(strict_types=1);

/**
 * elFinder 彈窗。
 * 後台 PHP 頁會送 Cross-Origin-Opener-Policy: same-origin，
 * 靜態 html 沒有這個標頭時，瀏覽器會切斷 window.opener，選檔無法插回編輯器。
 * 這裡只補上與後台相同的跨來源標頭，不套用後台 CSP（本頁要載入 cdnjs 的 elFinder）。
 * 畫面在 elfinder_cke.ui.php。elfinder_cke.html 在 nginx 是靜態檔，只轉到本頁。
 */

require_once __DIR__ . '/_auth.php';
elfinder_require_backend_login('page');

require_once __DIR__ . '/sec.php';

foreach (security_cross_origin_headers(false) as $name => $value) {
    header($name . ': ' . $value);
}
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
?>
<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge,chrome=1">
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=2">
  <title>tsgFinder(天矽開發)</title>

  <!-- 必要 CSS -->
  <link rel="stylesheet" href="css/jquery-ui/jquery-ui.min.css">
  <link rel="stylesheet" href="css/elfinder.min.css">
  <link rel="stylesheet" href="css/theme.css">

  <style>
    html, body { height: 100%; margin: 0; }
    #elfinder { position: absolute; inset: 0; }
    #status { position:fixed; right:.5rem; bottom:.5rem; background:#fff; border:1px solid #ddd; padding:.5rem .75rem; font:12px/1.4 system-ui; z-index:9999 }
    #status.ok{border-color:#8bc34a}
    #status.err{border-color:#f44336}
    .fm-file { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); border:0; }
    .fm-empty { padding:1.5rem; color:#666; }
  </style>
</head>
<body>
  <div id="elfinder"></div>
  <div id="status">載入中…</div>

  <script src="js/file-manager.js"></script>
  <script>
    function getUrlParam(name) {
      var params = new URLSearchParams(location.search);
      return params.get(name) || '';
    }

    function setStatus(ok, msg) {
      var el = document.getElementById('status');
      if (!el) {
        return;
      }
      el.className = ok ? 'ok' : 'err';
      el.textContent = msg;
    }

    function deliverFile(url, mime) {
      var editorId = getUrlParam('editor');
      var token = getUrlParam('token');
      var openerWindow = window.opener;
      var delivered = false;

      if (openerWindow && !openerWindow.closed && editorId && typeof openerWindow.editorElfinderPick === 'function') {
        delivered = !!openerWindow.editorElfinderPick(editorId, url, mime);
      }

      if (!delivered && editorId && token && typeof BroadcastChannel === 'function') {
        var channel = new BroadcastChannel('brick6-elfinder');
        channel.postMessage({ editorId: editorId, url: url, mime: mime, token: token });
        channel.close();
        delivered = true;
      }

      if (delivered) {
        window.close();
        return;
      }

      alert('找不到編輯器，請回到內容頁再選一次。');
    }

    document.addEventListener('DOMContentLoaded', function () {
      var root = document.getElementById('elfinder');
      if (!root || typeof window.FileManager !== 'function') {
        setStatus(false, 'tsgFinder 未載入');
        return;
      }

      new window.FileManager(root, {
        onStatus: setStatus,
        onPick: function (file) {
          var url = file && file.url ? file.url : '';
          if (!url) {
            alert('未取得檔案 URL，請檢查後端回傳');
            return;
          }
          try {
            deliverFile(url, file.mime || '');
          } catch (error) {
            console.error(error);
            alert('傳回編輯器時發生錯誤：' + (error.message || error));
          }
        }
      });
    });
  </script>
</body>
</html>

