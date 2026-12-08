/**
 * 後台圖庫（對應 manage/elfinder.ashx）。
 * 版面沿用 elFinder 工具列區塊與圖示檢視，不載入 elfinder.min.js。
 * 只讀取已知欄位，不用外部屬性名稱寫入物件。
 */
(function (window) {
  "use strict";

  var API = "./elfinder.php";

  var TOOLBAR = [
    [
      { cmd: "back", icon: "back", title: "上一頁" },
      { cmd: "forward", icon: "forward", title: "下一頁" }
    ],
    [
      { cmd: "home", icon: "home", title: "根目錄" },
      { cmd: "up", icon: "up", title: "上一層" }
    ],
    [
      { cmd: "reload", icon: "reload", title: "重新整理" }
    ],
    [
      { cmd: "mkdir", icon: "mkdir", title: "新增資料夾" },
      { cmd: "upload", icon: "upload", title: "上傳" }
    ],
    [
      { cmd: "open", icon: "open", title: "開啟" },
      { cmd: "download", icon: "download", title: "下載" }
    ],
    [
      { cmd: "copy", icon: "copy", title: "複製" },
      { cmd: "cut", icon: "cut", title: "剪下" },
      { cmd: "paste", icon: "paste", title: "貼上" }
    ],
    [
      { cmd: "rename", icon: "rename", title: "重新命名" },
      { cmd: "duplicate", icon: "duplicate", title: "再製" }
    ],
    [
      { cmd: "rm", icon: "rm", title: "刪除" }
    ],
    [
      { cmd: "getfile", icon: "getfile", title: "插入編輯器" }
    ],
    [
      { cmd: "info", icon: "info", title: "詳細資訊" }
    ],
    [
      { cmd: "quicklook", icon: "quicklook", title: "預覽" }
    ],
    [
      { cmd: "view", icon: "view", title: "圖示大小" },
      { cmd: "sort", icon: "sort", title: "排序" }
    ]
  ];

  function textOf(value) {
    return value == null ? "" : String(value);
  }

  function readItem(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    var mime = textOf(raw.mime);
    return {
      name: textOf(raw.name),
      hash: textOf(raw.hash),
      phash: raw.phash == null ? "" : textOf(raw.phash),
      mime: mime,
      size: Number(raw.size) || 0,
      ts: Number(raw.ts) || 0,
      url: typeof raw.url === "string" ? raw.url : "",
      tmb: typeof raw.tmb === "string" ? raw.tmb : "",
      isDir: mime === "directory"
    };
  }

  function messageOf(data) {
    if (!data) {
      return "沒有回應";
    }
    if (typeof data.error === "string") {
      return data.error;
    }
    if (Object.prototype.toString.call(data.error) === "[object Array]") {
      return data.error.join(" ");
    }
    if (Object.prototype.toString.call(data.warning) === "[object Array]" && data.warning.length) {
      return data.warning.join(" ");
    }
    return "";
  }

  function formatSize(size) {
    if (!size) {
      return "";
    }
    if (size < 1024) {
      return size + " B";
    }
    if (size < 1024 * 1024) {
      return (size / 1024).toFixed(1) + " KB";
    }
    return (size / (1024 * 1024)).toFixed(1) + " MB";
  }

  function formatTime(ts) {
    if (!ts) {
      return "";
    }
    var date = new Date(ts * 1000);
    if (isNaN(date.getTime())) {
      return "";
    }
    function pad(n) {
      return n < 10 ? "0" + n : String(n);
    }
    return date.getFullYear() + "/" + pad(date.getMonth() + 1) + "/" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
  }

  function safeUrl(url) {
    if (!url || url.indexOf("\\") !== -1 || url.indexOf("//") === 0) {
      return "";
    }
    if (url.charAt(0) === "/" || url.indexOf("https://") === 0 || url.indexOf("http://") === 0) {
      return url;
    }
    return "";
  }

  function safeThumb(url) {
    if (!url || url.indexOf("\\") !== -1 || url.indexOf("..") !== -1 || url.indexOf("//") !== -1) {
      return "";
    }
    if (url.indexOf("elfinder.php?cmd=tmb&target=") !== 0) {
      return "";
    }
    return url;
  }

  function imagePreview(item) {
    if (!item || item.isDir || item.mime.indexOf("image/") !== 0) {
      return "";
    }
    return safeUrl(item.url) || safeThumb(item.tmb);
  }

  function FileManager(root, options) {
    this.root = root;
    this.onPick = options.onPick || function () {};
    this.onStatus = options.onStatus || function () {};
    this.cwd = null;
    this.items = [];
    this.selectedHash = "";
    this.filterText = "";
    this.history = [];
    this.historyIndex = -1;
    this.clip = null;
    this.sortDesc = false;
    this.largeIcons = false;
    this.buttons = {};
    this.dirMap = {};
    this.rootHash = "";
    this.trashHash = "";
    this.build();
    this.open("");
  }

  FileManager.prototype.build = function () {
    var self = this;
    this.root.textContent = "";
    this.root.className = "elfinder elfinder-ltr ui-helper-reset ui-widget ui-widget-content ui-corner-all";

    this.toolbar = document.createElement("div");
    this.toolbar.className = "elfinder-toolbar ui-helper-clearfix ui-widget-header ui-corner-top";

    this.fileInput = document.createElement("input");
    this.fileInput.type = "file";
    this.fileInput.multiple = true;
    this.fileInput.accept = ".jpg,.jpeg,.png,.gif,.webp,.svg,.bmp,.txt,.md";
    this.fileInput.className = "fm-file";
    this.fileInput.addEventListener("change", function () {
      self.upload(self.fileInput.files);
      self.fileInput.value = "";
    });

    for (var g = 0; g < TOOLBAR.length; g++) {
      var set = document.createElement("div");
      set.className = "ui-widget-content ui-corner-all elfinder-buttonset";
      var group = TOOLBAR[g];
      for (var i = 0; i < group.length; i++) {
        set.appendChild(this.makeButton(group[i]));
      }
      this.toolbar.appendChild(set);
    }

    var searchSet = document.createElement("div");
    searchSet.className = "elfinder-button-search";
    this.filterInput = document.createElement("input");
    this.filterInput.type = "search";
    this.filterInput.placeholder = "搜尋";
    this.filterInput.addEventListener("input", function () {
      self.filterText = self.filterInput.value || "";
      self.render();
    });
    searchSet.appendChild(this.filterInput);
    this.toolbar.appendChild(searchSet);
    this.toolbar.appendChild(this.fileInput);

    this.workzone = document.createElement("div");
    this.workzone.className = "elfinder-workzone";

    this.navbar = document.createElement("div");
    this.navbar.className = "elfinder-navbar elfinder-tree ui-state-default";

    this.cwdWrap = document.createElement("div");
    this.cwdWrap.className = "elfinder-cwd-wrapper";

    this.cwdEl = document.createElement("div");
    this.cwdEl.className = "elfinder-cwd elfinder-cwd-view-icons";

    this.cwdWrap.appendChild(this.cwdEl);
    this.workzone.appendChild(this.navbar);
    this.workzone.appendChild(this.cwdWrap);

    this.statusbar = document.createElement("div");
    this.statusbar.className = "elfinder-statusbar ui-widget-header ui-corner-bottom";
    this.pathEl = document.createElement("div");
    this.pathEl.className = "elfinder-path";
    this.pathCwd = document.createElement("span");
    this.pathCwd.className = "elfinder-path-cwd";
    this.pathEl.appendChild(this.pathCwd);
    this.statEl = document.createElement("div");
    this.statEl.className = "elfinder-stat-size";
    this.statusbar.appendChild(this.pathEl);
    this.statusbar.appendChild(this.statEl);

    this.root.appendChild(this.toolbar);
    this.root.appendChild(this.workzone);
    this.root.appendChild(this.statusbar);
    this.layout();
    window.addEventListener("resize", function () {
      self.layout();
    });
  };

  FileManager.prototype.layout = function () {
    var zoneH = this.root.clientHeight - this.toolbar.offsetHeight - this.statusbar.offsetHeight;
    if (zoneH < 120) {
      zoneH = 120;
    }
    this.workzone.style.height = zoneH + "px";
    this.navbar.style.height = zoneH + "px";
    this.cwdWrap.style.height = zoneH + "px";
  };

  FileManager.prototype.makeButton = function (spec) {
    var self = this;
    var button = document.createElement("div");
    button.className = "ui-state-default elfinder-button ui-state-disabled";
    button.title = spec.title;
    var icon = document.createElement("span");
    icon.className = "elfinder-button-icon elfinder-button-icon-" + spec.icon;
    button.appendChild(icon);
    button.addEventListener("mouseenter", function () {
      if (button.className.indexOf("ui-state-disabled") === -1) {
        button.className += " ui-state-hover";
      }
    });
    button.addEventListener("mouseleave", function () {
      button.className = button.className.replace(" ui-state-hover", "");
    });
    button.addEventListener("click", function () {
      if (button.className.indexOf("ui-state-disabled") !== -1) {
        return;
      }
      self.run(spec.cmd);
    });
    this.buttons[spec.cmd] = button;
    return button;
  };

  FileManager.prototype.enable = function (cmd, on) {
    var button = this.buttons[cmd];
    if (!button) {
      return;
    }
    if (on) {
      button.className = button.className.replace(" ui-state-disabled", "").replace("ui-state-disabled", "");
    } else if (button.className.indexOf("ui-state-disabled") === -1) {
      button.className += " ui-state-disabled";
    }
  };

  FileManager.prototype.syncButtons = function () {
    var item = this.selected();
    var hasCwd = !!(this.cwd && this.cwd.hash);
    this.enable("back", this.historyIndex > 0);
    this.enable("forward", this.historyIndex >= 0 && this.historyIndex < this.history.length - 1);
    this.enable("home", hasCwd && !!this.cwd.phash);
    this.enable("up", hasCwd && !!this.cwd.phash);
    this.enable("reload", hasCwd);
    this.enable("mkdir", hasCwd);
    this.enable("upload", hasCwd);
    this.enable("open", !!item);
    this.enable("download", !!(item && !item.isDir && safeUrl(item.url)));
    this.enable("copy", !!item);
    this.enable("cut", !!item);
    this.enable("paste", !!(this.clip && this.clip.hashes && this.clip.hashes.length && hasCwd));
    this.enable("rename", !!item);
    this.enable("duplicate", !!item);
    this.enable("rm", !!item);
    this.enable("getfile", !!(item && !item.isDir));
    this.enable("info", !!item);
    this.enable("quicklook", !!(item && !item.isDir && safeUrl(item.url)));
    this.enable("view", true);
    this.enable("sort", true);
  };

  FileManager.prototype.run = function (cmd) {
    var item = this.selected();
    if (cmd === "back") {
      this.historyIndex -= 1;
      this.open(this.history[this.historyIndex] || "", true);
    } else if (cmd === "forward") {
      this.historyIndex += 1;
      this.open(this.history[this.historyIndex] || "", true);
    } else if (cmd === "home") {
      this.open("");
    } else if (cmd === "up") {
      this.goUp();
    } else if (cmd === "reload") {
      this.reload();
    } else if (cmd === "mkdir") {
      this.mkdir();
    } else if (cmd === "upload") {
      this.fileInput.click();
    } else if (cmd === "open") {
      if (item && item.isDir) {
        this.open(item.hash);
      } else {
        this.pick();
      }
    } else if (cmd === "download") {
      this.download();
    } else if (cmd === "copy" || cmd === "cut") {
      if (item) {
        this.clip = { cut: cmd === "cut", hashes: [item.hash] };
        this.onStatus(true, cmd === "cut" ? "已剪下" : "已複製");
        this.syncButtons();
      }
    } else if (cmd === "paste") {
      this.paste();
    } else if (cmd === "rename") {
      this.rename();
    } else if (cmd === "duplicate") {
      this.duplicate();
    } else if (cmd === "rm") {
      this.remove();
    } else if (cmd === "getfile") {
      this.pick();
    } else if (cmd === "info") {
      this.info();
    } else if (cmd === "quicklook") {
      this.quicklook();
    } else if (cmd === "view") {
      this.largeIcons = !this.largeIcons;
      this.render();
    } else if (cmd === "sort") {
      this.sortDesc = !this.sortDesc;
      this.render();
    }
  };

  FileManager.prototype.post = function (cmd, fields, files) {
    var body = new FormData();
    body.append("cmd", cmd);
    if (fields) {
      if (fields.target) {
        body.append("target", fields.target);
      }
      if (fields.name) {
        body.append("name", fields.name);
      }
      if (fields.dst) {
        body.append("dst", fields.dst);
      }
      if (fields.cut) {
        body.append("cut", fields.cut);
      }
      if (fields.targets) {
        for (var i = 0; i < fields.targets.length; i++) {
          body.append("targets[]", fields.targets[i]);
        }
      }
    }
    if (files) {
      for (var n = 0; n < files.length; n++) {
        body.append("upload[]", files[n], files[n].name);
      }
    }
    return fetch(API, {
      method: "POST",
      body: body,
      credentials: "same-origin"
    }).then(function (res) {
      return res.text().then(function (text) {
        return JSON.parse(text);
      });
    });
  };

  FileManager.prototype.remember = function (hash) {
    if (this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }
    var key = hash || "";
    if (this.history[this.history.length - 1] !== key) {
      this.history.push(key);
      this.historyIndex = this.history.length - 1;
    }
  };

  FileManager.prototype.open = function (hash, fromHistory) {
    var self = this;
    this.onStatus(true, "載入中…");
    var fields = hash ? { target: hash } : null;
    this.post("open", fields).then(function (data) {
      var err = messageOf(data);
      if (err && (!data || !data.cwd)) {
        self.onStatus(false, err);
        self.syncButtons();
        return;
      }
      if (!fromHistory) {
        self.remember(hash || "");
      }
      self.cwd = readItem(data.cwd);
      self.rememberDirs(data.files, self.cwd);
      self.items = [];
      var files = data && data.files;
      if (Object.prototype.toString.call(files) === "[object Array]") {
        for (var i = 0; i < files.length; i++) {
          var item = readItem(files[i]);
          if (!item || !item.hash || !self.cwd || item.hash === self.cwd.hash) {
            continue;
          }
          if (!self.cwd.hash || item.phash !== self.cwd.hash) {
            continue;
          }
          self.items.push(item);
        }
      }
      self.selectedHash = "";
      self.render();
      self.onStatus(true, err || "已就緒");
    }).catch(function () {
      self.onStatus(false, "無法連線到檔案服務");
      self.syncButtons();
    });
  };

  FileManager.prototype.reload = function () {
    this.open(this.cwd && this.cwd.hash ? this.cwd.hash : "", true);
  };

  FileManager.prototype.goUp = function () {
    if (this.cwd && this.cwd.phash) {
      this.open(this.cwd.phash);
    }
  };

  FileManager.prototype.selected = function () {
    for (var i = 0; i < this.items.length; i++) {
      if (this.items[i].hash === this.selectedHash) {
        return this.items[i];
      }
    }
    return null;
  };

  FileManager.prototype.mkdir = function () {
    var self = this;
    if (!this.cwd) {
      return;
    }
    var name = window.prompt("資料夾名稱", "New Folder");
    if (!name) {
      return;
    }
    this.post("mkdir", { target: this.cwd.hash, name: name }).then(function (data) {
      var err = messageOf(data);
      if (err && (!data || !data.added)) {
        self.onStatus(false, err);
        return;
      }
      self.reload();
    }).catch(function () {
      self.onStatus(false, "新增資料夾失敗");
    });
  };

  FileManager.prototype.upload = function (fileList) {
    var self = this;
    if (!this.cwd || !fileList || !fileList.length) {
      return;
    }
    this.onStatus(true, "上傳中…");
    this.post("upload", { target: this.cwd.hash }, fileList).then(function (data) {
      var err = messageOf(data);
      if (data && data.added && data.added.length) {
        self.onStatus(true, err || "上傳完成");
        self.reload();
        return;
      }
      self.onStatus(false, err || "沒有檔案被上傳");
    }).catch(function () {
      self.onStatus(false, "上傳失敗");
    });
  };

  FileManager.prototype.rename = function () {
    var self = this;
    var item = this.selected();
    if (!item) {
      this.onStatus(false, "請先選擇項目");
      return;
    }
    var name = window.prompt("新名稱", item.name);
    if (!name || name === item.name) {
      return;
    }
    this.post("rename", { target: item.hash, name: name }).then(function (data) {
      var err = messageOf(data);
      if (err && (!data || !data.added)) {
        self.onStatus(false, err);
        return;
      }
      self.reload();
    }).catch(function () {
      self.onStatus(false, "重新命名失敗");
    });
  };

  FileManager.prototype.remove = function () {
    var self = this;
    var item = this.selected();
    if (!item) {
      this.onStatus(false, "請先選擇項目");
      return;
    }
    if (!window.confirm("確定刪除「" + item.name + "」？")) {
      return;
    }
    this.post("rm", { targets: [item.hash] }).then(function (data) {
      var err = messageOf(data);
      if (err) {
        self.onStatus(false, err);
      }
      self.reload();
    }).catch(function () {
      self.onStatus(false, "刪除失敗");
    });
  };

  FileManager.prototype.duplicate = function () {
    var self = this;
    var item = this.selected();
    if (!item) {
      return;
    }
    this.post("duplicate", { targets: [item.hash] }).then(function (data) {
      var err = messageOf(data);
      if (err && (!data || !data.added)) {
        self.onStatus(false, err);
        return;
      }
      self.reload();
    }).catch(function () {
      self.onStatus(false, "再製失敗");
    });
  };

  FileManager.prototype.paste = function () {
    var self = this;
    if (!this.clip || !this.cwd) {
      return;
    }
    this.post("paste", {
      dst: this.cwd.hash,
      targets: this.clip.hashes,
      cut: this.clip.cut ? "1" : "0"
    }).then(function (data) {
      var err = messageOf(data);
      if (err && (!data || !data.added)) {
        self.onStatus(false, err);
        return;
      }
      if (self.clip.cut) {
        self.clip = null;
      }
      self.reload();
    }).catch(function () {
      self.onStatus(false, "貼上失敗");
    });
  };

  FileManager.prototype.download = function () {
    var item = this.selected();
    var url = item ? safeUrl(item.url) : "";
    if (!url) {
      this.onStatus(false, "請選擇檔案");
      return;
    }
    var link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener";
    link.click();
  };

  FileManager.prototype.info = function () {
    var item = this.selected();
    if (!item) {
      return;
    }
    var lines = [item.name, item.isDir ? "資料夾" : (formatSize(item.size) || "檔案")];
    if (!item.isDir && item.ts) {
      lines.push(formatTime(item.ts));
    }
    window.alert(lines.join("\n"));
  };

  FileManager.prototype.quicklook = function () {
    var item = this.selected();
    var url = imagePreview(item);
    if (!url) {
      return;
    }
    window.open(url, "elfinderPreview");
  };

  FileManager.prototype.pick = function () {
    var item = this.selected();
    if (!item || item.isDir) {
      this.onStatus(false, "請選擇檔案");
      return;
    }
    var url = safeUrl(item.url);
    if (!url) {
      this.onStatus(false, "未取得檔案 URL");
      return;
    }
    this.onPick({ name: item.name, url: url, mime: item.mime });
  };

  FileManager.prototype.visibleItems = function () {
    var keyword = (this.filterText || "").toLowerCase();
    var rows = [];
    for (var i = 0; i < this.items.length; i++) {
      var item = this.items[i];
      if (keyword && item.name.toLowerCase().indexOf(keyword) === -1) {
        continue;
      }
      rows.push(item);
    }
    var desc = this.sortDesc;
    rows.sort(function (a, b) {
      if (a.isDir !== b.isDir) {
        return a.isDir ? -1 : 1;
      }
      var order = a.name.localeCompare(b.name, "zh-Hant");
      return desc ? -order : order;
    });
    return rows;
  };

  FileManager.prototype.render = function () {
    var self = this;
    var rows = this.visibleItems();
    this.pathCwd.textContent = this.cwd && this.cwd.name ? this.cwd.name : "files";
    if (this.largeIcons) {
      this.cwdEl.className = "elfinder-cwd elfinder-cwd-view-icons elfinder-cwd-size1";
    } else {
      this.cwdEl.className = "elfinder-cwd elfinder-cwd-view-icons";
    }
    this.navbar.textContent = "";
    this.cwdEl.textContent = "";
    this.renderNav();

    if (!rows.length) {
      var empty = document.createElement("div");
      empty.className = "fm-empty";
      empty.textContent = "此資料夾沒有符合的項目";
      this.cwdEl.appendChild(empty);
    } else {
      for (var n = 0; n < rows.length; n++) {
        this.cwdEl.appendChild(this.icon(rows[n]));
      }
    }
    this.syncButtons();
  };

  FileManager.prototype.rememberDirs = function (files, cwd) {
    var parentHash = cwd && cwd.hash ? cwd.hash : "";
    if (parentHash) {
      var known = Object.keys(this.dirMap);
      for (var k = 0; k < known.length; k++) {
        var old = this.dirMap[known[k]];
        if (!old || old.phash !== parentHash) {
          continue;
        }
        if (old.hash === this.rootHash || old.hash === this.trashHash) {
          continue;
        }
        delete this.dirMap[old.hash];
      }
    }
    var list = [];
    if (Object.prototype.toString.call(files) === "[object Array]") {
      for (var i = 0; i < files.length; i++) {
        var item = readItem(files[i]);
        if (item && item.isDir && item.hash) {
          list.push(item);
        }
      }
    }
    if (cwd && cwd.isDir && cwd.hash) {
      list.push(cwd);
    }
    for (var n = 0; n < list.length; n++) {
      var dir = list[n];
      this.dirMap[dir.hash] = dir;
      if (!dir.phash) {
        if (dir.hash.indexOf("t1_") === 0) {
          this.trashHash = dir.hash;
        } else {
          this.rootHash = dir.hash;
        }
      }
    }
  };

  FileManager.prototype.childDirs = function (parentHash) {
    var rows = [];
    var hashes = Object.keys(this.dirMap);
    for (var i = 0; i < hashes.length; i++) {
      var item = this.dirMap[hashes[i]];
      if (!item || !item.isDir || item.phash !== parentHash) {
        continue;
      }
      if (item.hash === this.rootHash || item.hash === this.trashHash) {
        continue;
      }
      rows.push(item);
    }
    rows.sort(function (a, b) {
      return a.name.localeCompare(b.name, "zh-Hant");
    });
    return rows;
  };

  FileManager.prototype.isOnPath = function (hash) {
    var current = this.cwd ? this.cwd.hash : "";
    var guard = 0;
    while (current && guard < 40) {
      if (current === hash) {
        return true;
      }
      var node = this.dirMap[current];
      current = node ? node.phash : "";
      guard += 1;
    }
    return false;
  };

  FileManager.prototype.renderNav = function () {
    if (!this.cwd) {
      return;
    }
    if (this.rootHash) {
      this.renderBranch(this.rootHash, 0, {});
    }
    if (this.trashHash) {
      this.renderBranch(this.trashHash, 0, {});
    }
  };

  FileManager.prototype.renderBranch = function (hash, depth, seen) {
    if (!hash || seen[hash] || depth > 30) {
      return;
    }
    var item = this.dirMap[hash];
    if (!item) {
      return;
    }
    seen[hash] = true;
    var active = !!(this.cwd && this.cwd.hash === hash);
    this.navbar.appendChild(this.navItem(item, active, depth));
    var expand = hash === this.rootHash || this.isOnPath(hash);
    if (!expand) {
      return;
    }
    var children = this.childDirs(hash);
    for (var i = 0; i < children.length; i++) {
      this.renderBranch(children[i].hash, depth + 1, seen);
    }
  };

  FileManager.prototype.navItem = function (item, active, depth) {
    var self = this;
    var row = document.createElement("div");
    var rootClass = "";
    if (!item.phash) {
      rootClass = item.hash === this.trashHash
        ? " elfinder-navbar-root elfinder-navbar-root-trash"
        : " elfinder-navbar-root elfinder-navbar-root-local";
    }
    row.className = "elfinder-navbar-dir" + rootClass + (active ? " ui-state-active" : "");
    row.style.paddingLeft = (35 + depth * 16) + "px";
    var icon = document.createElement("span");
    icon.className = "elfinder-navbar-icon";
    icon.style.left = (14 + depth * 16) + "px";
    var label = document.createElement("span");
    label.textContent = item.name;
    row.appendChild(icon);
    row.appendChild(label);
    row.addEventListener("click", function () {
      if (active) {
        return;
      }
      self.open(item.hash || "");
    });
    return row;
  };

  FileManager.prototype.icon = function (item) {
    var self = this;
    var file = document.createElement("div");
    file.className = "elfinder-cwd-file";
    var wrap = document.createElement("div");
    wrap.className = "elfinder-cwd-file-wrapper";
    var icon = document.createElement("div");
    var iconClass = "elfinder-cwd-icon " + (item.isDir ? "elfinder-cwd-icon-directory" : "elfinder-cwd-icon-image");
    var preview = imagePreview(item);
    if (preview) {
      icon.className = iconClass + " elfinder-cwd-bgurl";
      icon.style.backgroundImage = "url(\"" + preview.replace(/"/g, "") + "\")";
    } else {
      icon.className = iconClass;
    }
    var filename = document.createElement("div");
    filename.className = "elfinder-cwd-filename" + (item.hash === this.selectedHash ? " ui-state-active" : "");
    filename.textContent = item.name;
    wrap.appendChild(icon);
    file.appendChild(wrap);
    file.appendChild(filename);
    file.title = item.name;
    file.addEventListener("click", function () {
      self.selectedHash = item.hash;
      self.markSelected();
      self.syncButtons();
    });
    file.addEventListener("dblclick", function () {
      self.selectedHash = item.hash;
      if (item.isDir) {
        self.open(item.hash);
      } else {
        self.pick();
      }
    });
    file.setAttribute("data-hash", item.hash);
    return file;
  };

  FileManager.prototype.markSelected = function () {
    var nodes = this.cwdEl.querySelectorAll(".elfinder-cwd-file");
    for (var i = 0; i < nodes.length; i++) {
      var name = nodes[i].querySelector(".elfinder-cwd-filename");
      if (!name) {
        continue;
      }
      var on = nodes[i].getAttribute("data-hash") === this.selectedHash;
      if (on) {
        if (name.className.indexOf("ui-state-active") === -1) {
          name.className += " ui-state-active";
        }
      } else {
        name.className = name.className.replace(" ui-state-active", "");
      }
    }
  };

  window.FileManager = FileManager;
})(window);
