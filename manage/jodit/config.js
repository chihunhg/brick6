/**
 * Jodit 全站設定與初始化（本檔為本站自有，非套件檔；升級 Jodit 時不可覆蓋）。
 *
 * 套用方式：後台內容 textarea 掛 class="ckeditor"，本檔載入後逐一接管
 * （manage/_in_code_bottom.php 載入順序：jodit.min.js → styles.js → 本檔）。
 * 全站不在各頁寫 Jodit.make()。既有腳本仍呼叫 CKEDITOR.instances，這裡提供同等的
 * getData／setData／updateElement／resize／destroy／replace。
 *
 * 外觀：編輯區是 iframe，載前台 CSS、body 掛前台內文區的 class。
 * 授權：Jodit 是 MIT（見 LICENSE.txt、SOURCE.md）。
 */
(function () {
  "use strict";

  var J = window.Jodit;
  if (!J) {
    console.error("Jodit 未載入（manage/jodit/jodit.min.js）");
    return;
  }
  var Dom = J.modules.Dom;

  /**
   * 由本檔自己的 src 推出絕對路徑。不要寫相對「目前頁面」的路徑，
   * 後台頁在 /manage/{模組}/ 底下，相對路徑會指錯。
   */
  var basePath = (
    (document.currentScript && document.currentScript.src) ||
    ""
  ).replace(/[^\/]*$/, "");
  var ELFINDER_URL = basePath + "../tsgFinder/elfinder_cke.php";
  var CSS_VER =
    (document.currentScript && document.currentScript.dataset.cssVer) || "0";
  var IMAGE_EXT = /\.(jpe?g|png|gif|webp|svg|bmp)(\?.*)?$/i;

  var editors = {};
  var instances = {};
  var elfinderTokens = {};
  var seq = 0;

  var DENY_TAGS =
    "script,noscript,frame,frameset,object,embed,applet,style,link,meta,base," +
    "form,input,button,textarea,select,option,svg,math,template";

  var IFRAME_HOSTS = [
    "www.youtube.com",
    "player.vimeo.com",
    "www.google.com",
    "www.facebook.com"
  ];

  function isAllowedIframe(el) {
    var m = /^(?:https:)?\/\/([^\/?#:]+)[\/?#]/i.exec(
      (el.getAttribute("src") || "").trim()
    );
    return Boolean(m && IFRAME_HOSTS.indexOf(m[1].toLowerCase()) !== -1);
  }

  function removeUntrusted(root) {
    var removed = false;
    if (!root || !root.querySelectorAll) {
      return false;
    }
    root.querySelectorAll(DENY_TAGS).forEach(function (el) {
      el.remove();
      removed = true;
    });
    root.querySelectorAll("iframe").forEach(function (el) {
      if (!isAllowedIframe(el)) {
        el.remove();
        removed = true;
      }
    });
    return removed;
  }

  function preSanitize(html) {
    var tpl = document.createElement("template");
    tpl.innerHTML = html;
    removeUntrusted(tpl.content);
    return tpl.innerHTML;
  }

  // 游標用的空段落。切到原始碼時 DOM 裡會先插入選取標記，清掉標記後又變回 <p><br></p>。
  function isEmptyEditorHtml(html) {
    var raw = String(html || "")
      .replace(/<span\b[^>]*jodit-selection_marker[^>]*>[\s\S]*?<\/span>/gi, "")
      .replace(/[\uFEFF\u200b]/g, "")
      .trim();
    if (raw === "" || /^(?:<br\s*\/?>)+$/i.test(raw)) {
      return true;
    }
    var box = document.createElement("div");
    box.innerHTML = raw;
    if (box.querySelector("img,iframe,video,audio,table,hr,ul,ol,svg,object,embed")) {
      return false;
    }
    return (box.textContent || "").replace(/\u00a0/g, "").trim() === "";
  }

  function clearEmptySource(editor) {
    var area = editor.container && editor.container.querySelector("textarea.jodit-source__mirror");
    if (area && isEmptyEditorHtml(area.value)) {
      area.value = "";
    }
  }

  function isPickedImage(url, mime) {
    if (mime && /^image\//i.test(String(mime))) {
      return true;
    }
    var path = String(url).split("#")[0].split("?")[0];
    return IMAGE_EXT.test(path);
  }

  function placeInEditor(editor, node) {
    try {
      if (editor.s.hasMarkers) {
        editor.s.restore();
      } else if (!editor.s.isFocused()) {
        editor.s.focus();
      }
      if (node.tagName === "IMG") {
        editor.s.insertImage(node);
      } else {
        editor.s.insertNode(node);
      }
    } catch (err) {
      editor.editor.appendChild(node);
    }
    if (!editor.editor.contains(node)) {
      editor.editor.appendChild(node);
    }
    return editor.editor.contains(node);
  }

  window.editorElfinderPick = function (editorId, url, mime) {
    var editor = editors[editorId];
    if (!editor || editor.isDestructed || !url) {
      return false;
    }
    var placed = false;
    if (isPickedImage(url, mime)) {
      var img = editor.createInside.element("img");
      img.setAttribute("src", url);
      img.setAttribute("alt", "");
      placed = placeInEditor(editor, img);
    } else if (!editor.s.isCollapsed()) {
      if (editor.s.hasMarkers) {
        editor.s.restore();
      }
      var range = editor.s.range;
      var link = editor.createInside.element("a", { href: url });
      link.appendChild(range.extractContents());
      range.insertNode(link);
      editor.s.select(link);
      placed = editor.editor.contains(link);
    } else {
      var name = decodeURIComponent(url.split("/").pop().split("?")[0]) || url;
      var a = editor.createInside.element("a", { href: url });
      a.textContent = name;
      placed = placeInEditor(editor, a);
    }
    if (!placed) {
      return false;
    }
    editor.updateElementValue();
    return true;
  };

  if (typeof BroadcastChannel === "function") {
    var elfinderChannel = new BroadcastChannel("elfinder");
    elfinderChannel.onmessage = function (ev) {
      var data = ev.data || {};
      var editorId = elfinderTokens[data.token];
      if (!editorId || editorId !== data.editorId || !data.url) {
        return;
      }
      delete elfinderTokens[data.token];
      window.editorElfinderPick(editorId, data.url, data.mime || "");
    };
  }

  var elfinderButton = {
    name: "elfinder",
    icon: "folder",
    tooltip: "瀏覽伺服器",
    exec: function (editor) {
      editor.s.save();
      Object.keys(elfinderTokens).forEach(function (key) {
        if (elfinderTokens[key] === editor.elfinderId) {
          delete elfinderTokens[key];
        }
      });
      var token = Math.random().toString(36).slice(2) + Date.now().toString(36);
      elfinderTokens[token] = editor.elfinderId;
      window.open(
        ELFINDER_URL +
          "?editor=" + encodeURIComponent(editor.elfinderId) +
          "&token=" + encodeURIComponent(token),
        "elfinder",
        "width=1000,height=640,resizable=yes,scrollbars=yes"
      );
    }
  };

  var videoButton = {
    name: "video",
    icon: "video",
    tooltip: "插入影片（YouTube／Vimeo 網址）",
    exec: function (editor) {
      editor.s.save();
      editor.prompt(
        "貼上 YouTube 或 Vimeo 的影片網址",
        "插入影片",
        function (url) {
          var code = J.modules.Helpers.convertMediaUrlToVideoEmbed(
            (url || "").trim()
          );
          if (!/^<iframe /.test(code)) {
            editor.alert("只支援 YouTube 或 Vimeo 的影片網址");
            return false;
          }
          editor.s.restore();
          editor.s.insertHTML(preSanitize(code));
          editor.updateElementValue();
        },
        "https://www.youtube.com/watch?v=…"
      );
    }
  };

  var STYLE_DEFINITIONS = window.JODIT_STYLES || [];
  var BLOCK_TAGS = {
    p: 1, div: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1,
    pre: 1, address: 1, blockquote: 1
  };
  var OBJECT_TAGS = { table: 1, ul: 1, ol: 1, img: 1 };

  function styleProp(name) {
    return String(name).replace(/[A-Z]/g, function (letter) {
      return "-" + letter.toLowerCase();
    });
  }

  function classListOf(def) {
    var attrs = def.attributes || {};
    return String(attrs["class"] || "").split(/\s+/).filter(Boolean);
  }

  function styleMatches(el, def) {
    if (!el || el.tagName.toLowerCase() !== String(def.element || "").toLowerCase()) {
      return false;
    }
    var classes = classListOf(def);
    for (var i = 0; i < classes.length; i++) {
      if (!el.classList.contains(classes[i])) {
        return false;
      }
    }
    var attrs = def.attributes || {};
    var attrNames = Object.keys(attrs);
    for (var a = 0; a < attrNames.length; a++) {
      if (attrNames[a] === "class") {
        continue;
      }
      if (el.getAttribute(attrNames[a]) !== String(attrs[attrNames[a]])) {
        return false;
      }
    }
    var styles = def.styles || {};
    var styleNames = Object.keys(styles);
    for (var s = 0; s < styleNames.length; s++) {
      var prop = styleProp(styleNames[s]);
      var expected = String(styles[styleNames[s]]);
      var actual = el.style.getPropertyValue(prop);
      if (actual === expected) {
        continue;
      }
      var probe = el.ownerDocument.createElement("span");
      probe.style.setProperty(prop, expected);
      if (actual !== probe.style.getPropertyValue(prop)) {
        return false;
      }
    }
    return true;
  }

  function findStyled(editor, def) {
    var node = editor.s.current();
    if (!node) {
      return null;
    }
    var el = Dom.closest(node, String(def.element).toLowerCase(), editor.editor);
    return el && styleMatches(el, def) ? el : null;
  }

  function paintStyle(el, def) {
    classListOf(def).forEach(function (cls) {
      el.classList.add(cls);
    });
    var attrs = def.attributes || {};
    Object.keys(attrs).forEach(function (key) {
      if (key !== "class") {
        el.setAttribute(key, attrs[key]);
      }
    });
    var styles = def.styles || {};
    Object.keys(styles).forEach(function (key) {
      el.style.setProperty(styleProp(key), styles[key]);
    });
  }

  function clearStyle(el, def) {
    classListOf(def).forEach(function (cls) {
      el.classList.remove(cls);
    });
    if (!el.className) {
      el.removeAttribute("class");
    }
    var attrs = def.attributes || {};
    Object.keys(attrs).forEach(function (key) {
      if (key !== "class" && el.getAttribute(key) === String(attrs[key])) {
        el.removeAttribute(key);
      }
    });
    var styles = def.styles || {};
    Object.keys(styles).forEach(function (key) {
      el.style.removeProperty(styleProp(key));
    });
    if (!el.getAttribute("style")) {
      el.removeAttribute("style");
    }
  }

  function unwrapElement(el) {
    var parent = el.parentNode;
    if (!parent) {
      return;
    }
    while (el.firstChild) {
      parent.insertBefore(el.firstChild, el);
    }
    parent.removeChild(el);
  }

  function replaceTag(editor, el, tag) {
    if (!el || el.tagName.toLowerCase() === tag) {
      return el;
    }
    var next = editor.createInside.element(tag);
    while (el.firstChild) {
      next.appendChild(el.firstChild);
    }
    el.parentNode.replaceChild(next, el);
    return next;
  }

  function currentBlock(editor) {
    return Dom.closest(editor.s.current(), function (node) {
      return node && node.nodeType === 1 && BLOCK_TAGS[node.tagName.toLowerCase()];
    }, editor.editor);
  }

  function toggleStyle(editor, def) {
    var tag = String(def.element || "").toLowerCase();
    var existing = findStyled(editor, def);
    if (existing) {
      clearStyle(existing, def);
      if (!BLOCK_TAGS[tag] && !OBJECT_TAGS[tag] && !existing.attributes.length) {
        unwrapElement(existing);
      }
      return;
    }

    if (OBJECT_TAGS[tag]) {
      var objectEl = Dom.closest(editor.s.current(), tag, editor.editor);
      if (!objectEl) {
        editor.alert(tag === "img" ? "請先選取圖片" : tag === "table" ? "請先把游標放在表格上" : "請先把游標放在清單上");
        return;
      }
      paintStyle(objectEl, def);
      return;
    }

    if (BLOCK_TAGS[tag]) {
      var block = currentBlock(editor);
      if (!block) {
        block = editor.createInside.element(tag);
        block.appendChild(editor.createInside.text("\u00a0"));
        editor.s.insertNode(block);
      } else {
        block = replaceTag(editor, block, tag);
      }
      paintStyle(block, def);
      editor.s.setCursorIn(block);
      return;
    }

    var inline = editor.createInside.element(tag);
    paintStyle(inline, def);
    if (editor.s.isCollapsed()) {
      inline.appendChild(editor.createInside.text("\u00a0"));
      editor.s.insertNode(inline);
      editor.s.setCursorIn(inline);
    } else {
      var range = editor.s.range;
      inline.appendChild(range.extractContents());
      range.insertNode(inline);
      editor.s.select(inline);
    }
  }

  var stylesButton = STYLE_DEFINITIONS.length
    ? {
        name: "styles",
        text: "樣式",
        tooltip: "樣式（項目定義在 manage/jodit/styles.js）",
        list: STYLE_DEFINITIONS.reduce(function (list, def, index) {
          list[index] = def.name;
          return list;
        }, {}),
        isChildActive: function (editor, button) {
          var def = STYLE_DEFINITIONS[button.control.args && button.control.args[0]];
          return Boolean(def && findStyled(editor, def));
        },
        exec: function (editor, current, options) {
          var args = options.control.args;
          var def = args && STYLE_DEFINITIONS[args[0]];
          if (!def) {
            return false;
          }
          toggleStyle(editor, def);
          editor.updateElementValue();
        }
      }
    : null;

  // 前台 reset／Bootstrap 把 td、th 的 border 設成 0。編輯區是 iframe，會載這些 CSS，
  // 所以表格格線在編輯器裡消失。這段只畫在編輯區，不寫進存檔 HTML；前台仍由 .tableContainer 畫框。
  var TABLE_GRID_CSS =
    "body table{border-collapse:collapse;empty-cells:show;max-width:100%;}" +
    "body table th,body table td{border:1px solid #ccc;padding:4px 6px;}";

  var ROW_MARK = "data-brick-row";
  var ROW_CLASS = "brick-row-copy";
  var FORMAT_PROPS = [
    "fontFamily", "fontSize", "fontWeight", "fontStyle",
    "color", "backgroundColor", "textDecorationLine",
    "textAlign", "verticalAlign", "lineHeight",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
    "borderTopStyle", "borderRightStyle", "borderBottomStyle", "borderLeftStyle",
    "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor"
  ];
  var FONT_LIST = {
    "": "預設",
    "新細明體, PMingLiU, MingLiU, serif": "新細明體",
    "標楷體, DFKai-SB, KaiTi, serif": "標楷體",
    "微軟正黑體, 'Microsoft JhengHei', sans-serif": "微軟正黑體",
    "Arial, Helvetica, sans-serif": "Arial",
    "'Courier New', Courier, monospace": "Courier New",
    "Georgia, serif": "Georgia",
    "Verdana, Geneva, sans-serif": "Verdana",
    "Tahoma, Geneva, sans-serif": "Tahoma",
    "'Times New Roman', Times, serif": "Times New Roman"
  };
  var GENERIC_FONTS = {
    serif: 1,
    "sans-serif": 1,
    monospace: 1,
    cursive: 1,
    fantasy: 1,
    "system-ui": 1
  };
  var formatBrush = null;

  function fontNames(stack) {
    return String(stack || "").split(",").map(function (part) {
      return part.replace(/['"]/g, "").trim().toLowerCase();
    }).filter(function (name) {
      return name && !GENERIC_FONTS[name];
    });
  }

  function matchFontKey(computed) {
    var have = fontNames(computed);
    var best = "";
    var bestLen = 0;
    Object.keys(FONT_LIST).forEach(function (key) {
      if (!key) {
        return;
      }
      fontNames(key).forEach(function (name) {
        if (have.indexOf(name) !== -1 && name.length > bestLen) {
          best = key;
          bestLen = name.length;
        }
      });
    });
    return best;
  }

  function selectionElement(editor) {
    if (!editor) {
      return null;
    }
    var node = null;
    try {
      node = editor.s && editor.s.current();
    } catch (err) {
      node = null;
    }
    if (!node) {
      return editor.editor || null;
    }
    return (node.nodeType === 1 ? node : node.parentElement) || editor.editor || null;
  }

  function computedOf(el) {
    var view = el && el.ownerDocument && el.ownerDocument.defaultView;
    return view ? view.getComputedStyle(el) : null;
  }

  function sameColor(a, b) {
    function norm(value) {
      var v = String(value || "").replace(/\s+/g, "").toLowerCase();
      if (v === "transparent" || v === "rgba(0,0,0,0)") {
        return "transparent";
      }
      return v;
    }
    return norm(a) === norm(b);
  }

  function styleDiff(el, blank) {
    var live = computedOf(el);
    var base = computedOf(blank);
    var out = {};
    if (!live || !base) {
      return out;
    }
    FORMAT_PROPS.forEach(function (prop) {
      var left = live[prop];
      var right = base[prop];
      if (!left || left === right) {
        return;
      }
      if (/color/i.test(prop) && sameColor(left, right)) {
        return;
      }
      out[prop] = left;
    });
    return out;
  }

  function withBlank(editor, tag, read) {
    var el = editor.createInside.element(tag);
    var host = el;
    if (tag === "td") {
      var table = editor.createInside.element("table");
      var tbody = editor.createInside.element("tbody");
      var tr = editor.createInside.element("tr");
      tr.appendChild(el);
      tbody.appendChild(tr);
      table.appendChild(tbody);
      host = table;
    }
    editor.editor.appendChild(host);
    var result;
    try {
      result = read(el);
    } finally {
      if (host.parentNode) {
        host.parentNode.removeChild(host);
      }
    }
    return result;
  }

  function notify(editor, text) {
    try {
      if (editor.message && typeof editor.message.info === "function") {
        editor.message.info(text, 2500);
      }
    } catch (err) {
      // 沒有訊息列時不打斷編輯
    }
  }

  function refreshToolbars() {
    Object.keys(editors).forEach(function (id) {
      var editor = editors[id];
      if (editor && !editor.isDestructed && editor.e) {
        editor.e.fire("updateToolbar");
      }
    });
  }

  function tableApi(editor) {
    try {
      return editor.getInstance("Table", editor.o);
    } catch (err) {
      return null;
    }
  }

  function cellOf(editor, node) {
    if (!node) {
      return null;
    }
    return Dom.closest(node, Dom.isCell, editor.editor);
  }

  function rowsForCopy(editor, onlySelection) {
    var api = tableApi(editor);
    var selected = api && api.getAllSelectedCells ? api.getAllSelectedCells() : [];
    if (selected.length >= 2) {
      var rows = [];
      selected.forEach(function (cell) {
        var tr = Dom.closest(cell, "tr", editor.editor);
        if (tr && rows.indexOf(tr) === -1) {
          rows.push(tr);
        }
      });
      if (rows.length) {
        return rows;
      }
    }
    if (onlySelection) {
      return null;
    }
    var cell = selected[0] || cellOf(editor, editor.s && editor.s.current());
    var tr = cell && Dom.closest(cell, "tr", editor.editor);
    return tr ? [tr] : null;
  }

  function cleanCopiedRow(root) {
    var nodes = [root].concat(Array.prototype.slice.call(root.querySelectorAll("[style]")));
    nodes.forEach(function (el) {
      if (!el.getAttribute) {
        return;
      }
      var css = el.getAttribute("style") || "";
      if (!css) {
        return;
      }
      var next = css.replace(/(?:^|;)\s*border(?:-[a-z-]+)?\s*:\s*[^;]*(?:1e88e5|30,\s*136,\s*229)[^;]*/gi, "");
      next = next.replace(/^\s*;\s*/, "").replace(/\s*;\s*$/, "");
      if (next.trim()) {
        el.setAttribute("style", next);
      } else {
        el.removeAttribute("style");
      }
    });
    root.querySelectorAll("div").forEach(function (div) {
      if ((div.getAttribute("style") || "").indexOf("rgba(0, 0, 0, 0.01)") !== -1) {
        div.remove();
      }
    });
  }

  function rowsHtml(rows) {
    var body = rows.map(function (tr) {
      var clone = tr.cloneNode(true);
      cleanCopiedRow(clone);
      return clone.outerHTML;
    }).join("");
    return "<table " + ROW_MARK + "=\"1\" class=\"" + ROW_CLASS + "\"><tbody>" + body + "</tbody></table>";
  }

  function rowsPlain(rows) {
    return rows.map(function (tr) {
      return Array.prototype.map.call(tr.cells, function (cell) {
        return (cell.innerText || "").replace(/\s+/g, " ").trim();
      }).join("\t");
    }).join("\n");
  }

  function writeClipboard(editor, html) {
    window.__brickRowClipboard = html;
    var box = document.createElement("div");
    box.setAttribute("contenteditable", "true");
    box.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
    box.innerHTML = html;
    document.body.appendChild(box);
    box.focus();
    var sel = document.getSelection();
    var range = document.createRange();
    range.selectNodeContents(box);
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    var ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (err) {
      ok = false;
    }
    if (sel) {
      sel.removeAllRanges();
    }
    box.remove();
    if (editor && editor.s) {
      editor.s.focus();
    }
    refreshToolbars();
    return ok;
  }

  function copyRows(editor, onlySelection) {
    var rows = rowsForCopy(editor, onlySelection);
    if (!rows) {
      if (!onlySelection) {
        editor.alert("請先把游標放在要複製的表格列");
      }
      return false;
    }
    var html = rowsHtml(rows);
    writeClipboard(editor, html);
    notify(editor, "已複製整列，可到另一個語言的表格貼上");
    return true;
  }

  function pasteRowHtml(editor, html) {
    if (!html || (html.indexOf(ROW_MARK) === -1 && html.indexOf(ROW_CLASS) === -1)) {
      return false;
    }
    var tpl = document.createElement("template");
    tpl.innerHTML = preSanitize(html);
    var marked = tpl.content.querySelector("table[" + ROW_MARK + "], table." + ROW_CLASS);
    if (!marked || !marked.rows.length) {
      return false;
    }
    var cell = cellOf(editor, editor.s && editor.s.current());
    var current = cell && Dom.closest(cell, "tr", editor.editor);
    if (!current || !current.parentNode) {
      return false;
    }
    var doc = editor.editor.ownerDocument;
    var after = current;
    Array.prototype.forEach.call(marked.rows, function (src) {
      var row = doc.importNode(src, true);
      cleanCopiedRow(row);
      current.parentNode.insertBefore(row, after.nextSibling);
      after = row;
    });
    try {
      if (after.cells && after.cells[0]) {
        editor.s.setCursorIn(after.cells[0]);
      }
    } catch (err) {
      // 游標放不進去時，列已經貼上
    }
    editor.updateElementValue();
    return true;
  }

  function pasteCopiedRow(editor) {
    var html = window.__brickRowClipboard || "";
    if (!html) {
      editor.alert("請先複製表格整列");
      return false;
    }
    if (!pasteRowHtml(editor, html)) {
      editor.alert("請先把游標放進要貼上的表格");
      return false;
    }
    notify(editor, "已貼上整列");
    return true;
  }

  function bindRowClipboard(editor) {
    function onCopy(event) {
      if (!rowsForCopy(editor, true)) {
        return;
      }
      var rows = rowsForCopy(editor, true);
      var html = rowsHtml(rows);
      window.__brickRowClipboard = html;
      if (event.clipboardData) {
        event.clipboardData.setData("text/html", html);
        event.clipboardData.setData("text/plain", rowsPlain(rows));
      }
      event.preventDefault();
      event.stopPropagation();
      refreshToolbars();
      notify(editor, "已複製整列，可到另一個語言的表格貼上");
    }
    function onPaste(event) {
      var html = event.clipboardData ? event.clipboardData.getData("text/html") || "" : "";
      if (html.indexOf(ROW_MARK) === -1 && html.indexOf(ROW_CLASS) === -1) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (!pasteRowHtml(editor, html)) {
        editor.alert("請先把游標放進要貼上的表格");
      } else {
        notify(editor, "已貼上整列");
      }
    }
    editor.ed.addEventListener("copy", onCopy, true);
    editor.ed.addEventListener("paste", onPaste, true);
    editor.e.on("beforeDestruct", function () {
      editor.ed.removeEventListener("copy", onCopy, true);
      editor.ed.removeEventListener("paste", onPaste, true);
    });
  }

  function bindTableResize(editor) {
    if (!editor.iframe || !editor.workplace) {
      return;
    }
    var colHandle = editor.c.div("jodit-col-resizer");
    var rowHandle = editor.c.div("jodit-row-resizer");
    colHandle.style.position = "absolute";
    colHandle.style.zIndex = "5";
    colHandle.style.width = "6px";
    colHandle.style.marginLeft = "-3px";
    colHandle.style.cursor = "col-resize";
    colHandle.style.background = "rgba(36, 47, 138, 0.45)";
    rowHandle.style.position = "absolute";
    rowHandle.style.zIndex = "5";
    rowHandle.style.height = "6px";
    rowHandle.style.marginTop = "-3px";
    rowHandle.style.cursor = "row-resize";
    rowHandle.style.background = "rgba(36, 47, 138, 0.45)";
    var drag = null;
    var EDGE = 8;

    function hide() {
      if (colHandle.parentNode) {
        colHandle.parentNode.removeChild(colHandle);
      }
      if (rowHandle.parentNode) {
        rowHandle.parentNode.removeChild(rowHandle);
      }
    }

    function place(handle, cell, horizontal) {
      var host = editor.workplace.getBoundingClientRect();
      var frame = editor.iframe.getBoundingClientRect();
      var rect = cell.getBoundingClientRect();
      handle._cell = cell;
      if (horizontal) {
        handle.style.left = (frame.left + rect.left - host.left) + "px";
        handle.style.top = (frame.top + rect.bottom - host.top - 3) + "px";
        handle.style.width = rect.width + "px";
      } else {
        handle.style.left = (frame.left + rect.right - host.left - 3) + "px";
        handle.style.top = (frame.top + rect.top - host.top) + "px";
        handle.style.height = rect.height + "px";
      }
      editor.workplace.appendChild(handle);
    }

    function onMoveOver(event) {
      if (drag || !editor.iframe) {
        return;
      }
      var cell = cellOf(editor, event.target);
      if (!cell) {
        hide();
        return;
      }
      var rect = cell.getBoundingClientRect();
      var x = event.clientX - rect.left;
      var y = event.clientY - rect.top;
      var nearRight = rect.width - x <= EDGE;
      var nearLeft = x <= EDGE;
      var nearBottom = rect.height - y <= EDGE;
      if (nearLeft) {
        var prev = cell.previousElementSibling;
        while (prev && prev.tagName !== "TD" && prev.tagName !== "TH") {
          prev = prev.previousElementSibling;
        }
        if (prev && (!nearBottom || x <= rect.height - y)) {
          if (rowHandle.parentNode) {
            rowHandle.parentNode.removeChild(rowHandle);
          }
          place(colHandle, prev, false);
          return;
        }
      }
      if (nearRight && (!nearBottom || rect.width - x <= rect.height - y)) {
        if (rowHandle.parentNode) {
          rowHandle.parentNode.removeChild(rowHandle);
        }
        place(colHandle, cell, false);
        return;
      }
      if (nearBottom) {
        if (colHandle.parentNode) {
          colHandle.parentNode.removeChild(colHandle);
        }
        place(rowHandle, cell, true);
        return;
      }
      hide();
    }

    function applyRow(tr, height) {
      tr.style.height = height + "px";
      Array.prototype.forEach.call(tr.cells, function (item) {
        item.style.height = height + "px";
      });
    }

    function onDragMove(event) {
      if (!drag) {
        return;
      }
      event.preventDefault();
      if (drag.type === "col") {
        var delta = event.clientX - drag.x;
        var width = Math.round(drag.width + delta);
        var nextWidth = drag.next ? Math.round(drag.nextWidth - delta) : 0;
        if (width < 28) {
          nextWidth -= 28 - width;
          width = 28;
        }
        if (drag.next && nextWidth < 28) {
          width -= 28 - nextWidth;
          nextWidth = 28;
        }
        applyColumn(drag.cell, Math.max(28, width), drag.next, Math.max(28, nextWidth));
        place(colHandle, drag.cell, false);
        return;
      }
      var rowDelta = event.clientY - drag.y;
      var height = Math.max(24, Math.round(drag.height + rowDelta));
      applyRow(drag.tr, height);
      place(rowHandle, drag.cell, true);
    }

    function onDragEnd() {
      if (!drag) {
        return;
      }
      drag = null;
      editor.ow.removeEventListener("mousemove", onDragMove);
      editor.ow.removeEventListener("mouseup", onDragEnd);
      editor.updateElementValue();
      window.setTimeout(function () {
        guideDragging = false;
      }, 0);
    }

    function applyColumn(cell, width, next, nextWidth) {
      var table = Dom.closest(cell, "table", editor.editor);
      if (!table) {
        return;
      }
      if (!table.style.width) {
        table.style.width = "100%";
      }
      table.style.tableLayout = "fixed";
      cell.style.width = width + "px";
      var index = cell.cellIndex;
      Array.prototype.forEach.call(table.rows, function (row) {
        var item = row.cells[index];
        if (item && item !== cell && item.colSpan <= 1) {
          item.style.width = width + "px";
        }
      });
      if (!next) {
        return;
      }
      next.style.width = nextWidth + "px";
      var nextIndex = next.cellIndex;
      Array.prototype.forEach.call(table.rows, function (row) {
        var item = row.cells[nextIndex];
        if (item && item !== next && item.colSpan <= 1) {
          item.style.width = nextWidth + "px";
        }
      });
    }

    function startDrag(event, type) {
      var handle = type === "col" ? colHandle : rowHandle;
      var cell = handle._cell;
      if (!cell) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      guideDragging = true;
      var tr = Dom.closest(cell, "tr", editor.editor);
      var next = cell.nextElementSibling;
      while (next && next.tagName !== "TD" && next.tagName !== "TH") {
        next = next.nextElementSibling;
      }
      drag = {
        type: type,
        cell: cell,
        tr: tr,
        x: event.clientX,
        y: event.clientY,
        width: cell.getBoundingClientRect().width,
        height: tr ? tr.getBoundingClientRect().height : cell.getBoundingClientRect().height,
        next: next && next.colSpan <= 1 ? next : null,
        nextWidth: next ? next.getBoundingClientRect().width : 0
      };
      editor.ow.addEventListener("mousemove", onDragMove);
      editor.ow.addEventListener("mouseup", onDragEnd);
    }

    colHandle.addEventListener("mousedown", function (event) {
      startDrag(event, "col");
    });
    rowHandle.addEventListener("mousedown", function (event) {
      startDrag(event, "row");
    });
    editor.e.on(editor.editor, "mousemove", onMoveOver);
    editor.e.on(editor.editor, "mouseleave", function () {
      if (!drag) {
        hide();
      }
    });
    editor.e.on(editor.ew, "scroll", function () {
      if (!drag) {
        hide();
      }
    });
    editor.e.on("afterSetMode beforeDestruct", function () {
      onDragEnd();
      hide();
    });
  }

  function captureFormat(editor) {
    var el = selectionElement(editor);
    if (!el) {
      editor.alert("請先選取要複製格式的文字或儲存格");
      return;
    }
    var cell = cellOf(editor, el);
    var textMode = !editor.s.isCollapsed();
    var source = textMode ? el : (cell || el);
    var style = withBlank(editor, cell && !textMode ? "td" : "span", function (blank) {
      return styleDiff(source, blank);
    });
    if (source && source.style) {
      FORMAT_PROPS.forEach(function (prop) {
        if (source.style[prop]) {
          style[prop] = source.style[prop];
        }
      });
    }
    if (!Object.keys(style).length) {
      editor.alert("這個位置沒有可複製的格式");
      return;
    }
    formatBrush = {
      mode: cell && !textMode ? "cell" : "text",
      style: style
    };
    Object.keys(editors).forEach(function (id) {
      var item = editors[id];
      if (item && item.editor) {
        item.editor.style.cursor = "copy";
      }
    });
    refreshToolbars();
    notify(editor, formatBrush.mode === "cell" ? "已複製儲存格格式，點另一個儲存格套用" : "已複製文字格式，選取其他文字後放開滑鼠套用");
  }

  function applyBrush(editor) {
    if (!formatBrush) {
      return;
    }
    var style = formatBrush.style;
    var mode = formatBrush.mode;
    formatBrush = null;
    Object.keys(editors).forEach(function (id) {
      var item = editors[id];
      if (item && item.editor) {
        item.editor.style.cursor = "";
      }
    });
    if (mode === "cell") {
      var api = tableApi(editor);
      var cells = api && api.getAllSelectedCells ? api.getAllSelectedCells() : [];
      if (cells.length < 2) {
        var one = cellOf(editor, selectionElement(editor));
        cells = one ? [one] : [];
      }
      if (!cells.length) {
        editor.s.commitStyle({ attributes: { style: style } });
      } else if (editor.s.isCollapsed()) {
        cells.forEach(function (cell) {
          Object.keys(style).forEach(function (key) {
            cell.style[key] = style[key];
          });
        });
      } else {
        editor.s.commitStyle({ attributes: { style: style } });
      }
    } else {
      editor.s.commitStyle({ attributes: { style: style } });
    }
    editor.updateElementValue();
    refreshToolbars();
  }

  function bindFormatBrush(editor) {
    editor.e.on(editor.editor, "mouseup", function () {
      if (!formatBrush || dragGuard(editor)) {
        return;
      }
      applyBrush(editor);
    });
    editor.e.on(editor.editor, "keydown", function (event) {
      if (event.key === "Escape" && formatBrush) {
        formatBrush = null;
        editor.editor.style.cursor = "";
        refreshToolbars();
      }
    });
  }

  var guideDragging = false;
  function dragGuard() {
    return guideDragging;
  }

  var copyRowButton = {
    name: "copyrow",
    icon: "copy",
    tooltip: "複製整列",
    isDisabled: function (editor) {
      return !rowsForCopy(editor, false);
    },
    exec: function (editor) {
      copyRows(editor, false);
    }
  };
  var pasteRowButton = {
    name: "pasterow",
    icon: "paste",
    tooltip: "貼上整列",
    isDisabled: function () {
      return !window.__brickRowClipboard;
    },
    exec: function (editor) {
      pasteCopiedRow(editor);
    }
  };

  (function installRowPopup() {
    try {
      var popup = J.defaultOptions && J.defaultOptions.popup;
      if (!popup || !popup.cells || typeof popup.cells.push !== "function" || typeof popup.cells.some !== "function") {
        return;
      }
      var exists = popup.cells.some(function (item) {
        return item && item.name === "copyrow";
      });
      if (!exists) {
        popup.cells.push("\n", copyRowButton, pasteRowButton);
      }
    } catch (err) {
      console.error("表格整列按鈕未掛上", err);
    }
  })();

  var SITE_ROOT = basePath + "../../";
  var BODY_CLASS = "tx01";
  var IFRAME_CSS = [
    "css/reset.css",
    "css/bs-iconSite.css",
    "css/bs-site.css",
    "css/style.css",
    "css/fonts.css"
  ].map(function (path) {
    return SITE_ROOT + path + "?ver=" + encodeURIComponent(CSS_VER);
  });

  var config = {
    language: "zh_tw",
    iframe: true,
    // 不設 sandbox。allow-same-origin 會擋住 document.write；再加上 allow-scripts 時，
    // 同源腳本可以拿掉 sandbox，瀏覽器會警告且限制無效。內容腳本仍由上方 DENY_TAGS 清掉。
    iframeSandbox: null,
    iframeCSSLinks: IFRAME_CSS,
    editorClassName: BODY_CLASS,
    iframeStyle:
      "html{margin:0;padding:0;min-height:100%;}" +
      "html,body{background:#fff !important;}" +
      "body{display:block !important;box-sizing:border-box;padding:1rem !important;margin:0;position:relative;z-index:2;user-select:auto;overflow:auto;outline:none;}" +
      "th,td{-webkit-user-select:text;user-select:text;}" +
      ".jodit_disabled{-webkit-user-select:none;user-select:none;}" +
      TABLE_GRID_CSS +
      (window.JODIT_STYLE_CSS || ""),
    minHeight: 400,
    height: "auto",
    toolbarAdaptive: false,
    toolbarSticky: false,
    // 欄寬、列高改由本檔的把手拖曳。內建直向把手只有 5px 感應、而且線是透明的。
    tableAllowCellResize: false,
    tableAllowCellSelection: true,
    buttons: [
      "source",
      "|",
      "undo",
      "redo",
      "|",
      "paragraph",
      stylesButton,
      "|",
      "font",
      "fontsize",
      "brush",
      "copyformat",
      "|",
      "bold",
      "italic",
      "underline",
      "strikethrough",
      "subscript",
      "superscript",
      "eraser",
      "\n",
      "link",
	  //預設關閉elfinder
      elfinderButton,
      "image",
      "table",
      copyRowButton,
      pasteRowButton,
      videoButton,
      "hr",
      "symbols",
      "|",
      "align",
      "ul",
      "ol",
      "outdent",
      "indent",
      "|",
      "fullsize"
    ].filter(Boolean),
    disablePlugins: [
      "about",
      "ai-assistant",
      "speech-recognize",
      "powered-by-jodit",
      "print",
      "preview"
    ],
    controls: {
      paragraph: {
        list: J.atom({
          p: "段落",
          h2: "標題 2",
          h3: "標題 3",
          blockquote: "引用",
          pre: "預先格式化文字"
        })
      },
      font: {
        command: "fontname",
        tooltip: "字型",
        list: J.atom(FONT_LIST),
        data: {
          cssRule: "font-family",
          normalize: function (value) {
            return String(value || "").toLowerCase().replace(/['"]+/g, "").replace(/\s+/g, "");
          }
        },
        textTemplate: function (editor, value) {
          var text = String(value || "");
          if (FONT_LIST[text]) {
            return FONT_LIST[text];
          }
          return text.split(",")[0].replace(/['"]/g, "").trim() || "預設";
        },
        childTemplate: function (editor, key, value) {
          var family = String(key || "inherit").replace(/"/g, "'");
          return "<span style=\"font-family:" + family + "\">" + value + "</span>";
        },
        value: function (editor) {
          var el = selectionElement(editor);
          var style = el && computedOf(el);
          if (!style) {
            return;
          }
          var family = style.fontFamily || "";
          return matchFontKey(family) || String(family).split(",")[0].replace(/['"]/g, "").trim();
        },
        isChildActive: function (editor, button) {
          var arg = button.control && button.control.args && button.control.args[0];
          if (arg == null || arg === "") {
            return false;
          }
          var el = selectionElement(editor);
          var style = el && computedOf(el);
          if (!style) {
            return false;
          }
          return String(arg) === String(matchFontKey(style.fontFamily || ""));
        },
        update: function (editor, button) {
          var value = button.state && button.state.value;
          var label = value && FONT_LIST[value];
          if (!label) {
            label = String(value || "").split(",")[0].replace(/['"]/g, "").trim() || "預設";
          }
          button.state.text = label;
        }
      },
      fontsize: {
        command: "fontsize",
        tooltip: "字體大小",
        list: J.atom([12, 14, 16, 18, 20, 24, 28, 32]),
        data: {
          cssRule: "font-size",
          normalize: function (value) {
            return String(value).replace(/(px|pt)$/i, "");
          }
        },
        textTemplate: function (editor, value) {
          return String(value).replace(/(px|pt)$/i, "") + "px";
        },
        childTemplate: function (editor, key, value) {
          return value + "px";
        },
        value: function (editor) {
          var el = selectionElement(editor);
          var style = el && computedOf(el);
          if (!style) {
            return;
          }
          var size = parseFloat(style.fontSize);
          if (!size) {
            return;
          }
          return String(Math.round(size));
        },
        isChildActive: function (editor, button) {
          var arg = button.control && button.control.args && button.control.args[0];
          if (arg == null) {
            return false;
          }
          var el = selectionElement(editor);
          var style = el && computedOf(el);
          if (!style) {
            return false;
          }
          return String(Math.round(parseFloat(style.fontSize))) === String(arg).replace(/(px|pt)$/i, "");
        },
        update: function (editor, button) {
          var value = button.state && button.state.value;
          button.state.text = value ? String(value).replace(/(px|pt)$/i, "") + "px" : "";
        }
      },
      copyformat: {
        icon: "copyformat",
        tooltip: "複製格式",
        isActive: function () {
          return !!formatBrush;
        },
        exec: function (editor) {
          if (formatBrush) {
            formatBrush = null;
            if (editor.editor) {
              editor.editor.style.cursor = "";
            }
            refreshToolbars();
            return;
          }
          if (editor.s && editor.s.isCollapsed() && editor.s.hasMarkers) {
            editor.s.restore();
          }
          captureFormat(editor);
        }
      },
      eraser: {
        tooltip: "移除格式"
      }
    },
    defaultFontSizePoints: "px",
    link: {
      openInNewTabCheckbox: true,
      noFollowCheckbox: false
    },
    sourceEditor: "area",
    beautifyHTML: false,
    sourceEditorCDNUrlsJS: [],
    beautifyHTMLCDNUrlsJS: [],
    enableDragAndDropFileToEditor: false,
    uploader: { insertImageAsBase64URI: false },
    askBeforePasteHTML: false,
    askBeforePasteFromWord: false,
    defaultActionOnPaste: "insert_as_html",
    defaultActionOnPasteFromWord: "insert_clear_html",
    events: {
      beforePasteInsert: function (html) {
        if (typeof html === "string") {
          return preSanitize(html);
        }
        if (html && html.nodeType) {
          var box = document.implementation.createHTMLDocument("").body;
          box.appendChild(box.ownerDocument.importNode(html, true));
          return preSanitize(box.innerHTML);
        }
      }
    },
    cleanHTML: {
      replaceOldTags: false,
      removeEmptyElements: false,
      replaceNBSP: false,
      fillEmptyParagraph: false,
      // 空白編輯器仍會留 <p><br></p> 給游標；讀取與存檔時收成空字串
      collapseEmptyValueToEmptyString: true,
      denyTags: DENY_TAGS,
      sanitizer: preSanitize,
      removeEventAttributes: true,
      safeJavaScriptLink: true,
      safeLinksTarget: true,
      sandboxIframesInContent: false
    }
  };

  if (J.defaultOptions && J.defaultOptions.popup) {
    config.popup = J.atom(J.defaultOptions.popup);
  }

  function flushEditors() {
    Object.keys(editors).forEach(function (id) {
      var editor = editors[id];
      if (editor && !editor.isDestructed) {
        editor.updateElementValue();
      }
    });
  }

  function resizeVisibleEditors() {
    Object.keys(editors).forEach(function (id) {
      var editor = editors[id];
      if (!editor || editor.isDestructed || !editor.container) {
        return;
      }
      if (editor.container.offsetParent !== null) {
        editor.events.fire("resize");
      }
    });
  }

  function attachEditor(el, editor) {
    el.dataset.joditReady = "1";
    editor.elfinderId = "e" + ++seq;
    editors[editor.elfinderId] = editor;
    editor.events.on("keyup input paste afterExec", function () {
      editor.updateElementValue();
    });
    editor.events.on("change afterInsertNode", function () {
      if (removeUntrusted(editor.editor)) {
        editor.updateElementValue();
      }
    });
    // 設定裡的 events 回呼，this 是事件物件，沒有 getNativeEditorValue。
    // 切換原始碼會先插入選取標記再讀 HTML，內建收空段落比對不到，清掉標記後又留下 <p><br></p>。
    editor.events.on("beforeGetValueFromEditor", function () {
      if (isEmptyEditorHtml(editor.getNativeEditorValue())) {
        return "";
      }
    });
    editor.events.on("afterSetMode", function () {
      clearEmptySource(editor);
    });
    try {
      bindRowClipboard(editor);
      bindTableResize(editor);
      bindFormatBrush(editor);
    } catch (err) {
      console.error("Jodit 表格工具初始化失敗", err);
    }
    if (!el.id) {
      return editor;
    }
    instances[el.id] = {
      getData: function () {
        return editor.value;
      },
      setData: function (html) {
        editor.value = html == null ? "" : String(html);
      },
      updateElement: function () {
        editor.updateElementValue();
      },
      resize: function () {
        editor.events.fire("resize");
      },
      destroy: function () {
        if (!editor.isDestructed) {
          editor.destruct();
        }
        delete instances[el.id];
        delete editors[editor.elfinderId];
        delete el.dataset.joditReady;
      },
      insertHtml: function (html) {
        editor.s.insertHTML(html);
      },
      mode: "wysiwyg"
    };
    return instances[el.id];
  }

  function initElement(el) {
    if (!el || el.dataset.joditReady === "1") {
      return el && el.id ? instances[el.id] || null : null;
    }
    return attachEditor(el, J.make(el, config));
  }

  window.CKEDITOR = {
    instances: instances,
    replace: function (target) {
      var el = typeof target === "string" ? document.getElementById(target) : target;
      if (!el) {
        return null;
      }
      try {
        return initElement(el);
      } catch (err) {
        console.error("Jodit 初始化失敗：", el.name || el.id, err);
        return null;
      }
    }
  };

  function initAll() {
    document.querySelectorAll("textarea.ckeditor").forEach(function (el) {
      try {
        initElement(el);
      } catch (err) {
        console.error("Jodit 初始化失敗：", el.name || el.id, err);
      }
    });

    if (!window.__joditFormFlush) {
      window.__joditFormFlush = true;
      document.addEventListener("submit", flushEditors, true);
    }

    if (typeof window.view_ans === "function" && !window.view_ans.__joditWrapped) {
      var origView = window.view_ans;
      window.view_ans = function (num) {
        var result = origView.apply(this, arguments);
        window.setTimeout(resizeVisibleEditors, 0);
        return result;
      };
      window.view_ans.__joditWrapped = true;
    }

    if (typeof window.is_show === "function" && !window.is_show.__joditWrapped) {
      var origShow = window.is_show;
      window.is_show = function (type) {
        var result = origShow.apply(this, arguments);
        window.setTimeout(resizeVisibleEditors, 0);
        return result;
      };
      window.is_show.__joditWrapped = true;
    }

    if (typeof window.sbForm === "function" && !window.sbForm.__joditWrapped) {
      var origSubmit = window.sbForm;
      window.sbForm = function () {
        flushEditors();
        return origSubmit.apply(this, arguments);
      };
      window.sbForm.__joditWrapped = true;
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }
})();
