use serde::{Deserialize, Serialize};
use std::fs;
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use tauri::{Emitter, Manager};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const DATA_FILE_NAME: &str = "anime_tracker_data.json";
const NETWORK_CFG_NAME: &str = "network_config.json";
const CACHE_CFG_NAME: &str = "cache_config.json";
const STORAGE_CFG_NAME: &str = "storage_dir.txt";
const ASMR_DIR_CFG_NAME: &str = "asmr_download_dir.txt";
const PENDING_CACHE_CLEAN_FILE: &str = ".pending_webview_clean";
const PORTABLE_FOLDER_NAME: &str = "AnimeTrackerData";
#[allow(dead_code)]
const APP_IDENTIFIER: &str = "com.animetracker.pro";
static IS_RESTARTING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn contained_fullscreen_script(only_subframes: bool) -> String {
    let template = r#"
(function() {
  if (window.__atpContainedFsInstalled) return;
  window.__atpContainedFsInstalled = true;
  var ONLY_SUBFRAMES = __ONLY_SUBFRAMES__;
  if (ONLY_SUBFRAMES && window === window.top) return;

  var fsEl = null;

  function ensureStyle() {
    if (document.getElementById('__atp_vp_fs_style')) return;
    var st = document.createElement('style');
    st.id = '__atp_vp_fs_style';
    st.textContent =
      '[data-atp-vp-fs="1"]{position:fixed!important;inset:0!important;top:0!important;left:0!important;right:0!important;bottom:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;min-width:100vw!important;min-height:100vh!important;margin:0!important;transform:none!important;z-index:2147483647!important;background:#000!important;object-fit:contain!important;}' +
      '[data-atp-vp-fs-ancestor="1"]{transform:none!important;filter:none!important;perspective:none!important;clip-path:none!important;contain:none!important;overflow:visible!important;z-index:2147483646!important;}' +
      'html[data-atp-vp-fs-lock="1"],body[data-atp-vp-fs-lock="1"]{overflow:hidden!important;}';
    (document.head || document.documentElement).appendChild(st);
  }

  function clearAttrs() {
    var cur = document.querySelectorAll('[data-atp-vp-fs="1"]');
    for (var i = 0; i < cur.length; i++) cur[i].removeAttribute('data-atp-vp-fs');
    var anc = document.querySelectorAll('[data-atp-vp-fs-ancestor="1"]');
    for (var j = 0; j < anc.length; j++) anc[j].removeAttribute('data-atp-vp-fs-ancestor');
    if (document.documentElement) document.documentElement.removeAttribute('data-atp-vp-fs-lock');
    if (document.body) document.body.removeAttribute('data-atp-vp-fs-lock');
  }

  function emitFsChange(target) {
    try {
      var ev1 = new Event('fullscreenchange', { bubbles: true });
      var ev2 = new Event('webkitfullscreenchange', { bubbles: true });
      document.dispatchEvent(ev1);
      document.dispatchEvent(ev2);
      if (target && target !== document) {
        target.dispatchEvent(new Event('fullscreenchange', { bubbles: true }));
        target.dispatchEvent(new Event('webkitfullscreenchange', { bubbles: true }));
      }
    } catch (_) {}
  }

  function enterContained(el, fromChild) {
    if (!el || !(el instanceof Element)) el = document.documentElement;
    ensureStyle();
    clearAttrs();
    fsEl = el;
    el.setAttribute('data-atp-vp-fs', '1');
    var p = el.parentElement;
    while (p && p !== document.documentElement) {
      p.setAttribute('data-atp-vp-fs-ancestor', '1');
      p = p.parentElement;
    }
    if (document.documentElement) document.documentElement.setAttribute('data-atp-vp-fs-lock', '1');
    if (document.body) document.body.setAttribute('data-atp-vp-fs-lock', '1');

    if (!ONLY_SUBFRAMES && !fromChild && window !== window.top && window.parent) {
      try {
        window.parent.postMessage({ __atpVpFs: 'enter' }, '*');
      } catch (_) {}
    } else if (!ONLY_SUBFRAMES && window !== window.top && window.parent) {
      try {
        window.parent.postMessage({ __atpVpFs: 'enter' }, '*');
      } catch (_) {}
    }
    emitFsChange(el);
    return Promise.resolve();
  }

  function exitContained(fromChild) {
    var prev = fsEl;
    fsEl = null;
    clearAttrs();
    if (!ONLY_SUBFRAMES && window !== window.top && window.parent) {
      try {
        window.parent.postMessage({ __atpVpFs: 'exit' }, '*');
      } catch (_) {}
    }
    if (!fromChild && prev && prev.tagName === 'IFRAME' && prev.contentWindow) {
      try {
        prev.contentWindow.postMessage({ __atpVpFs: 'exitFromParent' }, '*');
      } catch (_) {}
    }
    emitFsChange(prev || document);
    return Promise.resolve();
  }

  function getActiveFs() {
    return fsEl && fsEl.isConnected ? fsEl : null;
  }

  try {
    ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen', 'mozRequestFullScreen', 'msRequestFullscreen'].forEach(function(fn) {
      Element.prototype[fn] = function() {
        return enterContained(this, false);
      };
    });
    if (typeof HTMLVideoElement !== 'undefined') {
      HTMLVideoElement.prototype.webkitEnterFullscreen = function() {
        return enterContained(this, false);
      };
      HTMLVideoElement.prototype.webkitExitFullscreen = function() {
        return exitContained(false);
      };
    }
    ['exitFullscreen', 'webkitExitFullscreen', 'webkitCancelFullScreen', 'mozCancelFullScreen', 'msExitFullscreen'].forEach(function(fn) {
      Document.prototype[fn] = function() {
        return exitContained(false);
      };
    });
    ['fullscreenElement', 'webkitFullscreenElement', 'mozFullScreenElement', 'msFullscreenElement'].forEach(function(prop) {
      Object.defineProperty(Document.prototype, prop, {
        configurable: true,
        get: function() { return getActiveFs(); }
      });
    });
    ['fullscreen', 'webkitIsFullScreen', 'mozFullScreen'].forEach(function(prop) {
      Object.defineProperty(Document.prototype, prop, {
        configurable: true,
        get: function() { return Boolean(getActiveFs()); }
      });
    });
    ['fullscreenEnabled', 'webkitFullscreenEnabled', 'mozFullScreenEnabled', 'msFullscreenEnabled'].forEach(function(prop) {
      Object.defineProperty(Document.prototype, prop, {
        configurable: true,
        get: function() { return true; }
      });
    });
  } catch (_) {}

  window.addEventListener('message', function(e) {
    if (!e || !e.data || !e.data.__atpVpFs) return;
    if (e.data.__atpVpFs === 'enter' && !ONLY_SUBFRAMES) {
      var frames = document.querySelectorAll('iframe');
      for (var i = 0; i < frames.length; i++) {
        if (frames[i].contentWindow === e.source) {
          enterContained(frames[i], true);
          break;
        }
      }
    } else if (e.data.__atpVpFs === 'exit' && !ONLY_SUBFRAMES) {
      if (getActiveFs() && getActiveFs().tagName === 'IFRAME') {
        exitContained(true);
      }
    } else if (e.data.__atpVpFs === 'exitFromParent') {
      if (getActiveFs()) exitContained(false);
    }
  });

  window.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && getActiveFs()) {
      e.preventDefault();
      e.stopPropagation();
      exitContained(false);
    }
  }, true);

  // Stay in current window: intercept window.open and target="_blank" play clicks
  if (!window.__atpStayInWinInstalled) {
    window.__atpStayInWinInstalled = true;
    var navToUrl = function(rawUrl) {
      if (!rawUrl) return;
      try {
        var abs = new URL(String(rawUrl), location.href).href;
        if (/^https?:\/\//i.test(abs)) {
          try {
            (window.top || window).location.assign(abs);
          } catch (_) {
            location.assign(abs);
          }
        }
      } catch (_) {}
    };
    var makeFakeWin = function() {
      var fw = {
        closed: false,
        focus: function() {},
        close: function() {},
        document: { open: function() {}, write: function() {}, writeln: function() {}, close: function() {} }
      };
      var locObj = {
        set href(v) { navToUrl(v); },
        get href() { return location.href; },
        assign: navToUrl,
        replace: navToUrl
      };
      try {
        Object.defineProperty(fw, 'location', {
          configurable: true,
          get: function() { return locObj; },
          set: function(v) { navToUrl(v); }
        });
      } catch (_) {
        fw.location = locObj;
      }
      return fw;
    };
    try {
      window.open = function(url) {
        var s = url ? String(url).trim() : '';
        if (s && s.toLowerCase() !== 'about:blank') {
          navToUrl(s);
          return window;
        }
        return makeFakeWin();
      };
    } catch (_) {}

    var resolveBaseTarget = function() {
      var b = document.querySelector('base[target]');
      return b ? (b.getAttribute('target') || '').trim().toLowerCase() : '';
    };

    document.addEventListener('click', function(e) {
      var rawTarget = (e.composedPath && e.composedPath()[0]) || e.target;
      if (!rawTarget || !rawTarget.closest) return;
      var anchor = rawTarget.closest('a');
      if (!anchor) return;
      var tgt = (anchor.getAttribute('target') || resolveBaseTarget() || '').trim().toLowerCase();
      if (tgt && tgt !== '_self' && tgt !== '_top' && tgt !== '_parent') {
        var rawHref = (anchor.getAttribute('href') || '').trim();
        if (rawHref && rawHref !== '#' && !/^javascript:/i.test(rawHref)) {
          e.preventDefault();
          e.stopPropagation();
          navToUrl(anchor.href || rawHref);
        } else {
          anchor.setAttribute('target', ONLY_SUBFRAMES ? '_self' : '_top');
        }
      }
    }, true);

    document.addEventListener('submit', function(e) {
      var form = e.target;
      if (form && form.tagName === 'FORM') {
        var tgt = (form.getAttribute('target') || resolveBaseTarget() || '').trim().toLowerCase();
        if (tgt && tgt !== '_self' && tgt !== '_top' && tgt !== '_parent') {
          form.setAttribute('target', ONLY_SUBFRAMES ? '_self' : '_top');
        }
      }
    }, true);
  }
})();
"#;
    template.replace("__ONLY_SUBFRAMES__", if only_subframes { "true" } else { "false" })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NetworkConfig {
    pub proxy_server: String,
    pub disable_quic: bool,
    pub block_webrtc_leak: bool,
    pub prevent_dns_leak: bool,
    pub ignore_cert_errors: bool,
}

impl Default for NetworkConfig {
    fn default() -> Self {
        Self {
            proxy_server: String::new(),
            disable_quic: true,
            block_webrtc_leak: true,
            prevent_dns_leak: true,
            ignore_cert_errors: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CacheConfig {
    pub auto_clean_on_exit: bool,
}

impl Default for CacheConfig {
    fn default() -> Self {
        Self {
            auto_clean_on_exit: true,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedProxyPort {
    pub port: u16,
    pub label: String,
    pub suggested_url: String,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsProxyDetection {
    pub system_proxy_enabled: bool,
    pub system_proxy_server: String,
    pub auto_config_url: String,
    pub detected_ports: Vec<DetectedProxyPort>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedBrowser {
    pub id: String,
    pub name: String,
    pub exe_path: String,
    pub supports_app_mode: bool,
}

fn sanitize_proxy_arg(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.contains(char::is_whitespace) || trimmed.contains('"') || trimmed.contains('\'') {
        return None;
    }
    Some(trimmed.to_string())
}

fn extract_proxy_host(proxy: &str) -> String {
    let first_entry = proxy.trim().split(';').next().unwrap_or(proxy).trim();
    let without_eq = first_entry.split('=').last().unwrap_or(first_entry).trim();
    let without_scheme = without_eq
        .split("://")
        .last()
        .unwrap_or(without_eq)
        .split('@')
        .last()
        .unwrap_or(without_eq)
        .trim();
    let host = if without_scheme.starts_with('[') {
        without_scheme
            .split(']')
            .next()
            .unwrap_or("")
            .trim_start_matches('[')
            .trim()
    } else {
        without_scheme.split(':').next().unwrap_or("").trim()
    };
    if host.is_empty() {
        "127.0.0.1".to_string()
    } else {
        host.to_string()
    }
}

fn normalize_windows_proxy_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.contains("://") {
        return sanitize_proxy_arg(trimmed);
    }
    if trimmed.contains('=') {
        let mut chosen: Option<&str> = None;
        for part in trimmed.split(';') {
            let p = part.trim();
            let lower = p.to_ascii_lowercase();
            if lower.starts_with("https=") {
                chosen = p.split_once('=').map(|(_, v)| v.trim());
                break;
            }
            if chosen.is_none() && (lower.starts_with("http=") || lower.starts_with("socks=")) {
                chosen = p.split_once('=').map(|(_, v)| v.trim());
            }
        }
        let addr = chosen.unwrap_or("").trim();
        if addr.is_empty() {
            return None;
        }
        let candidate = if trimmed.to_ascii_lowercase().contains("socks=") && !trimmed.to_ascii_lowercase().contains("http=") {
            format!("socks5://{addr}")
        } else {
            format!("http://{addr}")
        };
        return sanitize_proxy_arg(&candidate);
    }
    sanitize_proxy_arg(&format!("http://{trimmed}"))
}

fn read_windows_registry_proxy() -> (bool, String, String) {
    #[cfg(target_os = "windows")]
    {
        let mut enabled = false;
        let mut server = String::new();
        let mut pac = String::new();
        if let Ok(out) = Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if parts.len() >= 3 {
                    let key = parts[0];
                    let val = parts[2..].join(" ");
                    if key.eq_ignore_ascii_case("ProxyEnable") {
                        enabled = val == "0x1" || val == "1";
                    } else if key.eq_ignore_ascii_case("ProxyServer") {
                        server = val;
                    } else if key.eq_ignore_ascii_case("AutoConfigURL") {
                        pac = val;
                    }
                }
            }
        }
        return (enabled, server, pac);
    }
    #[cfg(not(target_os = "windows"))]
    {
        (false, String::new(), String::new())
    }
}

fn read_network_config_from_path(path: &Path) -> Option<NetworkConfig> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str::<NetworkConfig>(&raw).ok()
}

fn resolve_startup_instance_base_with_mode() -> Option<(PathBuf, bool)> {
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let portable_dir = exe_dir.join(PORTABLE_FOLDER_NAME);
            if is_dir_writable(&portable_dir) {
                return Some((portable_dir, true));
            }
        }
    }

    #[cfg(target_os = "windows")]
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let ver_dir = PathBuf::from(local_app_data)
            .join(APP_IDENTIFIER)
            .join("versions")
            .join(format!("v{}", env!("CARGO_PKG_VERSION")));
        return Some((ver_dir, false));
    }

    None
}

fn resolve_startup_instance_base_dir() -> Option<PathBuf> {
    resolve_startup_instance_base_with_mode().map(|(p, _)| p)
}

fn resolve_startup_storage_dir() -> Option<PathBuf> {
    let (base, is_portable) = resolve_startup_instance_base_with_mode()?;
    if let Ok(custom_dir) = fs::read_to_string(base.join(STORAGE_CFG_NAME)) {
        let custom = custom_dir.trim();
        if !custom.is_empty() {
            return Some(PathBuf::from(custom));
        }
    }
    if is_portable {
        Some(base)
    } else {
        Some(base.join("data"))
    }
}

fn dir_size_bytes(root: &Path) -> u64 {
    if !root.exists() {
        return 0;
    }
    if let Ok(meta) = fs::symlink_metadata(root) {
        if meta.file_type().is_symlink() {
            return 0;
        }
        if meta.is_file() {
            return meta.len();
        }
    }
    let mut total: u64 = 0;
    let mut stack: Vec<PathBuf> = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            let Ok(meta) = fs::symlink_metadata(&p) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_file() {
                total = total.saturating_add(meta.len());
            } else if meta.is_dir() {
                stack.push(p);
            }
        }
    }
    total
}

fn remove_dir_best_effort_inner(dir: &Path, depth: usize) {
    if depth > 32 {
        return;
    }
    let Ok(meta) = fs::symlink_metadata(dir) else {
        return;
    };
    if meta.file_type().is_symlink() || !meta.is_dir() {
        let _ = fs::remove_file(dir);
        return;
    }
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if let Ok(em) = fs::symlink_metadata(&p) {
                if em.file_type().is_symlink() || !em.is_dir() {
                    let _ = fs::remove_file(&p);
                } else {
                    remove_dir_best_effort_inner(&p, depth + 1);
                }
            }
        }
    }
    let _ = fs::remove_dir(dir);
}

fn remove_dir_best_effort(path: &Path) {
    if !path.exists() {
        return;
    }
    if fs::remove_dir_all(path).is_err() {
        remove_dir_best_effort_inner(path, 0);
    }
}

fn collect_chromium_cache_targets(data_root: &Path) -> (Vec<PathBuf>, Vec<PathBuf>) {
    let mut dirs_to_clean: Vec<PathBuf> = Vec::new();
    let mut files_to_clean: Vec<PathBuf> = Vec::new();
    let mut seen: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();

    let mut push_dir = |p: PathBuf| {
        if p.exists() && seen.insert(p.clone()) {
            dirs_to_clean.push(p);
        }
    };

    let mut base_roots: Vec<PathBuf> = Vec::new();
    if data_root.exists() {
        base_roots.push(data_root.to_path_buf());
    }
    let eb_root = data_root.join("EBWebView");
    if eb_root.exists() {
        base_roots.push(eb_root);
    }

    let root_cache_rel_dirs: &[&[&str]] = &[
        &["ShaderCache"],
        &["GrShaderCache"],
        &["GraphiteDawnCache"],
        &["DawnGraphiteCache"],
        &["DawnWebGPUCache"],
        &["Crashpad", "reports"],
        &["Crashpad", "pending"],
    ];

    let profile_cache_rel_dirs: &[&[&str]] = &[
        &["Cache"],
        &["Code Cache"],
        &["GPUCache"],
        &["DawnGraphiteCache"],
        &["DawnWebGPUCache"],
        &["GrShaderCache"],
        &["ShaderCache"],
        &["GraphiteDawnCache"],
        &["Media Cache"],
        &["Service Worker", "CacheStorage"],
        &["Service Worker", "ScriptCache"],
    ];

    for base in base_roots {
        for rel in root_cache_rel_dirs {
            let mut p = base.clone();
            for seg in *rel {
                p.push(*seg);
            }
            push_dir(p);
        }

        if let Ok(entries) = fs::read_dir(&base) {
            for entry in entries.flatten() {
                let p = entry.path();
                let name = entry.file_name().to_string_lossy().to_string();
                if p.is_file() && name.starts_with("BrowserMetrics") && name.ends_with(".pma") {
                    files_to_clean.push(p);
                }
            }
        }

        let mut profile_roots: Vec<PathBuf> = vec![base.clone()];
        if let Ok(entries) = fs::read_dir(&base) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name == "Default"
                        || name == "Guest Profile"
                        || name == "System Profile"
                        || name.starts_with("Profile ")
                    {
                        profile_roots.push(p);
                    }
                }
            }
        }

        for prof in profile_roots {
            for rel in profile_cache_rel_dirs {
                let mut p = prof.clone();
                for seg in *rel {
                    p.push(*seg);
                }
                push_dir(p);
            }
        }
    }

    (dirs_to_clean, files_to_clean)
}

fn measure_chromium_user_data_cache_bytes(data_root: &Path) -> u64 {
    let (dirs, files) = collect_chromium_cache_targets(data_root);
    let mut total: u64 = 0;
    for d in dirs {
        total = total.saturating_add(dir_size_bytes(&d));
    }
    for f in files {
        if let Ok(meta) = fs::symlink_metadata(&f) {
            if meta.is_file() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

fn clean_chromium_user_data_caches(data_root: &Path) {
    let (dirs, files) = collect_chromium_cache_targets(data_root);
    for d in dirs {
        remove_dir_best_effort(&d);
    }
    for f in files {
        let _ = fs::remove_file(&f);
    }
}

fn clean_clean_browser_profiles(storage_dir: &Path) {
    let root = storage_dir.join("CleanBrowserProfile");
    if !root.exists() {
        return;
    }
    if let Ok(entries) = fs::read_dir(&root) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                clean_chromium_user_data_caches(&p);
            }
        }
    }
}

fn measure_clean_browser_profiles_cache_bytes(storage_dir: &Path) -> u64 {
    let root = storage_dir.join("CleanBrowserProfile");
    if !root.exists() {
        return 0;
    }
    let mut total: u64 = 0;
    if let Ok(entries) = fs::read_dir(&root) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                total = total.saturating_add(measure_chromium_user_data_cache_bytes(&p));
            }
        }
    }
    total
}

fn execute_webview_clean_on_disk(storage_dir: &Path, mode: &str) -> bool {
    let webview_dir = storage_dir.join("WebView2Data");
    if mode == "full_reset" {
        remove_dir_best_effort(&webview_dir);
        clean_clean_browser_profiles(storage_dir);
        !webview_dir.exists()
    } else {
        clean_chromium_user_data_caches(&webview_dir);
        clean_clean_browser_profiles(storage_dir);
        measure_chromium_user_data_cache_bytes(&webview_dir) == 0
    }
}

fn read_cache_config_from_dir(dir: &Path) -> CacheConfig {
    let path = dir.join(CACHE_CFG_NAME);
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(cfg) = serde_json::from_str::<CacheConfig>(&raw) {
            return cfg;
        }
    }
    CacheConfig::default()
}

fn try_run_deferred_cache_clean_from_args() -> bool {
    let mut args = std::env::args_os();
    let _exe = args.next();
    let Some(flag) = args.next() else {
        return false;
    };
    if flag != "--deferred-cache-clean" {
        return false;
    }
    let Some(dir_os) = args.next() else {
        return true;
    };
    let mode = args
        .next()
        .map(|m| m.to_string_lossy().to_string())
        .unwrap_or_else(|| "cache_only".to_string());
    let storage_dir = PathBuf::from(dir_os);
    let effective_mode = if mode == "full_reset" {
        "full_reset"
    } else {
        "cache_only"
    };

    let marker = storage_dir.join(PENDING_CACHE_CLEAN_FILE);
    if marker.exists() {
        let _ = fs::remove_file(&marker);
    }

    // Give the exiting main process and msedgewebview2.exe child processes time to release file locks
    std::thread::sleep(Duration::from_millis(450));

    let mut cleaned = false;
    for attempt in 0..12 {
        if execute_webview_clean_on_disk(&storage_dir, effective_mode) {
            cleaned = true;
            break;
        }
        if attempt < 11 {
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    if !cleaned {
        let _ = fs::write(&marker, effective_mode.as_bytes());
    }

    true
}

fn maybe_spawn_exit_cache_clean(app: &tauri::AppHandle) {
    if IS_RESTARTING.load(std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let Ok(storage_dir) = resolve_storage_dir(app) else {
        return;
    };
    let cfg = read_cache_config_from_dir(&storage_dir);
    let marker = storage_dir.join(PENDING_CACHE_CLEAN_FILE);
    if !cfg.auto_clean_on_exit && !marker.exists() {
        return;
    }

    let mode = if marker.exists() {
        let raw = fs::read_to_string(&marker).unwrap_or_default();
        if raw.trim() == "full_reset" {
            "full_reset"
        } else {
            "cache_only"
        }
    } else {
        "cache_only"
    };

    if let Ok(exe_path) = std::env::current_exe() {
        let mut cmd = Command::new(exe_path);
        cmd.arg("--deferred-cache-clean")
            .arg(storage_dir.as_os_str())
            .arg(mode)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let _ = cmd.spawn();
    }
}

fn apply_startup_pending_webview_clean() {
    let Some(storage_dir) = resolve_startup_storage_dir() else {
        return;
    };
    let marker = storage_dir.join(PENDING_CACHE_CLEAN_FILE);
    if !marker.exists() {
        return;
    }
    let mode = fs::read_to_string(&marker)
        .unwrap_or_default()
        .trim()
        .to_string();
    let _ = fs::remove_file(&marker);

    let effective_mode = if mode == "full_reset" {
        "full_reset"
    } else {
        "cache_only"
    };

    for attempt in 0..8 {
        if execute_webview_clean_on_disk(&storage_dir, effective_mode) {
            break;
        }
        if attempt < 7 {
            std::thread::sleep(Duration::from_millis(120));
        }
    }
}

fn find_startup_network_config() -> NetworkConfig {
    if let Some(base) = resolve_startup_instance_base_dir() {
        if let Ok(custom_dir) = fs::read_to_string(base.join(STORAGE_CFG_NAME)) {
            let custom = custom_dir.trim();
            if !custom.is_empty() {
                if let Some(cfg) =
                    read_network_config_from_path(&PathBuf::from(custom).join(NETWORK_CFG_NAME))
                {
                    return cfg;
                }
            }
        }
        if let Some(cfg) = read_network_config_from_path(&base.join(NETWORK_CFG_NAME)) {
            return cfg;
        }
        if let Some(cfg) = read_network_config_from_path(&base.join("data").join(NETWORK_CFG_NAME)) {
            return cfg;
        }
    }

    NetworkConfig::default()
}

fn collect_network_browser_args(
    cfg: &NetworkConfig,
    include_host_resolver_rules: bool,
) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    if cfg.disable_quic {
        args.push("--disable-quic".to_string());
    }
    if cfg.block_webrtc_leak {
        args.push("--force-webrtc-ip-handling-policy=disable_non_proxied_udp".to_string());
    }
    if cfg.prevent_dns_leak {
        args.push("--disable-features=DnsOverHttps,UseDnsHttpsSvcb".to_string());
    }

    let effective_proxy = sanitize_proxy_arg(&cfg.proxy_server).or_else(|| {
        let (enabled, sys_server, _) = read_windows_registry_proxy();
        if enabled {
            normalize_windows_proxy_url(&sys_server)
        } else {
            None
        }
    });

    if let Some(proxy) = effective_proxy {
        args.push(format!("--proxy-server={proxy}"));
        // Full Chromium browsers (Edge/Brave/Chrome) show a top warning infobar when
        // --host-resolver-rules is present; WebView2 does not show infobars and keeps it,
        // while external browsers already route DNS remotely through --proxy-server.
        if include_host_resolver_rules && cfg.prevent_dns_leak {
            let host = extract_proxy_host(&proxy);
            let mut rules = String::from("MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost");
            if !host.eq_ignore_ascii_case("localhost") && host != "127.0.0.1" {
                rules.push_str(&format!(" , EXCLUDE {host}"));
            }
            args.push(format!("--host-resolver-rules={rules}"));
        }
    }
    if cfg.ignore_cert_errors {
        args.push("--ignore-certificate-errors".to_string());
    }
    args
}

fn apply_startup_network_args() {
    let cfg = find_startup_network_config();
    let mut args: Vec<String> = Vec::new();
    if let Ok(existing) = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
        let t = existing.trim();
        if !t.is_empty() {
            args.push(t.to_string());
        }
    }

    args.push("--autoplay-policy=no-user-gesture-required".to_string());
    for a in collect_network_browser_args(&cfg, true) {
        if a.starts_with("--host-resolver-rules=") {
            args.push(format!("\"{a}\""));
        } else {
            args.push(a);
        }
    }

    std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", args.join(" "));
}

fn is_dir_writable(dir: &Path) -> bool {
    if fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(".write_probe.tmp");
    if fs::write(&probe, b"ok").is_ok() {
        let _ = fs::remove_file(&probe);
        true
    } else {
        false
    }
}

fn resolve_instance_base_dir(app: &tauri::AppHandle) -> Result<(PathBuf, bool), String> {
    // Portable mode: isolate all data, settings, and WebView2 cache inside the .exe's folder
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let portable_dir = exe_dir.join(PORTABLE_FOLDER_NAME);
            if is_dir_writable(&portable_dir) {
                return Ok((portable_dir, true));
            }
        }
    }

    // Non-portable fallback (e.g. read-only Program Files): isolate strictly by app version
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("无法定位数据目录: {e}"))?
        .join("versions")
        .join(format!("v{}", env!("CARGO_PKG_VERSION")));
    fs::create_dir_all(&base).map_err(|e| format!("无法创建版本隔离目录: {e}"))?;
    Ok((base, false))
}

fn storage_cfg_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let (base, _) = resolve_instance_base_dir(app)?;
    fs::create_dir_all(&base).map_err(|e| format!("无法创建配置目录: {e}"))?;
    Ok(base.join(STORAGE_CFG_NAME))
}

fn resolve_storage_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(cfg_path) = storage_cfg_path(app) {
        if let Ok(raw) = fs::read_to_string(&cfg_path) {
            let custom = raw.trim();
            if !custom.is_empty() {
                let p = PathBuf::from(custom);
                fs::create_dir_all(&p).map_err(|e| format!("无法创建自定义存储目录: {e}"))?;
                return Ok(p);
            }
        }
    }

    let (base, is_portable) = resolve_instance_base_dir(app)?;
    if is_portable {
        return Ok(base);
    }

    let fallback = base.join("data");
    fs::create_dir_all(&fallback).map_err(|e| format!("无法创建数据目录: {e}"))?;
    Ok(fallback)
}

fn resolve_webview_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = resolve_storage_dir(app)?.join("WebView2Data");
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建独立浏览器缓存目录: {e}"))?;
    Ok(dir)
}

#[tauri::command]
async fn cmd_load_data(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let dir = resolve_storage_dir(&app)?;
    let data_file = dir.join(DATA_FILE_NAME);
    if !data_file.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&data_file).map_err(|e| format!("读取本地数据失败: {e}"))?;
    Ok(Some(content))
}

#[tauri::command]
async fn cmd_save_data(app: tauri::AppHandle, json: String) -> Result<(), String> {
    let dir = resolve_storage_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
    let data_file = dir.join(DATA_FILE_NAME);
    let tmp_file = dir.join("anime_tracker_data.json.tmp");
    fs::write(&tmp_file, json.as_bytes()).map_err(|e| format!("写入临时文件失败: {e}"))?;
    if data_file.exists() {
        let _ = fs::remove_file(&data_file);
    }
    fs::rename(&tmp_file, &data_file).map_err(|e| format!("保存本地数据失败: {e}"))?;
    Ok(())
}

#[tauri::command]
async fn cmd_wipe_all_disk_data(app: tauri::AppHandle) -> Result<(), String> {
    let dir = resolve_storage_dir(&app)?;
    let data_file = dir.join(DATA_FILE_NAME);
    if data_file.exists() {
        fs::remove_file(&data_file).map_err(|e| format!("删除本地数据文件失败: {e}"))?;
    }
    let covers_dir = dir.join("manga_covers");
    if covers_dir.exists() {
        let _ = fs::remove_dir_all(&covers_dir);
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaCoverPayload {
    pub mime: String,
    pub data: Vec<u8>,
}

fn sanitize_cover_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.len() < 3
        || trimmed.len() > 80
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err("无效的封面 ID".to_string());
    }
    Ok(trimmed.to_string())
}

fn sanitize_cover_ext(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "png" => "png",
        "webp" => "webp",
        "gif" => "gif",
        "avif" => "avif",
        _ => "jpg",
    }
}

fn mime_for_cover_ext(ext: &str) -> &'static str {
    match ext {
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        _ => "image/jpeg",
    }
}

#[tauri::command]
async fn cmd_save_manga_cover(
    app: tauri::AppHandle,
    cover_id: String,
    data: Vec<u8>,
    ext: String,
) -> Result<(), String> {
    let safe_id = sanitize_cover_id(&cover_id)?;
    if data.is_empty() || data.len() > 8 * 1024 * 1024 {
        return Err("封面图片大小不合法".to_string());
    }
    let safe_ext = sanitize_cover_ext(&ext);
    let covers_dir = resolve_storage_dir(&app)?.join("manga_covers");
    fs::create_dir_all(&covers_dir).map_err(|e| format!("创建封面目录失败: {e}"))?;
    for cand in ["webp", "jpg", "jpeg", "png", "gif", "avif"] {
        let p = covers_dir.join(format!("{safe_id}.{cand}"));
        if p.exists() {
            let _ = fs::remove_file(&p);
        }
    }
    let target = covers_dir.join(format!("{safe_id}.{safe_ext}"));
    fs::write(&target, &data).map_err(|e| format!("保存封面文件失败: {e}"))?;
    Ok(())
}

#[tauri::command]
async fn cmd_load_manga_cover(
    app: tauri::AppHandle,
    cover_id: String,
) -> Result<Option<MangaCoverPayload>, String> {
    let safe_id = sanitize_cover_id(&cover_id)?;
    let covers_dir = resolve_storage_dir(&app)?.join("manga_covers");
    if !covers_dir.exists() {
        return Ok(None);
    }
    for cand in ["webp", "jpg", "jpeg", "png", "gif", "avif"] {
        let p = covers_dir.join(format!("{safe_id}.{cand}"));
        if p.exists() {
            let bytes = fs::read(&p).map_err(|e| format!("读取封面文件失败: {e}"))?;
            return Ok(Some(MangaCoverPayload {
                mime: mime_for_cover_ext(cand).to_string(),
                data: bytes,
            }));
        }
    }
    Ok(None)
}

#[tauri::command]
async fn cmd_delete_manga_cover(app: tauri::AppHandle, cover_id: String) -> Result<(), String> {
    let safe_id = sanitize_cover_id(&cover_id)?;
    let covers_dir = resolve_storage_dir(&app)?.join("manga_covers");
    if !covers_dir.exists() {
        return Ok(());
    }
    for cand in ["webp", "jpg", "jpeg", "png", "gif", "avif"] {
        let p = covers_dir.join(format!("{safe_id}.{cand}"));
        if p.exists() {
            let _ = fs::remove_file(&p);
        }
    }
    Ok(())
}

fn detect_image_ext_from_bytes(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some("png");
    }
    if bytes.len() >= 3 && bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[2] == 0xff {
        return Some("jpg");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("gif");
    }
    if bytes.len() >= 12
        && &bytes[4..8] == b"ftyp"
        && (&bytes[8..12] == b"avif" || &bytes[8..12] == b"avis" || &bytes[8..12] == b"mif1")
    {
        return Some("avif");
    }
    if bytes.len() >= 2 && &bytes[0..2] == b"BM" {
        return Some("bmp");
    }
    None
}

static TMP_FILE_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

struct TempFileGuard(PathBuf);
impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn next_temp_file_path(dir: &Path, prefix: &str) -> PathBuf {
    let seq = TMP_FILE_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    dir.join(format!(".tmp_{prefix}_{}_{}.bin", std::process::id(), seq))
}

fn resolve_effective_network_for_curl(base_dir: Option<&Path>) -> (Option<String>, bool) {
    let net_cfg = base_dir
        .and_then(|d| read_network_config_from_path(&d.join(NETWORK_CFG_NAME)))
        .unwrap_or_else(find_startup_network_config);

    let effective_proxy = sanitize_proxy_arg(&net_cfg.proxy_server).or_else(|| {
        let (enabled, sys_server, _) = read_windows_registry_proxy();
        if enabled {
            normalize_windows_proxy_url(&sys_server)
        } else {
            None
        }
    });

    (effective_proxy, net_cfg.ignore_cert_errors)
}

fn build_curl_base_command(
    proxy: Option<&str>,
    ignore_cert_errors: bool,
    max_filesize: &str,
) -> Command {
    let curl_bin = if cfg!(target_os = "windows") {
        "curl.exe"
    } else {
        "curl"
    };
    let mut cmd = Command::new(curl_bin);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.arg("--ssl-no-revoke");
    }
    if ignore_cert_errors {
        cmd.arg("-k");
    }
    cmd.args([
        "--max-time",
        "15",
        "--max-filesize",
        max_filesize,
        "-A",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
    ]);
    if let Some(p) = proxy {
        cmd.args(["--proxy", p]);
    }
    cmd
}

fn fetch_remote_image_bytes(
    image_url: &str,
    page_url: &str,
    tmp_dir: &Path,
    base_dir: Option<&Path>,
    prefix: &str,
) -> Result<(&'static str, Vec<u8>), String> {
    let img_trimmed = image_url.trim();
    let img_parsed: tauri::Url = img_trimmed
        .parse()
        .map_err(|_| "图片网址格式不正确".to_string())?;
    let scheme = img_parsed.scheme().to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err("仅支持 http/https 图片地址".to_string());
    }

    let (proxy, ignore_cert) = resolve_effective_network_for_curl(base_dir);
    let img_origin = img_parsed.origin().ascii_serialization();
    let page_trimmed = page_url.trim();
    let page_lower = page_trimmed.to_ascii_lowercase();
    let valid_page = page_lower.starts_with("http://") || page_lower.starts_with("https://");

    let mut referer_attempts: Vec<Option<String>> = Vec::new();
    if valid_page {
        referer_attempts.push(Some(page_trimmed.to_string()));
    }
    if !img_origin.is_empty()
        && img_origin != "null"
        && (!valid_page || !page_trimmed.starts_with(&img_origin))
    {
        referer_attempts.push(Some(format!("{img_origin}/")));
    }
    referer_attempts.push(None);

    let mut last_err = String::from("远程封面下载返回异常状态");

    for ref_opt in referer_attempts {
        let tmp_path = next_temp_file_path(tmp_dir, prefix);
        let _guard = TempFileGuard(tmp_path.clone());

        let mut cmd = build_curl_base_command(proxy.as_deref(), ignore_cert, "8388608");
        cmd.args([
            "-fsSL",
            "-H",
            "Accept: image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        ]);
        if img_parsed
            .host_str()
            .map(|h| h.to_ascii_lowercase().ends_with("mangadex.org"))
            .unwrap_or(false)
        {
            cmd.args(["-A", "AnimeBoard/1.0"]);
        }
        if let Some(ref referer) = ref_opt {
            cmd.args(["-e", referer.as_str()]);
        }
        cmd.arg("-o").arg(&tmp_path).arg(img_trimmed);

        match cmd.output() {
            Ok(out) if out.status.success() => match fs::read(&tmp_path) {
                Ok(bytes) if !bytes.is_empty() && bytes.len() <= 8 * 1024 * 1024 => {
                    if let Some(ext) = detect_image_ext_from_bytes(&bytes) {
                        return Ok((ext, bytes));
                    }
                    last_err = "目标链接返回的不是受支持的图片格式".to_string();
                }
                Ok(_) => {
                    last_err = "下载的封面体积无效".to_string();
                }
                Err(e) => {
                    last_err = format!("读取临时封面文件失败: {e}");
                }
            },
            Ok(_) => {
                last_err = "远程封面下载返回异常状态".to_string();
            }
            Err(e) => {
                last_err = format!("下载远程封面失败: {e}");
            }
        }
    }

    Err(last_err)
}

#[tauri::command]
async fn cmd_fetch_remote_image(
    app: tauri::AppHandle,
    image_url: String,
    page_url: String,
) -> Result<MangaCoverPayload, String> {
    let base_dir = resolve_storage_dir(&app).ok();
    let tmp_dir = base_dir
        .clone()
        .unwrap_or_else(std::env::temp_dir);
    let _ = fs::create_dir_all(&tmp_dir);
    let (ext, bytes) = fetch_remote_image_bytes(
        &image_url,
        &page_url,
        &tmp_dir,
        base_dir.as_deref(),
        "preview_img",
    )?;
    Ok(MangaCoverPayload {
        mime: mime_for_cover_ext(ext).to_string(),
        data: bytes,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaPreviewResult {
    pub ok: bool,
    pub url: String,
    pub title: String,
    pub author: String,
    pub image_url: String,
    pub description: String,
    pub site_name: String,
    pub error: String,
}

fn decode_html_entities_simple(input: &str) -> String {
    let mut s = input
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'");

    // Numeric HTML entities &#123; and &#x1a;
    let mut out = String::with_capacity(s.len());
    let mut rest = s.as_str();
    while let Some(pos) = rest.find("&#") {
        out.push_str(&rest[..pos]);
        let after = &rest[pos + 2..];
        if let Some(semi) = after.find(';') {
            if semi > 0 && semi <= 10 {
                let code_str = &after[..semi];
                let parsed_code = if let Some(hex) =
                    code_str.strip_prefix('x').or_else(|| code_str.strip_prefix('X'))
                {
                    u32::from_str_radix(hex, 16).ok()
                } else {
                    code_str.parse::<u32>().ok()
                };
                if let Some(ch) = parsed_code.and_then(char::from_u32) {
                    out.push(ch);
                    rest = &after[semi + 1..];
                    continue;
                }
            }
        }
        out.push_str("&#");
        rest = after;
    }
    out.push_str(rest);
    s = out;
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn parse_tag_attrs_simple(tag: &str) -> std::collections::HashMap<String, String> {
    let mut attrs = std::collections::HashMap::new();
    let bytes = tag.as_bytes();
    let len = bytes.len();
    let mut i = 0;

    // Skip "<tagname"
    while i < len && !bytes[i].is_ascii_whitespace() && bytes[i] != b'>' {
        i += 1;
    }

    while i < len {
        while i < len && (bytes[i].is_ascii_whitespace() || bytes[i] == b'/' || bytes[i] == b'>') {
            i += 1;
        }
        if i >= len {
            break;
        }
        let name_start = i;
        while i < len
            && !bytes[i].is_ascii_whitespace()
            && bytes[i] != b'='
            && bytes[i] != b'>'
        {
            i += 1;
        }
        let name = tag[name_start..i].to_ascii_lowercase();
        while i < len && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i < len && bytes[i] == b'=' {
            i += 1;
            while i < len && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            let val = if i < len && (bytes[i] == b'"' || bytes[i] == b'\'') {
                let q = bytes[i];
                i += 1;
                let v_start = i;
                while i < len && bytes[i] != q {
                    i += 1;
                }
                let slice = &tag[v_start..i];
                if i < len {
                    i += 1;
                }
                slice
            } else {
                let v_start = i;
                while i < len && !bytes[i].is_ascii_whitespace() && bytes[i] != b'>' {
                    i += 1;
                }
                &tag[v_start..i]
            };
            if !name.is_empty() {
                attrs.insert(name, decode_html_entities_simple(val));
            }
        } else if !name.is_empty() {
            attrs.insert(name, String::new());
        }
    }

    attrs
}

fn resolve_candidate_url_with_base(raw: &str, base: &tauri::Url) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("data:") || lower.starts_with("javascript:") || lower.starts_with("blob:") {
        return None;
    }
    let joined = base.join(trimmed).ok()?;
    let sch = joined.scheme().to_ascii_lowercase();
    if sch == "http" || sch == "https" {
        Some(joined.to_string())
    } else {
        None
    }
}

fn extract_html_preview_metadata(html: &str, page_url: &tauri::Url) -> (String, String, String, String, String) {
    let lower = html.to_ascii_lowercase();
    let mut meta_map: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();

    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<meta") {
        let start = pos + rel;
        let after_kw = start + 5;
        if after_kw < lower.len() {
            let next_b = lower.as_bytes()[after_kw];
            if next_b.is_ascii_whitespace() || next_b == b'>' {
                if let Some(end_rel) = lower[start..].find('>') {
                    let tag = &html[start..=start + end_rel];
                    let attrs = parse_tag_attrs_simple(tag);
                    let key = attrs
                        .get("property")
                        .or_else(|| attrs.get("name"))
                        .or_else(|| attrs.get("itemprop"))
                        .cloned()
                        .unwrap_or_default()
                        .to_ascii_lowercase();
                    let content = attrs.get("content").cloned().unwrap_or_default();
                    if !key.is_empty() && !content.is_empty() {
                        meta_map.entry(key).or_default().push(content);
                    }
                    pos = start + end_rel + 1;
                    continue;
                }
            }
        }
        pos = after_kw;
    }

    let first_meta = |keys: &[&str]| -> String {
        for k in keys {
            if let Some(vals) = meta_map.get(*k) {
                if let Some(v) = vals.first() {
                    let t = v.trim();
                    if !t.is_empty() {
                        return t.to_string();
                    }
                }
            }
        }
        String::new()
    };

    let mut title = first_meta(&["og:title", "twitter:title", "dc:title"]);
    if title.is_empty() {
        if let Some(t_start) = lower.find("<title") {
            if let Some(gt) = lower[t_start..].find('>') {
                let inner_start = t_start + gt + 1;
                if let Some(t_end) = lower[inner_start..].find("</title>") {
                    title = decode_html_entities_simple(&html[inner_start..inner_start + t_end]);
                }
            }
        }
    }

    let site_name = {
        let m = first_meta(&["og:site_name", "application-name"]);
        if !m.is_empty() {
            m
        } else {
            page_url
                .host_str()
                .unwrap_or("")
                .trim_start_matches("www.")
                .to_string()
        }
    };
    let description = first_meta(&["og:description", "twitter:description", "description"]);
    let author = first_meta(&[
        "author",
        "og:book:author",
        "book:author",
        "article:author",
        "dc:creator",
    ]);

    let mut image_url = String::new();
    for k in [
        "og:image:secure_url",
        "og:image:url",
        "og:image",
        "twitter:image:src",
        "twitter:image",
        "image",
    ] {
        if let Some(vals) = meta_map.get(k) {
            for v in vals {
                if let Some(resolved) = resolve_candidate_url_with_base(v, page_url) {
                    image_url = resolved;
                    break;
                }
            }
        }
        if !image_url.is_empty() {
            break;
        }
    }

    if image_url.is_empty() {
        let mut ipos = 0;
        let mut best_score: i32 = 0;
        let mut scanned = 0;
        while let Some(rel) = lower[ipos..].find("<img") {
            if scanned >= 100 {
                break;
            }
            let start = ipos + rel;
            let after_kw = start + 4;
            if after_kw < lower.len()
                && (lower.as_bytes()[after_kw].is_ascii_whitespace()
                    || lower.as_bytes()[after_kw] == b'>')
            {
                if let Some(end_rel) = lower[start..].find('>') {
                    scanned += 1;
                    let tag = &html[start..=start + end_rel];
                    let attrs = parse_tag_attrs_simple(tag);
                    let raw_src = attrs
                        .get("data-src")
                        .or_else(|| attrs.get("data-original"))
                        .or_else(|| attrs.get("data-lazy-src"))
                        .or_else(|| attrs.get("data-cover"))
                        .or_else(|| attrs.get("src"))
                        .map(String::as_str)
                        .unwrap_or("");
                    if let Some(resolved) = resolve_candidate_url_with_base(raw_src, page_url) {
                        let sig = format!(
                            "{} {} {} {}",
                            resolved,
                            attrs.get("class").map(String::as_str).unwrap_or(""),
                            attrs.get("id").map(String::as_str).unwrap_or(""),
                            attrs.get("alt").map(String::as_str).unwrap_or("")
                        )
                        .to_ascii_lowercase();
                        let skip = sig.contains("logo")
                            || sig.contains("avatar")
                            || sig.contains("icon")
                            || sig.contains("favicon")
                            || sig.contains("spinner")
                            || sig.contains("loading")
                            || sig.contains("placeholder")
                            || sig.contains("1x1")
                            || sig.contains(".svg");
                        if !skip {
                            let mut score = 1;
                            if sig.contains("cover")
                                || sig.contains("poster")
                                || sig.contains("thumb")
                                || sig.contains("book")
                                || sig.contains("manga")
                                || sig.contains("comic")
                                || sig.contains("jacket")
                                || sig.contains("front")
                            {
                                score += 5;
                            }
                            let w = attrs
                                .get("width")
                                .and_then(|x| x.parse::<i32>().ok())
                                .unwrap_or(0);
                            let h = attrs
                                .get("height")
                                .and_then(|x| x.parse::<i32>().ok())
                                .unwrap_or(0);
                            if w >= 120 || h >= 160 {
                                score += 3;
                            }
                            if (w > 0 && w < 48) || (h > 0 && h < 48) {
                                score -= 5;
                            }
                            if score > best_score {
                                best_score = score;
                                image_url = resolved;
                            }
                        }
                    }
                    ipos = start + end_rel + 1;
                    continue;
                }
            }
            ipos = after_kw;
        }
    }

    (title, author, image_url, description, site_name)
}

#[tauri::command]
async fn cmd_fetch_manga_preview(
    app: tauri::AppHandle,
    url: String,
) -> Result<MangaPreviewResult, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("请输入网页链接".to_string());
    }
    let normalized = if trimmed.to_ascii_lowercase().starts_with("http://")
        || trimmed.to_ascii_lowercase().starts_with("https://")
    {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let parsed_input: tauri::Url = normalized
        .parse()
        .map_err(|_| "网址格式不正确".to_string())?;
    let sch = parsed_input.scheme().to_ascii_lowercase();
    if sch != "http" && sch != "https" {
        return Err("仅支持 http 或 https 网页链接".to_string());
    }

    let base_dir = resolve_storage_dir(&app).ok();
    let tmp_dir = base_dir.clone().unwrap_or_else(std::env::temp_dir);
    let _ = fs::create_dir_all(&tmp_dir);
    let tmp_path = next_temp_file_path(&tmp_dir, "preview_html");
    let _guard = TempFileGuard(tmp_path.clone());

    let (proxy, ignore_cert) = resolve_effective_network_for_curl(base_dir.as_deref());
    let mut cmd = build_curl_base_command(proxy.as_deref(), ignore_cert, "2097152");
    cmd.args([
        "-sSL",
        "-H",
        "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "-H",
        "Accept-Language: zh-CN,zh;q=0.9,en;q=0.8,ja;q=0.7",
        "-w",
        "__ATP_META__%{http_code}\t%{content_type}\t%{url_effective}",
        "-o",
    ])
    .arg(&tmp_path)
    .arg(parsed_input.as_str());

    let output = cmd
        .output()
        .map_err(|e| format!("请求目标网页失败: {e}"))?;

    let stdout_str = String::from_utf8_lossy(&output.stdout);
    let meta_line = stdout_str
        .rsplit("__ATP_META__")
        .next()
        .unwrap_or("");
    let meta_parts: Vec<&str> = meta_line.split('\t').collect();
    let http_code: u16 = meta_parts
        .first()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0);
    let content_type = meta_parts
        .get(1)
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();
    let final_url_str = meta_parts
        .get(2)
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or(parsed_input.as_str())
        .to_string();

    if !output.status.success() || http_code == 0 {
        return Ok(MangaPreviewResult {
            ok: false,
            url: final_url_str,
            title: String::new(),
            author: String::new(),
            image_url: String::new(),
            description: String::new(),
            site_name: String::new(),
            error: "连接目标网页失败，请检查网络、代理设置或手动填写封面链接".to_string(),
        });
    }

    if http_code >= 400 {
        return Ok(MangaPreviewResult {
            ok: false,
            url: final_url_str,
            title: String::new(),
            author: String::new(),
            image_url: String::new(),
            description: String::new(),
            site_name: String::new(),
            error: format!(
                "目标网页返回状态码 {http_code}，可能存在访问限制，可手动填写漫画名称与封面链接"
            ),
        });
    }

    let bytes = fs::read(&tmp_path).map_err(|e| format!("读取网页响应失败: {e}"))?;
    let final_parsed: tauri::Url = final_url_str
        .parse()
        .unwrap_or(parsed_input);
    let host_label = final_parsed
        .host_str()
        .unwrap_or("")
        .trim_start_matches("www.")
        .to_string();

    if content_type.starts_with("image/") || detect_image_ext_from_bytes(&bytes).is_some() {
        let fname = final_parsed
            .path_segments()
            .and_then(|mut s| s.next_back())
            .unwrap_or("");
        let title_from_file = fname
            .rsplit_once('.')
            .map(|(stem, _)| stem)
            .unwrap_or(fname);
        let title = if title_from_file.is_empty() {
            host_label.clone()
        } else {
            title_from_file.to_string()
        };
        return Ok(MangaPreviewResult {
            ok: true,
            url: final_url_str.clone(),
            title,
            author: String::new(),
            image_url: final_url_str,
            description: String::new(),
            site_name: host_label,
            error: String::new(),
        });
    }

    let html = String::from_utf8_lossy(&bytes);
    let (title, author, image_url, description, site_name) =
        extract_html_preview_metadata(&html, &final_parsed);

    Ok(MangaPreviewResult {
        ok: true,
        url: final_url_str,
        title,
        author,
        image_url,
        description,
        site_name,
        error: String::new(),
    })
}

#[tauri::command]
async fn cmd_cache_remote_manga_cover(
    app: tauri::AppHandle,
    cover_id: String,
    image_url: String,
    page_url: String,
    save_raw_to_disk: Option<bool>,
) -> Result<MangaCoverPayload, String> {
    let safe_id = sanitize_cover_id(&cover_id)?;
    let base_dir = resolve_storage_dir(&app)?;
    let covers_dir = base_dir.join("manga_covers");
    fs::create_dir_all(&covers_dir).map_err(|e| format!("创建封面目录失败: {e}"))?;

    let (ext, bytes) = fetch_remote_image_bytes(
        &image_url,
        &page_url,
        &covers_dir,
        Some(&base_dir),
        &safe_id,
    )?;

    if save_raw_to_disk.unwrap_or(true) {
        for cand in ["webp", "jpg", "jpeg", "png", "gif", "avif", "bmp"] {
            let p = covers_dir.join(format!("{safe_id}.{cand}"));
            if p.exists() {
                let _ = fs::remove_file(&p);
            }
        }
        let target = covers_dir.join(format!("{safe_id}.{ext}"));
        fs::write(&target, &bytes).map_err(|e| format!("写入本地封面失败: {e}"))?;
    }

    Ok(MangaCoverPayload {
        mime: mime_for_cover_ext(ext).to_string(),
        data: bytes,
    })
}

#[tauri::command]
async fn cmd_get_storage_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = resolve_storage_dir(&app)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
async fn cmd_open_storage_dir(app: tauri::AppHandle) -> Result<(), String> {
    let dir = resolve_storage_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建存储目录: {e}"))?;
    open_path_with_os(&dir)
}

#[tauri::command]
async fn cmd_change_storage_dir(app: tauri::AppHandle, new_dir: String) -> Result<String, String> {
    let trimmed = new_dir.trim();
    if trimmed.is_empty() {
        return Err("目录路径不能为空".to_string());
    }
    let target_dir = PathBuf::from(trimmed);
    fs::create_dir_all(&target_dir).map_err(|e| format!("无法创建目标目录: {e}"))?;

    if let Ok(old_dir) = resolve_storage_dir(&app) {
        let old_file = old_dir.join(DATA_FILE_NAME);
        let new_file = target_dir.join(DATA_FILE_NAME);
        if old_dir != target_dir && old_file.exists() && !new_file.exists() {
            fs::copy(&old_file, &new_file).map_err(|e| format!("迁移现有数据失败: {e}"))?;
        }
    }

    let cfg_path = storage_cfg_path(&app)?;
    fs::write(&cfg_path, trimmed.as_bytes()).map_err(|e| format!("保存存储路径配置失败: {e}"))?;
    Ok(target_dir.to_string_lossy().to_string())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStatsResult {
    pub storage_dir: String,
    pub webview_bytes: u64,
    pub webview_cache_bytes: u64,
    pub browser_profile_bytes: u64,
    pub browser_cache_bytes: u64,
    pub covers_bytes: u64,
    pub cleanable_cache_bytes: u64,
    pub auto_clean_on_exit: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheClearResult {
    pub mode: String,
    pub before_bytes: u64,
    pub after_bytes: u64,
    pub freed_bytes: u64,
    pub pending_restart: bool,
}

#[tauri::command]
async fn cmd_get_cache_stats(app: tauri::AppHandle) -> Result<CacheStatsResult, String> {
    let dir = resolve_storage_dir(&app)?;
    let webview_dir = dir.join("WebView2Data");
    let browser_dir = dir.join("CleanBrowserProfile");
    let covers_dir = dir.join("manga_covers");

    let webview_bytes = dir_size_bytes(&webview_dir);
    let webview_cache_bytes = measure_chromium_user_data_cache_bytes(&webview_dir);
    let browser_profile_bytes = dir_size_bytes(&browser_dir);
    let browser_cache_bytes = measure_clean_browser_profiles_cache_bytes(&dir);
    let covers_bytes = dir_size_bytes(&covers_dir);
    let cleanable_cache_bytes = webview_cache_bytes.saturating_add(browser_cache_bytes);
    let cfg = read_cache_config_from_dir(&dir);

    Ok(CacheStatsResult {
        storage_dir: dir.to_string_lossy().to_string(),
        webview_bytes,
        webview_cache_bytes,
        browser_profile_bytes,
        browser_cache_bytes,
        covers_bytes,
        cleanable_cache_bytes,
        auto_clean_on_exit: cfg.auto_clean_on_exit,
    })
}

#[tauri::command]
async fn cmd_save_cache_config(
    app: tauri::AppHandle,
    auto_clean_on_exit: bool,
) -> Result<CacheConfig, String> {
    let dir = resolve_storage_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
    let cfg = CacheConfig { auto_clean_on_exit };
    let json = serde_json::to_string_pretty(&cfg)
        .map_err(|e| format!("序列化缓存配置失败: {e}"))?;
    fs::write(dir.join(CACHE_CFG_NAME), json.as_bytes())
        .map_err(|e| format!("保存缓存配置失败: {e}"))?;
    Ok(cfg)
}

#[tauri::command]
async fn cmd_clear_webview_cache(
    app: tauri::AppHandle,
    mode: Option<String>,
    restart_now: Option<bool>,
) -> Result<CacheClearResult, String> {
    let dir = resolve_storage_dir(&app)?;
    let clean_mode = if mode.as_deref() == Some("full_reset") {
        "full_reset"
    } else {
        "cache_only"
    };
    let will_restart = restart_now.unwrap_or(false);

    let webview_dir = dir.join("WebView2Data");
    let before_bytes = if clean_mode == "full_reset" {
        dir_size_bytes(&webview_dir).saturating_add(measure_clean_browser_profiles_cache_bytes(&dir))
    } else {
        measure_chromium_user_data_cache_bytes(&webview_dir)
            .saturating_add(measure_clean_browser_profiles_cache_bytes(&dir))
    };

    let marker = dir.join(PENDING_CACHE_CLEAN_FILE);

    if clean_mode == "full_reset" {
        clean_clean_browser_profiles(&dir);
        fs::write(&marker, b"full_reset")
            .map_err(|e| format!("写入缓存重置标记失败: {e}"))?;
        let after_bytes =
            dir_size_bytes(&webview_dir).saturating_add(measure_clean_browser_profiles_cache_bytes(&dir));
        let freed_bytes = before_bytes.saturating_sub(after_bytes);
        return Ok(CacheClearResult {
            mode: clean_mode.to_string(),
            before_bytes,
            after_bytes,
            freed_bytes,
            pending_restart: true,
        });
    }

    clean_chromium_user_data_caches(&webview_dir);
    clean_clean_browser_profiles(&dir);

    let after_bytes = measure_chromium_user_data_cache_bytes(&webview_dir)
        .saturating_add(measure_clean_browser_profiles_cache_bytes(&dir));
    let freed_bytes = before_bytes.saturating_sub(after_bytes);
    let needs_restart = will_restart || after_bytes > 0;

    if needs_restart {
        fs::write(&marker, b"cache_only")
            .map_err(|e| format!("写入待清理标记失败: {e}"))?;
    } else if marker.exists() {
        let _ = fs::remove_file(&marker);
    }

    Ok(CacheClearResult {
        mode: clean_mode.to_string(),
        before_bytes,
        after_bytes,
        freed_bytes,
        pending_restart: needs_restart,
    })
}

#[tauri::command]
async fn cmd_get_network_config(app: tauri::AppHandle) -> Result<NetworkConfig, String> {
    let dir = resolve_storage_dir(&app)?;
    let cfg_path = dir.join(NETWORK_CFG_NAME);
    if let Some(cfg) = read_network_config_from_path(&cfg_path) {
        return Ok(cfg);
    }
    Ok(find_startup_network_config())
}

#[tauri::command]
async fn cmd_save_network_config(app: tauri::AppHandle, config: NetworkConfig) -> Result<(), String> {
    let sanitized = NetworkConfig {
        proxy_server: config.proxy_server.trim().to_string(),
        disable_quic: config.disable_quic,
        block_webrtc_leak: config.block_webrtc_leak,
        prevent_dns_leak: config.prevent_dns_leak,
        ignore_cert_errors: config.ignore_cert_errors,
    };
    if !sanitized.proxy_server.is_empty() && sanitize_proxy_arg(&sanitized.proxy_server).is_none() {
        return Err("代理地址格式无效，请勿包含空格或引号，例如 http://127.0.0.1:7890".to_string());
    }

    let json = serde_json::to_string_pretty(&sanitized)
        .map_err(|e| format!("序列化网络配置失败: {e}"))?;

    let dir = resolve_storage_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
    fs::write(dir.join(NETWORK_CFG_NAME), json.as_bytes())
        .map_err(|e| format!("保存网络配置失败: {e}"))?;

    if let Ok((inst_base, _)) = resolve_instance_base_dir(&app) {
        if inst_base != dir {
            let _ = fs::create_dir_all(&inst_base);
            let _ = fs::write(inst_base.join(NETWORK_CFG_NAME), json.as_bytes());
        }
    }
    Ok(())
}

#[tauri::command]
async fn cmd_detect_windows_proxy() -> Result<WindowsProxyDetection, String> {
    let (system_proxy_enabled, system_proxy_server, auto_config_url) =
        read_windows_registry_proxy();
    let mut result = WindowsProxyDetection {
        system_proxy_enabled,
        system_proxy_server,
        auto_config_url,
        detected_ports: Vec::new(),
    };

    let candidates: &[(u16, &str, &str)] = &[
        (7890, "Clash / Mihomo 混合端口", "http://127.0.0.1:7890"),
        (7897, "Clash Verge Rev 端口", "http://127.0.0.1:7897"),
        (10809, "v2rayN HTTP 端口", "http://127.0.0.1:10809"),
        (10808, "v2rayN SOCKS5 端口", "socks5://127.0.0.1:10808"),
        (2080, "NekoRay / Sing-box 端口", "http://127.0.0.1:2080"),
        (1080, "通用 SOCKS5 端口", "socks5://127.0.0.1:1080"),
        (7891, "Clash SOCKS5 端口", "socks5://127.0.0.1:7891"),
    ];

    for &(port, label, suggested) in candidates {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        if TcpStream::connect_timeout(&addr, Duration::from_millis(65)).is_ok() {
            result.detected_ports.push(DetectedProxyPort {
                port,
                label: label.to_string(),
                suggested_url: suggested.to_string(),
            });
        }
    }

    Ok(result)
}

#[tauri::command]
fn cmd_restart_app(app: tauri::AppHandle) {
    IS_RESTARTING.store(true, std::sync::atomic::Ordering::SeqCst);
    app.restart();
}

#[tauri::command]
async fn cmd_is_fullscreen(window: tauri::WebviewWindow) -> Result<bool, String> {
    window
        .is_fullscreen()
        .map_err(|e| format!("获取全屏状态失败: {e}"))
}

#[tauri::command]
async fn cmd_toggle_fullscreen(window: tauri::WebviewWindow) -> Result<bool, String> {
    let cur = window
        .is_fullscreen()
        .map_err(|e| format!("读取全屏状态失败: {e}"))?;
    let next = !cur;
    window
        .set_fullscreen(next)
        .map_err(|e| format!("切换全屏失败: {e}"))?;
    Ok(next)
}

#[tauri::command]
async fn cmd_open_player_window(
    app: tauri::AppHandle,
    url: String,
    title: String,
    incognito: Option<bool>,
) -> Result<(), String> {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return Err("仅支持播放 http/https 网页或视频地址".to_string());
    }
    let parsed_url: tauri::Url = trimmed
        .parse()
        .map_err(|e| format!("播放地址解析失败: {e}"))?;

    let use_incognito = incognito.unwrap_or(false);
    let win_title = if title.trim().is_empty() {
        if use_incognito {
            "追番养肥看板 · 无痕播放窗".to_string()
        } else {
            "追番养肥看板 · 内置播放窗".to_string()
        }
    } else if use_incognito {
        format!("正在播放(无痕防缓存) · {}", title.trim())
    } else {
        format!("正在播放 · {}", title.trim())
    };

    if use_incognito {
        if let Some(existing) = app.get_webview_window("inapp-player") {
            let _ = existing.close();
        }
    } else if let Some(existing) = app.get_webview_window("inapp-player") {
        existing
            .navigate(parsed_url)
            .map_err(|e| format!("跳转播放地址失败: {e}"))?;
        let _ = existing.set_title(&win_title);
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let label = if use_incognito {
        "inapp-player-incognito"
    } else {
        "inapp-player"
    };

    if use_incognito {
        if let Some(existing_inc) = app.get_webview_window(label) {
            existing_inc
                .navigate(parsed_url)
                .map_err(|e| format!("跳转播放地址失败: {e}"))?;
            let _ = existing_inc.set_title(&win_title);
            let _ = existing_inc.unminimize();
            let _ = existing_inc.show();
            let _ = existing_inc.set_focus();
            return Ok(());
        }
    }

    let player_fs_script = contained_fullscreen_script(false);
    let app_for_new_win = app.clone();
    let label_for_new_win = label.to_string();

    let mut player_builder = tauri::WebviewWindowBuilder::new(
        &app,
        label,
        tauri::WebviewUrl::External(parsed_url),
    )
    .title(&win_title)
    .inner_size(1200.0, 740.0)
    .min_inner_size(640.0, 420.0)
    .center()
    .incognito(use_incognito)
    .initialization_script(&player_fs_script)
    .on_new_window(move |new_url, _features| {
        let s = new_url.as_str();
        if s.starts_with("http://") || s.starts_with("https://") {
            let app_c = app_for_new_win.clone();
            let lbl = label_for_new_win.clone();
            tauri::async_runtime::spawn(async move {
                if let Some(win) = app_c.get_webview_window(&lbl) {
                    let _ = win.navigate(new_url);
                }
            });
        }
        tauri::webview::NewWindowResponse::Deny
    })
    .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0");

    if let Ok(webview_dir) = resolve_webview_data_dir(&app) {
        player_builder = player_builder.data_directory(webview_dir);
    }

    player_builder
        .build()
        .map_err(|e| format!("创建内置播放窗口失败: {e}"))?;

    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaCleanWindowCollect {
    pub url: String,
    pub title: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub cover_url: String,
    #[serde(default)]
    pub cover_data_url: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub site_name: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub status_label: String,
}

static PENDING_MANGA_CLEAN_COLLECTS: std::sync::OnceLock<
    std::sync::Mutex<Vec<MangaCleanWindowCollect>>,
> = std::sync::OnceLock::new();

fn pending_manga_collects_queue() -> &'static std::sync::Mutex<Vec<MangaCleanWindowCollect>> {
    PENDING_MANGA_CLEAN_COLLECTS.get_or_init(|| std::sync::Mutex::new(Vec::new()))
}

fn percent_decode_utf8(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h1), Some(h2)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h1 << 4) | h2) as u8);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn is_manga_ad_url(raw_url: &str) -> bool {
    let lower = raw_url.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    const AD_HOSTS: &[&str] = &[
        "exoclick.com",
        "realsrv.com",
        "magsrv.com",
        "juicyads.com",
        "trafficjunky.",
        "popads.net",
        "popcash.net",
        "onclkds.com",
        "tsyndicate.com",
        "doubleclick.net",
        "googlesyndication.com",
        "googleadservices.com",
        "adskeeper.",
        "clickadu.",
        "hilltopads.",
        "bidgear.",
        "propellerads.",
        "pemsrv.com",
        "ero-advertising.com",
        "a-ads.com",
        "adsterra.",
        "adnxs.com",
        "criteo.",
        "taboola.",
        "outbrain.",
        "mgid.com",
        "pushub.",
        "notifpush.",
        "mnaspm.com",
        "xlirdr.com",
        "stripchat.",
        "livejasmin.",
        "chaturbate.",
        "bongacams.",
        "camsoda.",
        "myfreecams.",
        "streamate.",
        "xhamsterlive.",
        "1xbet.",
    ];
    if let Ok(parsed) = tauri::Url::parse(&lower) {
        if let Some(host) = parsed.host_str() {
            for pat in AD_HOSTS {
                if host.contains(pat) {
                    return true;
                }
            }
        }
    }
    false
}

fn manga_clean_collect_script(adblock_enabled: bool) -> String {
    let adblock_flag = if adblock_enabled { "true" } else { "false" };
    let tmpl = r#"
(function() {
  if (window !== window.top) return;
  if (window.__atpMangaCleanInstalled) return;
  window.__atpMangaCleanInstalled = true;

  var ADBLOCK_ON = __ATP_ADBLOCK__;
  var AD_HOST_RE = /(^|\.)(exoclick|realsrv|magsrv|juicyads|trafficjunky|popads|popcash|onclkds|tsyndicate|doubleclick|googlesyndication|googleadservices|adskeeper|clickadu|hilltopads|bidgear|propellerads|pemsrv|ero-advertising|a-ads|adsterra|adnxs|criteo|taboola|outbrain|mgid|pushub|notifpush|mnaspm|xlirdr|stripchat|livejasmin|chaturbate|bongacams|camsoda|myfreecams|streamate|xhamsterlive|1xbet)\./i;

  function isAdTargetUrl(rawUrl) {
    if (!ADBLOCK_ON || !rawUrl) return false;
    try {
      var u = new URL(String(rawUrl), location.href);
      return AD_HOST_RE.test(u.hostname || '');
    } catch (_) {
      return false;
    }
  }

  // Built-in Ad & Popup Blocker for Manga Clean Window
  if (ADBLOCK_ON) {
    try {
      var style = document.createElement('style');
      style.id = '__atp_manga_adblock_css';
      style.textContent = [
        'ins.adsbygoogle, [id^="exo_"], [class*="exoclick"], [class*="juicyads"],',
        '[class*="trafficjunky"], [id*="ad_banner"], [class*="ad-banner"],',
        '[class*="adsbox"], iframe[src*="exoclick"], iframe[src*="realsrv"],',
        'iframe[src*="magsrv"], iframe[src*="juicyads"], iframe[src*="trafficjunky"],',
        'iframe[src*="tsyndicate"], iframe[src*="a-ads"], iframe[src*="adsterra"],',
        'iframe[src*="doubleclick"], iframe[src*="googlesyndication"]',
        '{ display: none !important; visibility: hidden !important; pointer-events: none !important; height: 0 !important; width: 0 !important; }'
      ].join('\n');
      (document.head || document.documentElement).appendChild(style);
    } catch (_) {}

    // Intercept network ad requests from page scripts
    try {
      var origFetch = window.fetch;
      if (typeof origFetch === 'function') {
        window.fetch = function(input) {
          var reqUrl = typeof input === 'string' ? input : (input && input.url) || '';
          if (isAdTargetUrl(reqUrl)) {
            return Promise.resolve(new Response('', { status: 204 }));
          }
          return origFetch.apply(window, arguments);
        };
      }
    } catch (_) {}

    try {
      var origXhrOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(method, url) {
        this.__atpBlockedAd = isAdTargetUrl(url);
        if (this.__atpBlockedAd) {
          return origXhrOpen.call(this, method, 'about:blank');
        }
        return origXhrOpen.apply(window === this ? window : this, arguments);
      };
      var origXhrSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function() {
        if (this.__atpBlockedAd) return;
        return origXhrSend.apply(this, arguments);
      };
    } catch (_) {}

    function sweepAdOverlays() {
      try {
        var vw = window.innerWidth || 1200;
        var vh = window.innerHeight || 800;
        var nodes = document.querySelectorAll('div, section, aside, iframe, a');
        for (var i = 0; i < nodes.length && i < 450; i++) {
          var el = nodes[i];
          if (!el || !el.isConnected) continue;
          if (el.id === '__atp_manga_clean_host' || (el.closest && el.closest('#__atp_manga_clean_host'))) continue;
          if (el.tagName === 'IFRAME') {
            var isrc = el.getAttribute('src') || '';
            if (isAdTargetUrl(isrc)) {
              el.remove();
              continue;
            }
          }
          var cs = getComputedStyle(el);
          if (!cs) continue;
          if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
          var z = parseInt(cs.zIndex || '0', 10) || 0;
          var rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;

          // Full-screen invisible clickjacking ad trap
          if (
            rect.width >= vw * 0.65 &&
            rect.height >= vh * 0.65 &&
            (parseFloat(cs.opacity || '1') < 0.15 || cs.backgroundColor === 'rgba(0, 0, 0, 0)') &&
            !el.querySelector('img, input, video, canvas')
          ) {
            el.remove();
            continue;
          }

          if (z < 50) continue;
          var links = el.querySelectorAll('a[href]');
          var hasAdHref = false;
          for (var j = 0; j < links.length; j++) {
            var h = links[j].getAttribute('href') || '';
            if (isAdTargetUrl(h)) {
              hasAdHref = true;
              break;
            }
          }
          if (hasAdHref) {
            el.remove();
            continue;
          }

          // Floating fake chat / push / corner Ad popup (e.g. "Ad" badge + Cancel/OK or "is typing")
          var txt = (el.innerText || '').trim();
          var children = el.querySelectorAll('span, div, b, small');
          var hasExactAdBadge = false;
          for (var k = 0; k < children.length && k < 25; k++) {
            var ct = (children[k].textContent || '').trim();
            if (ct === 'Ad' || ct === 'AD' || ct === 'Ads' || ct === 'Sponsored') {
              hasExactAdBadge = true;
              break;
            }
          }
          if (
            hasExactAdBadge ||
            (/is typing\.\.\.|join me!|you have \d+ message/i.test(txt) && /cancel|ok|open|chat/i.test(txt) && rect.width < vw * 0.6)
          ) {
            el.remove();
          }
        }
      } catch (_) {}
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', sweepAdOverlays, { once: true });
    } else {
      sweepAdOverlays();
    }
    setInterval(sweepAdOverlays, 900);
    try {
      var adMo = new MutationObserver(function(muts) {
        for (var i = 0; i < muts.length; i++) {
          var added = muts[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var n = added[j];
            if (n && n.nodeType === 1 && (n.tagName === 'SCRIPT' || n.tagName === 'IFRAME')) {
              var s = n.getAttribute('src') || '';
              if (isAdTargetUrl(s)) n.remove();
            }
          }
        }
        sweepAdOverlays();
      });
      adMo.observe(document.documentElement, { childList: true, subtree: true });
    } catch (_) {}
  }

  // Keep links inside clean browser window while blocking popunder ads
  try {
    var origOpen = window.open;
    window.open = function(u, t, f) {
      var s = u ? String(u).trim() : '';
      if (isAdTargetUrl(s)) {
        return null;
      }
      var feat = f ? String(f) : '';
      if (/\b(width|height|left|top|popup)\s*=/i.test(feat)) {
        return origOpen.apply(window, arguments);
      }
      if (!s || s.toLowerCase() === 'about:blank' || /^javascript:/i.test(s)) {
        return origOpen.apply(window, arguments);
      }
      try {
        var abs = new URL(s, location.href).href;
        if (isAdTargetUrl(abs)) return null;
        if (/^https?:\/\//i.test(abs)) {
          location.assign(abs);
          return window;
        }
      } catch (_) {}
      return origOpen.apply(window, arguments);
    };
  } catch (_) {}

  document.addEventListener('click', function(e) {
    var path = e.composedPath ? e.composedPath() : null;
    var target = (path && path[0]) || e.target;
    if (!target || !target.closest) return;
    var a = target.closest('a');
    if (!a) return;
    if (isAdTargetUrl(a.href || a.getAttribute('href') || '')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    var tgt = (a.getAttribute('target') || '').trim().toLowerCase();
    if (tgt && tgt !== '_self' && tgt !== '_top' && tgt !== '_parent') {
      a.setAttribute('target', '_self');
    }
  }, true);

  function cleanText(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function metaContent(sel) {
    var el = document.querySelector(sel);
    return el ? cleanText(el.getAttribute('content') || '') : '';
  }

  function pickTitle() {
    var og = metaContent('meta[property="og:title"]');
    var h1Selectors = [
      'h1[class*="title"]',
      'h1[class*="name"]',
      '[class*="comic-title"]',
      '[class*="manga-title"]',
      '[class*="book-title"]',
      '[class*="detail-title"]',
      'main h1',
      'h1'
    ];
    for (var i = 0; i < h1Selectors.length; i++) {
      var el = document.querySelector(h1Selectors[i]);
      if (el) {
        var t = cleanText(el.textContent);
        if (t && t.length >= 2 && t.length <= 160) return t;
      }
    }
    if (og && og.length >= 2) return og.slice(0, 160);
    return cleanText(document.title).slice(0, 160);
  }

  function pickAuthor() {
    var metaA = metaContent('meta[name="author"]') || metaContent('meta[property="article:author"]');
    if (metaA && metaA.length <= 80) return metaA;
    var selectors = [
      '[class*="author"] a',
      '[class*="author"]',
      '[class*="artist"] a',
      '[class*="creator"] a',
      '[data-author]'
    ];
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (el) {
        var txt = cleanText(el.textContent).replace(/^(作者|Author|Artist|原作者|画师)[：:\s]*/i, '');
        if (txt && txt.length >= 1 && txt.length <= 60) return txt;
      }
    }
    return '';
  }

  function isBadCoverSig(src, cls, alt) {
    var sig = (src + ' ' + cls + ' ' + alt).toLowerCase();
    return /avatar|logo|icon|favicon|spinner|loading|placeholder|1x1|pixel|emoji|badge|banner|ad[_-]|\\.svg(\?|$)/.test(sig);
  }

  function pickCoverInfo() {
    var bestEl = null;
    var bestUrl = '';
    var ogImg = metaContent('meta[property="og:image"]') || metaContent('meta[name="twitter:image"]');
    var coverSelectors = [
      'img[class*="cover"]',
      '[class*="cover"] img',
      '[class*="poster"] img',
      '[class*="thumb"] img',
      '[class*="detail"] img',
      '[class*="info"] img',
      'main img',
      'img'
    ];
    var bestScore = -1;
    for (var i = 0; i < coverSelectors.length; i++) {
      var list = document.querySelectorAll(coverSelectors[i]);
      for (var j = 0; j < list.length && j < 40; j++) {
        var img = list[j];
        var src = img.currentSrc || img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('src') || '';
        if (!src || /^data:image\/svg/i.test(src)) continue;
        if (isBadCoverSig(src, img.className || '', img.alt || '')) continue;
        var w = img.naturalWidth || img.clientWidth || 0;
        var h = img.naturalHeight || img.clientHeight || 0;
        if (w < 80 || h < 100) continue;
        var rect = img.getBoundingClientRect();
        if (rect.width < 60 || rect.height < 80) continue;
        var bonus = i < 4 ? 50000 : 0;
        var portraitBonus = h >= w ? 20000 : 0;
        var score = bonus + portraitBonus + Math.min(w * h, 400000);
        if (score > bestScore) {
          bestScore = score;
          bestEl = img;
          bestUrl = src;
        }
      }
      if (bestEl && i < 4) break;
    }

    var finalUrl = ogImg || bestUrl;
    if (finalUrl && !/^https?:\/\//i.test(finalUrl) && !/^data:/i.test(finalUrl)) {
      try { finalUrl = new URL(finalUrl, location.href).href; } catch (_) {}
    }

    var dataUrl = '';
    if (bestEl && bestEl.complete && bestEl.naturalWidth > 0 && bestEl.naturalHeight > 0) {
      try {
        var maxW = 220;
        var maxH = 320;
        var scale = Math.min(maxW / bestEl.naturalWidth, maxH / bestEl.naturalHeight, 1);
        var cw = Math.max(1, Math.round(bestEl.naturalWidth * scale));
        var ch = Math.max(1, Math.round(bestEl.naturalHeight * scale));
        var canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        var ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bestEl, 0, 0, cw, ch);
          var encoded = canvas.toDataURL('image/webp', 0.76);
          if (encoded && encoded.length <= 26000) {
            dataUrl = encoded;
          }
        }
      } catch (_) {
        dataUrl = '';
      }
    }

    return { coverUrl: finalUrl || '', coverDataUrl: dataUrl };
  }

  function pickTags() {
    var out = [];
    var seen = {};
    var els = document.querySelectorAll('[class*="tag"] a, .tags a, .tag, a[rel="tag"], [class*="genre"] a, [class*="category"] a');
    for (var i = 0; i < els.length && out.length < 8; i++) {
      var t = cleanText(els[i].textContent).replace(/^#/, '');
      if (t && t.length >= 1 && t.length <= 24 && !seen[t] && !/更多|全部|首页|登录|注册/.test(t)) {
        seen[t] = true;
        out.push(t);
      }
    }
    return out;
  }

  function pickStatusLabel() {
    var nodes = document.querySelectorAll('[class*="status"], [class*="state"], .badge, .label');
    for (var i = 0; i < nodes.length && i < 20; i++) {
      var txt = cleanText(nodes[i].textContent);
      if (!txt || txt.length > 24) continue;
      if (/已完结|完结|completed/i.test(txt)) return '已完结';
      if (/连载|更新中|ongoing/i.test(txt)) return '连载中';
    }
    return '';
  }

  function extractPayload() {
    var canEl = document.querySelector('link[rel="canonical"]');
    var canHref = canEl ? cleanText(canEl.getAttribute('href') || '') : '';
    var pageUrl = location.href;
    if (canHref) {
      try {
        var absCan = new URL(canHref, location.href).href;
        if (/^https?:\/\//i.test(absCan)) pageUrl = absCan;
      } catch (_) {}
    }
    var cover = pickCoverInfo();
    var desc = metaContent('meta[property="og:description"]') || metaContent('meta[name="description"]');
    if (!desc) {
      var dEl = document.querySelector('[class*="intro"], [class*="desc"], [class*="summary"]');
      if (dEl) desc = cleanText(dEl.textContent).slice(0, 400);
    }
    return {
      url: pageUrl,
      title: pickTitle(),
      author: pickAuthor(),
      coverUrl: cover.coverUrl,
      coverDataUrl: cover.coverDataUrl,
      description: desc.slice(0, 400),
      siteName: metaContent('meta[property="og:site_name"]') || location.hostname.replace(/^www\./i, ''),
      tags: pickTags(),
      statusLabel: pickStatusLabel()
    };
  }

  function mountToolbar() {
    if (document.getElementById('__atp_manga_clean_host')) return;
    var rootHost = document.createElement('div');
    rootHost.id = '__atp_manga_clean_host';
    rootHost.style.cssText = 'position:fixed!important;right:16px!important;bottom:16px!important;z-index:2147483647!important;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif!important;';
    var shadow = rootHost.attachShadow ? rootHost.attachShadow({ mode: 'open' }) : rootHost;

    var collapsed = false;
    var resetTimer = null;

    var wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:14px;background:rgba(24,24,27,0.92);backdrop-filter:blur(10px);box-shadow:0 8px 28px rgba(0,0,0,0.35);border:1px solid rgba(255,255,255,0.14);color:#fff;font-size:12px;';

    function mkIconBtn(label, title, onClick) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.title = title;
      btn.style.cssText = 'width:28px;height:28px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.08);color:#e4e4e7;cursor:pointer;font-size:13px;display:inline-flex;align-items:center;justify-content:center;padding:0;line-height:1;';
      btn.onmouseenter = function() { btn.style.background = 'rgba(255,255,255,0.18)'; };
      btn.onmouseleave = function() { btn.style.background = 'rgba(255,255,255,0.08)'; };
      btn.onclick = onClick;
      return btn;
    }

    var backBtn = mkIconBtn('←', '后退上一页', function() { history.back(); });
    var fwdBtn = mkIconBtn('→', '前进下一页', function() { history.forward(); });
    var refBtn = mkIconBtn('↻', '刷新页面', function() { location.reload(); });

    var collectBtn = document.createElement('button');
    collectBtn.type = 'button';
    collectBtn.textContent = '★ 一键收录到纯漫画';
    collectBtn.style.cssText = 'height:28px;padding:0 12px;border-radius:8px;border:none;background:linear-gradient(135deg,#ec4899,#f43f5e);color:#fff;font-weight:600;font-size:12px;cursor:pointer;white-space:nowrap;box-shadow:0 2px 10px rgba(236,72,153,0.4);';
    collectBtn.onclick = function() {
      var payload = extractPayload();
      var jsonStr = JSON.stringify(payload);
      if (jsonStr.length > 29000) {
        payload.coverDataUrl = '';
        jsonStr = JSON.stringify(payload);
      }
      collectBtn.textContent = '✓ 已收录到软件';
      collectBtn.style.background = 'linear-gradient(135deg,#10b981,#059669)';
      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(function() {
        collectBtn.textContent = '★ 一键收录到纯漫画';
        collectBtn.style.background = 'linear-gradient(135deg,#ec4899,#f43f5e)';
      }, 2200);
      window.location.href = 'https://animeshelf-collect.invalid/manga?data=' + encodeURIComponent(jsonStr);
    };

    var packBtn = document.createElement('button');
    packBtn.type = 'button';
    packBtn.textContent = '打包CBZ';
    packBtn.title = '提取当前漫画页图片并打包下载为本地 .cbz';
    packBtn.style.cssText = 'height:28px;padding:0 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.12);color:#fff;font-weight:500;font-size:11px;cursor:pointer;white-space:nowrap;';
    packBtn.onmouseenter = function() { packBtn.style.background = 'rgba(255,255,255,0.24)'; };
    packBtn.onmouseleave = function() { packBtn.style.background = 'rgba(255,255,255,0.12)'; };
    packBtn.onclick = function() {
      var imgs = Array.from(document.querySelectorAll('img'));
      var urls = [];
      var seen = {};
      for (var i = 0; i < imgs.length && urls.length < 220; i++) {
        var img = imgs[i];
        var src = img.currentSrc || img.getAttribute('data-src') || img.getAttribute('data-original') || img.src || '';
        if (!/^https?:\/\//i.test(src) || seen[src]) continue;
        if (/avatar|logo|icon|emoji|spinner|loading|banner|\.svg(\?|$)/i.test(src)) continue;
        var rect = img.getBoundingClientRect();
        var w = Math.max(rect.width || 0, img.naturalWidth || 0);
        var h = Math.max(rect.height || 0, img.naturalHeight || 0);
        if (w < 240 || h < 240) continue;
        seen[src] = true;
        urls.push(src);
      }
      var packPayload = {
        url: location.href,
        title: pickTitle(),
        urls: urls
      };
      var jsonStr = JSON.stringify(packPayload);
      if (jsonStr.length > 29000) {
        packPayload.urls = urls.slice(0, 80);
        jsonStr = JSON.stringify(packPayload);
      }
      packBtn.textContent = urls.length ? ('✓ 已传 ' + urls.length + ' 页') : '✓ 已传网址';
      setTimeout(function() { packBtn.textContent = '打包CBZ'; }, 2200);
      window.location.href = 'https://animeshelf-collect.invalid/pack-cbz?data=' + encodeURIComponent(jsonStr);
    };

    var toggleBtn = mkIconBtn('—', '收起浮窗', function() {
      collapsed = !collapsed;
      if (collapsed) {
        backBtn.style.display = 'none';
        fwdBtn.style.display = 'none';
        refBtn.style.display = 'none';
        collectBtn.style.display = 'none';
        packBtn.style.display = 'none';
        toggleBtn.textContent = '★ 收录';
        toggleBtn.style.width = 'auto';
        toggleBtn.style.padding = '0 10px';
        toggleBtn.title = '展开漫画纯净窗工具栏';
      } else {
        backBtn.style.display = 'inline-flex';
        fwdBtn.style.display = 'inline-flex';
        refBtn.style.display = 'inline-flex';
        collectBtn.style.display = 'inline-flex';
        packBtn.style.display = 'inline-flex';
        toggleBtn.textContent = '—';
        toggleBtn.style.width = '28px';
        toggleBtn.style.padding = '0';
        toggleBtn.title = '收起浮窗';
      }
    });

    wrap.appendChild(backBtn);
    wrap.appendChild(fwdBtn);
    wrap.appendChild(refBtn);
    wrap.appendChild(collectBtn);
    wrap.appendChild(packBtn);
    wrap.appendChild(toggleBtn);
    shadow.appendChild(wrap);
    (document.body || document.documentElement).appendChild(rootHost);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountToolbar, { once: true });
  } else {
    mountToolbar();
  }
  setInterval(function() {
    if ((document.body || document.documentElement) && !document.getElementById('__atp_manga_clean_host')) {
      mountToolbar();
    }
  }, 1500);
})();
"#;
    tmpl.replace("__ATP_ADBLOCK__", adblock_flag)
}

const MANGA_CLEAN_EXT_CFG_NAME: &str = "manga_clean_ext_config.json";
const MANGA_SYNCED_COOKIES_NAME: &str = "manga_synced_cookies.json";

static MANGA_CLEAN_EXT_WARN: std::sync::OnceLock<std::sync::Mutex<Option<String>>> =
    std::sync::OnceLock::new();

fn set_manga_clean_ext_warning(msg: Option<String>) {
    let lock = MANGA_CLEAN_EXT_WARN.get_or_init(|| std::sync::Mutex::new(None));
    if let Ok(mut guard) = lock.lock() {
        *guard = msg;
    }
}

fn get_manga_clean_ext_warning() -> Option<String> {
    let lock = MANGA_CLEAN_EXT_WARN.get_or_init(|| std::sync::Mutex::new(None));
    lock.lock().ok().and_then(|g| g.clone())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MangaCleanExtensionConfig {
    pub auto_sync_browser_exts: bool,
    pub adblock_enabled: bool,
    pub disabled_ids: Vec<String>,
    pub force_enabled_ids: Vec<String>,
    pub extra_dirs: Vec<String>,
}

impl Default for MangaCleanExtensionConfig {
    fn default() -> Self {
        Self {
            auto_sync_browser_exts: true,
            adblock_enabled: true,
            disabled_ids: Vec::new(),
            force_enabled_ids: Vec::new(),
            extra_dirs: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedBrowserExtension {
    pub id: String,
    pub name: String,
    pub version: String,
    pub manifest_version: u32,
    pub compatible: bool,
    pub compat_note: String,
    pub source_browser: String,
    pub source_path: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaCleanExtensionsOverview {
    pub auto_sync_browser_exts: bool,
    pub adblock_enabled: bool,
    pub disabled_ids: Vec<String>,
    pub force_enabled_ids: Vec<String>,
    pub extra_dirs: Vec<String>,
    pub stage_dir: String,
    pub ext_load_warning: Option<String>,
    pub extensions: Vec<DetectedBrowserExtension>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncedMangaCookie {
    pub name: String,
    pub value: String,
    #[serde(default)]
    pub domain: String,
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub secure: bool,
    #[serde(default)]
    pub http_only: bool,
    #[serde(default)]
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncedCookieDomainSummary {
    pub domain: String,
    pub count: usize,
    pub updated_at: u64,
}

fn resolve_manga_clean_webview_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = resolve_storage_dir(app)?.join("MangaCleanWebView2Data");
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建漫画纯净窗数据目录: {e}"))?;
    Ok(dir)
}

fn resolve_manga_clean_ext_stage_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = resolve_storage_dir(app)?.join("MangaCleanExtensions");
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建纯净窗扩展暂存目录: {e}"))?;
    Ok(dir)
}

fn read_manga_clean_ext_cfg(app: &tauri::AppHandle) -> MangaCleanExtensionConfig {
    let Ok(dir) = resolve_storage_dir(app) else {
        return MangaCleanExtensionConfig::default();
    };
    let path = dir.join(MANGA_CLEAN_EXT_CFG_NAME);
    if let Ok(raw) = fs::read_to_string(path) {
        if let Ok(cfg) = serde_json::from_str::<MangaCleanExtensionConfig>(&raw) {
            return cfg;
        }
    }
    MangaCleanExtensionConfig::default()
}

fn is_skipped_chromium_builtin_ext_id(id: &str) -> bool {
    matches!(
        id,
        "ghbmnnjooekpmoecnnnilnnbdlolhkhi"
            | "pkedcjkdefgpdelpbcmbmeomcjbeemfm"
            | "nmmhkkegccagdldgiimedpiccmgmieda"
            | "apdfllckaahabafndbhieahigkjlhalf"
            | "aapocclcgogkmnckokdopfmhonfmgoek"
            | "aohghmighlieiainnegkcijnfilokake"
            | "felcaaldnbdncclmgdcncolpebgiejap"
            | "pjkljhegncpnkpknbcohdijeoejaedia"
            | "blpcfgokakmgnkcojhhkbfbldkacnbeo"
            | "kmendfapggjehodndflmmgagdbamhnfd"
            | "ahfgeienlihckogmohjhadlkjgocpleb"
            | "mhjfbmdgcfjbbpaeojofohoefgiehjai"
            | "neajdppkdcdipfabeoofebfddakdcjhd"
    )
}

fn resolve_extension_localized_name(ext_root: &Path, raw_name: &str) -> String {
    let trimmed = raw_name.trim();
    if let Some(inner) = trimmed
        .strip_prefix("__MSG_")
        .and_then(|s| s.strip_suffix("__"))
    {
        let key_lower = inner.to_ascii_lowercase();
        let locale_candidates = ["zh_CN", "zh-CN", "zh", "en", "en_US"];
        for loc in locale_candidates {
            let msg_path = ext_root.join("_locales").join(loc).join("messages.json");
            if let Ok(bytes) = fs::read(&msg_path) {
                if let Ok(serde_json::Value::Object(map)) = serde_json::from_slice(&bytes) {
                    for (k, v) in map {
                        if k.to_ascii_lowercase() == key_lower {
                            if let Some(msg) = v.get("message").and_then(|m| m.as_str()) {
                                let clean = msg.trim();
                                if !clean.is_empty() {
                                    return clean.to_string();
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    trimmed.to_string()
}

struct ParsedExtManifestMeta {
    name: String,
    version: String,
    manifest_version: u32,
    compatible: bool,
    compat_note: String,
}

fn parse_extension_manifest_meta(ext_root: &Path, fallback_id: &str) -> Option<ParsedExtManifestMeta> {
    let manifest_path = ext_root.join("manifest.json");
    let bytes = fs::read(&manifest_path).ok()?;
    let val: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    // Skip browser theme packs, legacy apps, or browser newtab/override extensions that WebView2 cannot load
    if val.get("theme").is_some()
        || val.get("app").is_some()
        || val.get("chrome_url_overrides").is_some()
        || val.get("nacl_modules").is_some()
    {
        return None;
    }
    let raw_name = val.get("name").and_then(|v| v.as_str()).unwrap_or(fallback_id);
    let name = resolve_extension_localized_name(ext_root, raw_name);
    let version = val
        .get("version")
        .and_then(|v| v.as_str())
        .unwrap_or("1.0")
        .trim()
        .to_string();
    let manifest_version = val
        .get("manifest_version")
        .and_then(|v| v.as_u64())
        .unwrap_or(2) as u32;

    let mut has_blocking_web_request = false;
    if let Some(perms) = val.get("permissions").and_then(|p| p.as_array()) {
        for p in perms {
            if let Some(ps) = p.as_str() {
                if ps == "webRequestBlocking" {
                    has_blocking_web_request = true;
                }
            }
        }
    }

    let (compatible, compat_note) = if manifest_version >= 3 {
        (true, "MV3 · WebView2 兼容".to_string())
    } else if has_blocking_web_request {
        (
            false,
            "MV2 阻塞扩展 · Edge WebView2 已限制老版去广告接口，推荐改用 uBlock Origin Lite (MV3) 或使用内置去广告".to_string(),
        )
    } else {
        (
            false,
            "MV2 扩展 · 新版 WebView2 可能不兼容，默认不自动加载（可手动勾选尝试）".to_string(),
        )
    };

    Some(ParsedExtManifestMeta {
        name: if name.is_empty() {
            fallback_id.to_string()
        } else {
            name
        },
        version,
        manifest_version,
        compatible,
        compat_note,
    })
}

fn version_sort_key(ver: &str) -> Vec<u32> {
    ver.split('.')
        .map(|seg| seg.parse::<u32>().unwrap_or(0))
        .collect()
}

fn discover_installed_browser_extensions() -> Vec<DetectedBrowserExtension> {
    let mut out = Vec::new();
    let mut seen_ids = std::collections::HashSet::new();

    #[cfg(target_os = "windows")]
    if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
        let base = PathBuf::from(local_app_data);
        let browsers: &[(&str, &[&str])] = &[
            ("Microsoft Edge", &["Microsoft", "Edge", "User Data"]),
            ("Brave 浏览器", &["BraveSoftware", "Brave-Browser", "User Data"]),
            ("Google Chrome", &["Google", "Chrome", "User Data"]),
        ];
        let profiles = ["Default", "Profile 1", "Profile 2", "Profile 3", "Profile 4"];

        for (browser_name, rel_parts) in browsers {
            let mut user_data = base.clone();
            for p in *rel_parts {
                user_data.push(p);
            }
            if !user_data.is_dir() {
                continue;
            }
            for prof in profiles {
                let ext_root = user_data.join(prof).join("Extensions");
                if !ext_root.is_dir() {
                    continue;
                }
                let Ok(ext_entries) = fs::read_dir(&ext_root) else {
                    continue;
                };
                for entry in ext_entries.flatten() {
                    let ext_id_path = entry.path();
                    if !ext_id_path.is_dir() {
                        continue;
                    }
                    let ext_id = entry.file_name().to_string_lossy().to_string();
                    if ext_id.is_empty()
                        || is_skipped_chromium_builtin_ext_id(&ext_id)
                        || seen_ids.contains(&ext_id)
                    {
                        continue;
                    }
                    let Ok(ver_entries) = fs::read_dir(&ext_id_path) else {
                        continue;
                    };
                    let mut best_ver: Option<(Vec<u32>, PathBuf)> = None;
                    for ve in ver_entries.flatten() {
                        let vp = ve.path();
                        if vp.is_dir() && vp.join("manifest.json").is_file() {
                            let vstr = ve.file_name().to_string_lossy().to_string();
                            let vkey = version_sort_key(&vstr);
                            if best_ver
                                .as_ref()
                                .map(|(cur, _)| vkey > *cur)
                                .unwrap_or(true)
                            {
                                best_ver = Some((vkey, vp));
                            }
                        }
                    }
                    if let Some((_, ver_dir)) = best_ver {
                        if let Some(meta) = parse_extension_manifest_meta(&ver_dir, &ext_id) {
                            seen_ids.insert(ext_id.clone());
                            out.push(DetectedBrowserExtension {
                                id: ext_id,
                                name: meta.name,
                                version: meta.version,
                                manifest_version: meta.manifest_version,
                                compatible: meta.compatible,
                                compat_note: meta.compat_note,
                                source_browser: (*browser_name).to_string(),
                                source_path: ver_dir.to_string_lossy().to_string(),
                                enabled: meta.compatible,
                            });
                        }
                    }
                }
            }
        }
    }

    out
}

fn copy_dir_recursive_clean(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("创建目录失败 {}: {e}", dst.display()))?;
    let entries = fs::read_dir(src).map_err(|e| format!("读取扩展目录失败 {}: {e}", src.display()))?;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str == "_metadata" {
            continue;
        }
        let sp = entry.path();
        let dp = dst.join(&name);
        if sp.is_dir() {
            copy_dir_recursive_clean(&sp, &dp)?;
        } else if sp.is_file() {
            let _ = fs::copy(&sp, &dp);
        }
    }
    Ok(())
}

fn sync_manga_clean_extensions_stage_dir(
    app: &tauri::AppHandle,
) -> (Option<PathBuf>, Vec<DetectedBrowserExtension>, MangaCleanExtensionConfig) {
    let cfg = read_manga_clean_ext_cfg(app);
    let mut detected = discover_installed_browser_extensions();
    for item in &mut detected {
        item.enabled = if !cfg.auto_sync_browser_exts {
            false
        } else if item.compatible {
            !cfg.disabled_ids.contains(&item.id)
        } else {
            cfg.force_enabled_ids.contains(&item.id)
        };
    }

    for extra in &cfg.extra_dirs {
        let ep = PathBuf::from(extra.trim());
        if ep.is_dir() && ep.join("manifest.json").is_file() {
            let folder_id = format!(
                "custom_{}",
                sanitize_asmr_segment(
                    &ep.file_name()
                        .map(|s| s.to_string_lossy().to_string())
                        .unwrap_or_else(|| "ext".to_string()),
                    "ext"
                )
            );
            if let Some(meta) = parse_extension_manifest_meta(&ep, &folder_id) {
                let enabled = !cfg.disabled_ids.contains(&folder_id);
                detected.push(DetectedBrowserExtension {
                    id: folder_id,
                    name: meta.name,
                    version: meta.version,
                    manifest_version: meta.manifest_version,
                    compatible: meta.compatible,
                    compat_note: meta.compat_note,
                    source_browser: "自定义目录".to_string(),
                    source_path: ep.to_string_lossy().to_string(),
                    enabled,
                });
            }
        }
    }

    let Ok(stage_dir) = resolve_manga_clean_ext_stage_dir(app) else {
        return (None, detected, cfg);
    };

    let mut active_folders = std::collections::HashSet::new();
    for ext in &detected {
        if !ext.enabled {
            continue;
        }
        let sub_name = sanitize_asmr_segment(&ext.id, "ext");
        active_folders.insert(sub_name.clone());
        let dst = stage_dir.join(&sub_name);
        let marker = dst.join(".atp_ext_ver");
        let cur_ver = fs::read_to_string(&marker).unwrap_or_default();
        if cur_ver.trim() != ext.version || !dst.join("manifest.json").is_file() {
            let _ = remove_dir_best_effort(&dst);
            if copy_dir_recursive_clean(Path::new(&ext.source_path), &dst).is_ok() {
                let _ = fs::write(&marker, ext.version.as_bytes());
            }
        }
    }

    if let Ok(entries) = fs::read_dir(&stage_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let fname = entry.file_name().to_string_lossy().to_string();
                let keep_manual = !detected.iter().any(|d| sanitize_asmr_segment(&d.id, "ext") == fname)
                    && p.join("manifest.json").is_file()
                    && !p.join(".atp_ext_ver").exists();
                if !active_folders.contains(&fname) && !keep_manual {
                    let _ = remove_dir_best_effort(&p);
                }
            }
        }
    }

    let mut has_any = false;
    if let Ok(entries) = fs::read_dir(&stage_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() && p.join("manifest.json").is_file() {
                has_any = true;
                break;
            }
        }
    }

    (if has_any { Some(stage_dir) } else { None }, detected, cfg)
}

fn load_synced_manga_cookies(app: &tauri::AppHandle) -> Vec<SyncedMangaCookie> {
    let Ok(dir) = resolve_storage_dir(app) else {
        return Vec::new();
    };
    let path = dir.join(MANGA_SYNCED_COOKIES_NAME);
    if let Ok(raw) = fs::read_to_string(path) {
        if let Ok(list) = serde_json::from_str::<Vec<SyncedMangaCookie>>(&raw) {
            return list;
        }
    }
    Vec::new()
}

fn save_synced_manga_cookies(app: &tauri::AppHandle, cookies: &[SyncedMangaCookie]) -> Result<(), String> {
    let dir = resolve_storage_dir(app)?;
    let path = dir.join(MANGA_SYNCED_COOKIES_NAME);
    let raw = serde_json::to_string_pretty(cookies).map_err(|e| format!("序列化 Cookie 失败: {e}"))?;
    fs::write(&path, raw.as_bytes()).map_err(|e| format!("写入 Cookie 缓存失败: {e}"))?;
    Ok(())
}

fn merge_synced_manga_cookies(
    app: &tauri::AppHandle,
    incoming: Vec<SyncedMangaCookie>,
) -> Result<usize, String> {
    if incoming.is_empty() {
        return Ok(0);
    }
    let mut existing = load_synced_manga_cookies(app);
    let now_ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut added = 0usize;
    for mut item in incoming {
        let name = item.name.trim().to_string();
        let domain = item.domain.trim().to_ascii_lowercase();
        if name.is_empty() || domain.is_empty() {
            continue;
        }
        item.name = name;
        item.domain = domain;
        if item.path.trim().is_empty() {
            item.path = "/".to_string();
        }
        if item.updated_at == 0 {
            item.updated_at = now_ts;
        }
        existing.retain(|c| {
            !(c.name == item.name
                && c.domain.trim_start_matches('.') == item.domain.trim_start_matches('.')
                && c.path == item.path)
        });
        existing.push(item);
        added += 1;
    }
    if added > 0 {
        save_synced_manga_cookies(app, &existing)?;
    }
    Ok(added)
}

fn cookie_matches_host(cookie_domain: &str, host: &str) -> bool {
    let d = cookie_domain.trim().trim_start_matches('.').to_ascii_lowercase();
    let h = host.trim().to_ascii_lowercase();
    if d.is_empty() || h.is_empty() {
        return false;
    }
    h == d || h.ends_with(&format!(".{d}")) || d.ends_with(&format!(".{h}"))
}

fn apply_synced_cookies_to_webview_window(
    app: &tauri::AppHandle,
    win: &tauri::WebviewWindow,
    target_url: &str,
) -> usize {
    let cookies = load_synced_manga_cookies(app);
    if cookies.is_empty() {
        return 0;
    }
    let target_host = tauri::Url::parse(target_url)
        .ok()
        .and_then(|u| u.host_str().map(|s| s.to_ascii_lowercase()))
        .unwrap_or_default();

    let mut applied = 0usize;
    for c in cookies {
        if c.name.trim().is_empty() {
            continue;
        }
        if !target_host.is_empty() && !cookie_matches_host(&c.domain, &target_host) {
            continue;
        }
        let mut ck = tauri::webview::cookie::Cookie::new(c.name, c.value);
        let dom = c.domain.trim();
        if !dom.is_empty() {
            ck.set_domain(dom.to_string());
        }
        let path = if c.path.trim().is_empty() { "/" } else { c.path.trim() };
        ck.set_path(path.to_string());
        ck.set_secure(Some(c.secure));
        ck.set_http_only(Some(c.http_only));
        if win.set_cookie(ck).is_ok() {
            applied += 1;
        }
    }
    applied
}

#[tauri::command]
fn cmd_list_manga_clean_extensions(app: tauri::AppHandle) -> MangaCleanExtensionsOverview {
    let (staged, detected, cfg) = sync_manga_clean_extensions_stage_dir(&app);
    let stage_dir_str = staged
        .or_else(|| resolve_manga_clean_ext_stage_dir(&app).ok())
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    MangaCleanExtensionsOverview {
        auto_sync_browser_exts: cfg.auto_sync_browser_exts,
        adblock_enabled: cfg.adblock_enabled,
        disabled_ids: cfg.disabled_ids,
        force_enabled_ids: cfg.force_enabled_ids,
        extra_dirs: cfg.extra_dirs,
        stage_dir: stage_dir_str,
        ext_load_warning: get_manga_clean_ext_warning(),
        extensions: detected,
    }
}

#[tauri::command]
fn cmd_save_manga_clean_extensions_cfg(
    app: tauri::AppHandle,
    auto_sync_browser_exts: bool,
    adblock_enabled: Option<bool>,
    disabled_ids: Vec<String>,
    force_enabled_ids: Option<Vec<String>>,
    extra_dirs: Vec<String>,
) -> Result<MangaCleanExtensionsOverview, String> {
    let dir = resolve_storage_dir(&app)?;
    let prev = read_manga_clean_ext_cfg(&app);
    let cfg = MangaCleanExtensionConfig {
        auto_sync_browser_exts,
        adblock_enabled: adblock_enabled.unwrap_or(prev.adblock_enabled),
        disabled_ids,
        force_enabled_ids: force_enabled_ids.unwrap_or(prev.force_enabled_ids),
        extra_dirs,
    };
    let raw = serde_json::to_string_pretty(&cfg).map_err(|e| format!("保存扩展配置失败: {e}"))?;
    fs::write(dir.join(MANGA_CLEAN_EXT_CFG_NAME), raw.as_bytes())
        .map_err(|e| format!("写入扩展配置失败: {e}"))?;
    Ok(cmd_list_manga_clean_extensions(app))
}

#[tauri::command]
fn cmd_open_manga_clean_extensions_dir(app: tauri::AppHandle) -> Result<String, String> {
    let (_, _, _) = sync_manga_clean_extensions_stage_dir(&app);
    let dir = resolve_manga_clean_ext_stage_dir(&app)?;
    open_path_with_os(&dir)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn cmd_get_manga_synced_cookies_summary(app: tauri::AppHandle) -> Vec<SyncedCookieDomainSummary> {
    let cookies = load_synced_manga_cookies(&app);
    let mut map: std::collections::BTreeMap<String, (usize, u64)> = std::collections::BTreeMap::new();
    for c in cookies {
        let dom = c.domain.trim().trim_start_matches('.').to_string();
        if dom.is_empty() {
            continue;
        }
        let entry = map.entry(dom).or_insert((0, 0));
        entry.0 += 1;
        if c.updated_at > entry.1 {
            entry.1 = c.updated_at;
        }
    }
    map.into_iter()
        .map(|(domain, (count, updated_at))| SyncedCookieDomainSummary {
            domain,
            count,
            updated_at,
        })
        .collect()
}

#[tauri::command]
fn cmd_import_manga_cookies(
    app: tauri::AppHandle,
    url: String,
    raw_cookies: String,
) -> Result<usize, String> {
    let parsed_url = tauri::Url::parse(url.trim()).map_err(|_| "请先填写有效的网站网址（如 https://mangadex.org）".to_string())?;
    let host = parsed_url
        .host_str()
        .ok_or_else(|| "无法解析目标网站域名".to_string())?
        .to_ascii_lowercase();
    let trimmed = raw_cookies.trim();
    if trimmed.is_empty() {
        return Err("请粘贴浏览器导出的 Cookie JSON 或 Cookie 请求头字符串".to_string());
    }

    let now_ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let mut parsed_list: Vec<SyncedMangaCookie> = Vec::new();
    if trimmed.starts_with('[') || trimmed.starts_with('{') {
        let val: serde_json::Value =
            serde_json::from_str(trimmed).map_err(|_| "Cookie JSON 格式无法解析".to_string())?;
        let arr = if let Some(a) = val.as_array() {
            a.clone()
        } else if let Some(a) = val.get("cookies").and_then(|v| v.as_array()) {
            a.clone()
        } else {
            vec![val]
        };
        for item in arr {
            let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let value = item.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if name.is_empty() {
                continue;
            }
            let domain = item
                .get("domain")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&host)
                .to_string();
            let path = item
                .get("path")
                .and_then(|v| v.as_str())
                .unwrap_or("/")
                .to_string();
            let secure = item.get("secure").and_then(|v| v.as_bool()).unwrap_or(true);
            let http_only = item
                .get("httpOnly")
                .or_else(|| item.get("http_only"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            parsed_list.push(SyncedMangaCookie {
                name,
                value,
                domain,
                path,
                secure,
                http_only,
                updated_at: now_ts,
            });
        }
    } else {
        let clean_header = trimmed
            .strip_prefix("Cookie:")
            .or_else(|| trimmed.strip_prefix("cookie:"))
            .unwrap_or(trimmed);
        for part in clean_header.split(';') {
            let seg = part.trim();
            if let Some((k, v)) = seg.split_once('=') {
                let name = k.trim().to_string();
                if !name.is_empty() {
                    parsed_list.push(SyncedMangaCookie {
                        name,
                        value: v.trim().to_string(),
                        domain: host.clone(),
                        path: "/".to_string(),
                        secure: true,
                        http_only: false,
                        updated_at: now_ts,
                    });
                }
            }
        }
    }

    if parsed_list.is_empty() {
        return Err("未在输入内容中识别到有效的 Cookie 键值".to_string());
    }

    let saved = merge_synced_manga_cookies(&app, parsed_list)?;
    if let Some(win) = app.get_webview_window("manga-clean-browser") {
        let _ = apply_synced_cookies_to_webview_window(&app, &win, url.trim());
    }
    Ok(saved)
}

#[tauri::command]
fn cmd_clear_manga_synced_cookies(app: tauri::AppHandle, domain: Option<String>) -> Result<(), String> {
    let Some(dom) = domain.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
        return save_synced_manga_cookies(&app, &[]);
    };
    let clean_dom = dom.trim_start_matches('.').to_ascii_lowercase();
    let mut cookies = load_synced_manga_cookies(&app);
    cookies.retain(|c| c.domain.trim_start_matches('.').to_ascii_lowercase() != clean_dom);
    save_synced_manga_cookies(&app, &cookies)
}

#[tauri::command]
async fn cmd_open_manga_clean_window(
    app: tauri::AppHandle,
    url: String,
    title: String,
) -> Result<(), String> {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return Err("仅支持打开 http/https 漫画网页".to_string());
    }
    let parsed_url: tauri::Url = trimmed
        .parse()
        .map_err(|e| format!("漫画网站地址解析失败: {e}"))?;

    let win_title = if title.trim().is_empty() {
        "追番养肥看板 · 纯漫画纯净浏览窗".to_string()
    } else {
        format!("纯漫画纯净浏览 · {}", title.trim())
    };

    let label = "manga-clean-browser";
    if let Some(existing) = app.get_webview_window(label) {
        let _ = apply_synced_cookies_to_webview_window(&app, &existing, trimmed);
        existing
            .navigate(parsed_url)
            .map_err(|e| format!("跳转漫画页面失败: {e}"))?;
        let _ = existing.set_title(&win_title);
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let (staged_ext_dir, _, ext_cfg) = sync_manga_clean_extensions_stage_dir(&app);
    let adblock_enabled = ext_cfg.adblock_enabled;
    let clean_script = manga_clean_collect_script(adblock_enabled);
    let clean_webview_dir = resolve_manga_clean_webview_data_dir(&app)
        .or_else(|_| resolve_webview_data_dir(&app))
        .ok();

    let build_clean_win = |with_exts: bool| -> Result<tauri::WebviewWindow, tauri::Error> {
        let app_for_nav = app.clone();
        let app_for_new_win = app.clone();
        let label_for_new_win = label.to_string();

        let mut builder = tauri::WebviewWindowBuilder::new(
            &app,
            label,
            tauri::WebviewUrl::External(parsed_url.clone()),
        )
        .title(&win_title)
        .inner_size(1240.0, 820.0)
        .min_inner_size(640.0, 480.0)
        .center()
        .initialization_script(&clean_script)
        .on_navigation(move |nav_url| {
            if nav_url.host_str() == Some("animeshelf-collect.invalid") {
                if let Some(query) = nav_url.query() {
                    let is_pack = nav_url.path().contains("pack-cbz");
                    for pair in query.split('&') {
                        if let Some(raw_data) = pair.strip_prefix("data=") {
                            let decoded = percent_decode_utf8(raw_data);
                            if is_pack {
                                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&decoded) {
                                    let _ = app_for_nav.emit_to("main", "manga-clean-window-pack", &val);
                                }
                            } else if let Ok(payload) = serde_json::from_str::<MangaCleanWindowCollect>(&decoded) {
                                if let Ok(mut guard) = pending_manga_collects_queue().lock() {
                                    guard.push(payload.clone());
                                }
                                let _ = app_for_nav.emit_to("main", "manga-clean-window-collect", &payload);
                            }
                            break;
                        }
                    }
                }
                return false;
            }
            if adblock_enabled && is_manga_ad_url(nav_url.as_str()) {
                return false;
            }
            true
        })
        .on_new_window(move |new_url, _features| {
            let s = new_url.as_str();
            if (s.starts_with("http://") || s.starts_with("https://"))
                && !(adblock_enabled && is_manga_ad_url(s))
            {
                let app_c = app_for_new_win.clone();
                let lbl = label_for_new_win.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(win) = app_c.get_webview_window(&lbl) {
                        let _ = win.navigate(new_url);
                    }
                });
            }
            tauri::webview::NewWindowResponse::Deny
        })
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0")
        .browser_extensions_enabled(with_exts);

        if with_exts {
            if let Some(ext_dir) = &staged_ext_dir {
                builder = builder.extensions_path(ext_dir);
            }
        }
        if let Some(wdir) = &clean_webview_dir {
            builder = builder.data_directory(wdir.clone());
        }
        builder.build()
    };

    let want_exts = ext_cfg.auto_sync_browser_exts || staged_ext_dir.is_some();
    let win = match build_clean_win(want_exts) {
        Ok(w) => {
            set_manga_clean_ext_warning(None);
            w
        }
        Err(err) => {
            if want_exts {
                set_manga_clean_ext_warning(Some(format!(
                    "部分勾选的浏览器扩展与 WebView2 不兼容，本次已安全降级为无外挂扩展模式（{err}）；可取消勾选不兼容扩展后重开纯净窗。"
                )));
            }
            build_clean_win(false).map_err(|e| format!("创建纯漫画纯净窗口失败: {e}"))?
        }
    };

    let injected = apply_synced_cookies_to_webview_window(&app, &win, trimmed);
    if injected > 0 {
        let _ = win.navigate(parsed_url);
    }

    Ok(())
}

#[tauri::command]
fn cmd_take_pending_manga_clean_collects() -> Vec<MangaCleanWindowCollect> {
    if let Ok(mut guard) = pending_manga_collects_queue().lock() {
        std::mem::take(&mut *guard)
    } else {
        Vec::new()
    }
}

mod manga_collect_bridge {
    use super::{pending_manga_collects_queue, MangaCleanWindowCollect};
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::OnceLock;
    use tauri::{AppHandle, Emitter};

    static BRIDGE_PORT: OnceLock<u16> = OnceLock::new();

    pub fn current_port() -> u16 {
        *BRIDGE_PORT.get().unwrap_or(&47921)
    }

    fn write_cors_response(
        stream: &mut std::net::TcpStream,
        status: &str,
        content_type: &str,
        body: &[u8],
    ) {
        let header = format!(
            "HTTP/1.1 {status}\r\n\
             Content-Type: {content_type}\r\n\
             Content-Length: {}\r\n\
             Access-Control-Allow-Origin: *\r\n\
             Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
             Access-Control-Allow-Headers: Content-Type\r\n\
             Access-Control-Allow-Private-Network: true\r\n\
             Access-Control-Max-Age: 86400\r\n\
             Cache-Control: no-store\r\n\
             Connection: close\r\n\r\n",
            body.len()
        );
        let _ = stream.write_all(header.as_bytes());
        if !body.is_empty() {
            let _ = stream.write_all(body);
        }
    }

    fn handle_client(mut stream: std::net::TcpStream, app: &AppHandle, active_port: u16) {
        let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));
        let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(5)));

        let mut reader = match stream.try_clone() {
            Ok(cloned) => BufReader::new(cloned),
            Err(_) => return,
        };

        let mut req_line = String::new();
        if reader.read_line(&mut req_line).unwrap_or(0) == 0 {
            return;
        }
        let mut parts = req_line.trim().split_whitespace();
        let method = parts.next().unwrap_or("").to_ascii_uppercase();
        let path_raw = parts.next().unwrap_or("/");
        let path_only = path_raw.split('?').next().unwrap_or("/");

        let mut content_len: usize = 0;
        loop {
            let mut line = String::new();
            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        break;
                    }
                    if let Some((k, v)) = trimmed.split_once(':') {
                        if k.trim().eq_ignore_ascii_case("content-length") {
                            content_len = v.trim().parse::<usize>().unwrap_or(0);
                        }
                    }
                }
            }
        }

        if method == "OPTIONS" {
            write_cors_response(&mut stream, "204 No Content", "text/plain; charset=utf-8", b"");
            return;
        }

        if method == "GET" && path_only == "/ping" {
            let body = format!(r#"{{"ok":true,"port":{active_port}}}"#);
            write_cors_response(
                &mut stream,
                "200 OK",
                "application/json; charset=utf-8",
                body.as_bytes(),
            );
            return;
        }

        if method == "POST" && path_only == "/collect-manga" {
            if content_len == 0 || content_len > 768 * 1024 {
                write_cors_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json; charset=utf-8",
                    br#"{"ok":false,"error":"invalid payload size"}"#,
                );
                return;
            }
            let mut buf = vec![0u8; content_len];
            if reader.read_exact(&mut buf).is_err() {
                write_cors_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json; charset=utf-8",
                    br#"{"ok":false,"error":"incomplete body"}"#,
                );
                return;
            }
            let Ok(payload) = serde_json::from_slice::<MangaCleanWindowCollect>(&buf) else {
                write_cors_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json; charset=utf-8",
                    br#"{"ok":false,"error":"invalid json"}"#,
                );
                return;
            };
            let url_lower = payload.url.trim().to_ascii_lowercase();
            if !url_lower.starts_with("http://") && !url_lower.starts_with("https://") {
                write_cors_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json; charset=utf-8",
                    br#"{"ok":false,"error":"invalid url"}"#,
                );
                return;
            }

            if let Ok(mut guard) = pending_manga_collects_queue().lock() {
                guard.push(payload.clone());
            }
            let _ = app.emit_to("main", "manga-clean-window-collect", &payload);

            write_cors_response(
                &mut stream,
                "200 OK",
                "application/json; charset=utf-8",
                br#"{"ok":true}"#,
            );
            return;
        }

        if method == "POST" && path_only == "/sync-cookies" {
            if content_len == 0 || content_len > 1024 * 1024 {
                write_cors_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json; charset=utf-8",
                    br#"{"ok":false,"error":"invalid cookie payload size"}"#,
                );
                return;
            }
            let mut buf = vec![0u8; content_len];
            if reader.read_exact(&mut buf).is_err() {
                write_cors_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json; charset=utf-8",
                    br#"{"ok":false,"error":"incomplete body"}"#,
                );
                return;
            }
            let Ok(val) = serde_json::from_slice::<serde_json::Value>(&buf) else {
                write_cors_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json; charset=utf-8",
                    br#"{"ok":false,"error":"invalid json"}"#,
                );
                return;
            };
            let target_url = val.get("url").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let raw_arr = val
                .get("cookies")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let now_ts = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let mut parsed: Vec<super::SyncedMangaCookie> = Vec::new();
            for item in raw_arr {
                let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                let value = item.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let domain = item.get("domain").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                if name.is_empty() || domain.is_empty() {
                    continue;
                }
                parsed.push(super::SyncedMangaCookie {
                    name,
                    value,
                    domain,
                    path: item.get("path").and_then(|v| v.as_str()).unwrap_or("/").to_string(),
                    secure: item.get("secure").and_then(|v| v.as_bool()).unwrap_or(false),
                    http_only: item
                        .get("httpOnly")
                        .or_else(|| item.get("http_only"))
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false),
                    updated_at: now_ts,
                });
            }
            let saved = super::merge_synced_manga_cookies(app, parsed).unwrap_or(0);
            if let Some(win) = tauri::Manager::get_webview_window(app, "manga-clean-browser") {
                let _ = super::apply_synced_cookies_to_webview_window(app, &win, &target_url);
            }
            let _ = app.emit_to(
                "main",
                "manga-clean-cookies-synced",
                serde_json::json!({ "url": target_url, "saved": saved }),
            );
            let body = format!(r#"{{"ok":true,"saved":{saved}}}"#);
            write_cors_response(
                &mut stream,
                "200 OK",
                "application/json; charset=utf-8",
                body.as_bytes(),
            );
            return;
        }

        write_cors_response(
            &mut stream,
            "404 Not Found",
            "application/json; charset=utf-8",
            br#"{"ok":false,"error":"not found"}"#,
        );
    }

    pub fn ensure_started(app: AppHandle) {
        if BRIDGE_PORT.get().is_some() {
            return;
        }
        let mut bound: Option<(TcpListener, u16)> = None;
        for port in 47921..=47928 {
            if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
                bound = Some((listener, port));
                break;
            }
        }
        let Some((listener, port)) = bound else {
            return;
        };
        let _ = BRIDGE_PORT.set(port);
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let app_c = app.clone();
                std::thread::spawn(move || handle_client(stream, &app_c, port));
            }
        });
    }
}

#[tauri::command]
fn cmd_get_manga_collect_bridge_port() -> u16 {
    manga_collect_bridge::current_port()
}

fn open_path_with_os(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(path)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("无法打开目录: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("无法打开目录: {e}"))?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("无法打开目录: {e}"))?;
        return Ok(());
    }
}

#[tauri::command]
async fn cmd_open_local_target(path: String, action: String, exe: String) -> Result<(), String> {
    let trimmed_path = path.trim();
    if trimmed_path.is_empty() {
        return Err("路径不能为空".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        match action.as_str() {
            "reveal" => {
                Command::new("explorer.exe")
                    .arg(format!("/select,{}", trimmed_path))
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .map_err(|e| format!("打开资源管理器失败: {e}"))?;
            }
            "openas" => {
                Command::new("rundll32.exe")
                    .args(["shell32.dll,OpenAs_RunDLL", trimmed_path])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .map_err(|e| format!("弹出打开方式失败: {e}"))?;
            }
            "with" => {
                let exe_trimmed = exe.trim();
                if exe_trimmed.is_empty() {
                    return Err("未指定打开程序路径".to_string());
                }
                Command::new(exe_trimmed)
                    .arg(trimmed_path)
                    .spawn()
                    .map_err(|e| format!("调用指定程序失败: {e}"))?;
            }
            _ => {
                Command::new("explorer.exe")
                    .arg(trimmed_path)
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .map_err(|e| format!("打开本地目标失败: {e}"))?;
            }
        }
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let _ = exe;
        match action.as_str() {
            "reveal" => {
                Command::new("open")
                    .args(["-R", trimmed_path])
                    .spawn()
                    .map_err(|e| format!("显示文件失败: {e}"))?;
            }
            _ => {
                Command::new("open")
                    .arg(trimmed_path)
                    .spawn()
                    .map_err(|e| format!("打开文件失败: {e}"))?;
            }
        }
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = (action, exe);
        Command::new("xdg-open")
            .arg(trimmed_path)
            .spawn()
            .map_err(|e| format!("打开文件失败: {e}"))?;
        return Ok(());
    }
}

#[tauri::command]
async fn cmd_open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return Err("仅支持打开 http/https 网页地址".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", trimmed])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("无法打开外部浏览器: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("无法打开外部浏览器: {e}"))?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("无法打开外部浏览器: {e}"))?;
        return Ok(());
    }
}

#[cfg(target_os = "windows")]
fn find_exe_via_reg_app_paths(exe_name: &str) -> Option<String> {
    let subkeys = [
        format!(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{exe_name}"),
        format!(r"HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{exe_name}"),
    ];
    for key in subkeys {
        if let Ok(out) = Command::new("reg")
            .args(["query", &key, "/ve"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                if let Some(idx) = line.find("REG_SZ") {
                    let raw = line[idx + 6..].trim().trim_matches('"');
                    if !raw.is_empty() && Path::new(raw).exists() {
                        return Some(raw.to_string());
                    }
                }
            }
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn find_windows_browser_exe(exe_name: &str, rel_paths: &[&str]) -> Option<String> {
    let roots = ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"];
    for env_key in roots {
        if let Ok(root) = std::env::var(env_key) {
            for rel in rel_paths {
                let candidate = PathBuf::from(&root).join(rel);
                if candidate.exists() {
                    return Some(candidate.to_string_lossy().to_string());
                }
            }
        }
    }
    find_exe_via_reg_app_paths(exe_name)
}

#[tauri::command]
async fn cmd_detect_browsers() -> Result<Vec<DetectedBrowser>, String> {
    let mut list = Vec::new();

    #[cfg(target_os = "windows")]
    {
        let specs: &[(&str, &str, &str, &[&str], bool)] = &[
            (
                "brave",
                "Brave 浏览器",
                "brave.exe",
                &[r"BraveSoftware\Brave-Browser\Application\brave.exe"],
                true,
            ),
            (
                "edge",
                "Microsoft Edge",
                "msedge.exe",
                &[r"Microsoft\Edge\Application\msedge.exe"],
                true,
            ),
            (
                "firefox",
                "Mozilla Firefox",
                "firefox.exe",
                &[r"Mozilla Firefox\firefox.exe"],
                false,
            ),
            (
                "chrome",
                "Google Chrome",
                "chrome.exe",
                &[r"Google\Chrome\Application\chrome.exe"],
                true,
            ),
        ];

        for &(id, name, exe_name, rels, supports_app) in specs {
            if let Some(path) = find_windows_browser_exe(exe_name, rels) {
                list.push(DetectedBrowser {
                    id: id.to_string(),
                    name: name.to_string(),
                    exe_path: path,
                    supports_app_mode: supports_app,
                });
            }
        }
    }

    Ok(list)
}

#[cfg(target_os = "windows")]
mod win32_topmost {
    use std::collections::HashSet;
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use std::path::Path;
    use std::time::{Duration, Instant};

    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const GW_OWNER: u32 = 4;
    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TOPMOST: i32 = 0x0000_0008;
    const HWND_TOPMOST: isize = -1;
    const HWND_NOTOPMOST: isize = -2;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOACTIVATE: u32 = 0x0010;

    #[link(name = "user32")]
    extern "system" {
        fn EnumWindows(
            lp_enum_func: unsafe extern "system" fn(isize, isize) -> i32,
            l_param: isize,
        ) -> i32;
        fn IsWindow(h_wnd: isize) -> i32;
        fn IsWindowVisible(h_wnd: isize) -> i32;
        fn IsIconic(h_wnd: isize) -> i32;
        fn GetForegroundWindow() -> isize;
        fn GetWindowThreadProcessId(h_wnd: isize, lpdw_process_id: *mut u32) -> u32;
        fn GetWindow(h_wnd: isize, u_cmd: u32) -> isize;
        fn GetWindowTextLengthW(h_wnd: isize) -> i32;
        fn GetWindowLongW(h_wnd: isize, n_index: i32) -> i32;
        fn SetWindowPos(
            h_wnd: isize,
            h_wnd_insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcessId() -> u32;
        fn OpenProcess(
            dw_desired_access: u32,
            b_inherit_handle: i32,
            dw_process_id: u32,
        ) -> isize;
        fn QueryFullProcessImageNameW(
            h_process: isize,
            dw_flags: u32,
            lp_exe_name: *mut u16,
            lpdw_size: *mut u32,
        ) -> i32;
        fn CloseHandle(h_object: isize) -> i32;
    }

    struct EnumState {
        target_exe_name: String,
        self_pid: u32,
        matched: Vec<isize>,
    }

    fn process_exe_filename(pid: u32) -> Option<String> {
        unsafe {
            let hproc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if hproc == 0 {
                return None;
            }
            let mut buf = [0u16; 1024];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(hproc, 0, buf.as_mut_ptr(), &mut size);
            CloseHandle(hproc);
            if ok == 0 || size == 0 {
                return None;
            }
            let path_os = OsString::from_wide(&buf[..size as usize]);
            let path = Path::new(&path_os);
            path.file_name()
                .map(|s| s.to_string_lossy().to_ascii_lowercase())
        }
    }

    unsafe extern "system" fn enum_proc(hwnd: isize, l_param: isize) -> i32 {
        if l_param == 0 {
            return 0;
        }
        let state = &mut *(l_param as *mut EnumState);

        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        if GetWindow(hwnd, GW_OWNER) != 0 {
            return 1;
        }
        if GetWindowTextLengthW(hwnd) <= 0 {
            return 1;
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 || pid == state.self_pid {
            return 1;
        }

        if let Some(exe_name) = process_exe_filename(pid) {
            if exe_name == state.target_exe_name {
                state.matched.push(hwnd);
            }
        }
        1
    }

    pub fn snapshot_browser_hwnds(target_exe_name: &str) -> HashSet<isize> {
        let self_pid = unsafe { GetCurrentProcessId() };
        let mut state = EnumState {
            target_exe_name: target_exe_name.to_ascii_lowercase(),
            self_pid,
            matched: Vec::new(),
        };
        unsafe {
            EnumWindows(enum_proc, &mut state as *mut EnumState as isize);
        }
        state.matched.into_iter().collect()
    }

    fn set_topmost_state(hwnd: isize, enable: bool) {
        unsafe {
            let insert_after = if enable { HWND_TOPMOST } else { HWND_NOTOPMOST };
            SetWindowPos(
                hwnd,
                insert_after,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }

    pub fn spawn_keep_above_board_watcher(
        target_exe_name: String,
        before_hwnds: HashSet<isize>,
        board_hwnd: isize,
    ) {
        std::thread::spawn(move || {
            let self_pid = unsafe { GetCurrentProcessId() };
            let discovery_deadline = Instant::now() + Duration::from_secs(10);
            let mut target_hwnd: isize = 0;

            while Instant::now() < discovery_deadline {
                std::thread::sleep(Duration::from_millis(120));
                if board_hwnd != 0 && unsafe { IsWindow(board_hwnd) } == 0 {
                    return;
                }
                let current = snapshot_browser_hwnds(&target_exe_name);
                let mut candidates: Vec<isize> = current
                    .into_iter()
                    .filter(|h| !before_hwnds.contains(h))
                    .collect();

                if !candidates.is_empty() {
                    let fg = unsafe { GetForegroundWindow() };
                    target_hwnd = if candidates.contains(&fg) {
                        fg
                    } else {
                        candidates.pop().unwrap_or(0)
                    };
                    if target_hwnd != 0 {
                        break;
                    }
                }
            }

            if target_hwnd == 0 {
                return;
            }

            loop {
                let target_alive = unsafe { IsWindow(target_hwnd) } != 0;
                let board_alive = board_hwnd == 0 || unsafe { IsWindow(board_hwnd) } != 0;
                if !target_alive || !board_alive {
                    if target_alive {
                        let has_topmost = unsafe {
                            (GetWindowLongW(target_hwnd, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0
                        };
                        if has_topmost {
                            set_topmost_state(target_hwnd, false);
                        }
                    }
                    break;
                }

                let (visible, minimized, fg, has_topmost) = unsafe {
                    (
                        IsWindowVisible(target_hwnd) != 0,
                        IsIconic(target_hwnd) != 0,
                        GetForegroundWindow(),
                        (GetWindowLongW(target_hwnd, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0,
                    )
                };

                let mut fg_pid: u32 = 0;
                if fg != 0 {
                    unsafe {
                        GetWindowThreadProcessId(fg, &mut fg_pid);
                    }
                }

                let is_board_active = fg != 0 && (fg == board_hwnd || fg_pid == self_pid);
                let is_target_active = fg == target_hwnd;
                let should_be_topmost =
                    visible && !minimized && (is_board_active || is_target_active);

                if should_be_topmost && !has_topmost {
                    set_topmost_state(target_hwnd, true);
                } else if !should_be_topmost && has_topmost {
                    set_topmost_state(target_hwnd, false);
                }

                std::thread::sleep(Duration::from_millis(120));
            }
        });
    }
}

#[cfg(target_os = "windows")]
mod cdp_guard {
    use serde_json::{json, Value};
    use std::collections::{HashMap, HashSet};
    use std::io::{Read, Write};
    use std::net::{SocketAddr, TcpListener, TcpStream};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex, OnceLock};
    use std::time::{Duration, Instant};

    struct PortEntry {
        port: u16,
        guard_running: Arc<AtomicBool>,
    }

    static PROFILE_PORTS: OnceLock<Mutex<HashMap<String, PortEntry>>> = OnceLock::new();

    fn ports_map() -> &'static Mutex<HashMap<String, PortEntry>> {
        PROFILE_PORTS.get_or_init(|| Mutex::new(HashMap::new()))
    }

    pub fn acquire_profile_port(profile_key: &str) -> (u16, Option<Arc<AtomicBool>>) {
        let mut guard = ports_map().lock().unwrap_or_else(|e| e.into_inner());
        if let Some(entry) = guard.get(profile_key) {
            let addr = SocketAddr::from(([127, 0, 0, 1], entry.port));
            if TcpStream::connect_timeout(&addr, Duration::from_millis(80)).is_ok() {
                let spawn_flag = if entry
                    .guard_running
                    .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                    .is_ok()
                {
                    Some(entry.guard_running.clone())
                } else {
                    None
                };
                return (entry.port, spawn_flag);
            }
        }
        let fresh = TcpListener::bind("127.0.0.1:0")
            .ok()
            .and_then(|l| l.local_addr().ok())
            .map(|a| a.port())
            .unwrap_or(9333);
        let running = Arc::new(AtomicBool::new(true));
        guard.insert(
            profile_key.to_string(),
            PortEntry {
                port: fresh,
                guard_running: running.clone(),
            },
        );
        (fresh, Some(running))
    }

    struct GuardReset(Arc<AtomicBool>);
    impl Drop for GuardReset {
        fn drop(&mut self) {
            self.0.store(false, Ordering::SeqCst);
        }
    }

    const STAY_IN_WINDOW_JS: &str = r#"
(function() {
  if (window.__atpCleanBrowserGuard) return;
  window.__atpCleanBrowserGuard = true;
  function navTop(rawUrl) {
    if (!rawUrl) return;
    try {
      var abs = new URL(String(rawUrl), location.href).href;
      if (/^https?:\/\//i.test(abs)) {
        try {
          (window.top || window).location.assign(abs);
        } catch (_) {
          location.assign(abs);
        }
      }
    } catch (_) {}
  }
  function makeFakeWin() {
    var fw = {
      closed: false,
      focus: function() {},
      close: function() {},
      document: { open: function() {}, write: function() {}, writeln: function() {}, close: function() {} }
    };
    var locObj = {
      set href(v) { navTop(v); },
      get href() { return location.href; },
      assign: navTop,
      replace: navTop
    };
    try {
      Object.defineProperty(fw, 'location', {
        configurable: true,
        get: function() { return locObj; },
        set: function(v) { navTop(v); }
      });
    } catch (_) {
      fw.location = locObj;
    }
    return fw;
  }
  try {
    window.open = function(url) {
      var s = url ? String(url).trim() : '';
      if (s && s.toLowerCase() !== 'about:blank') {
        navTop(s);
        return window;
      }
      return makeFakeWin();
    };
  } catch (_) {}
  function resolveBaseTarget() {
    var b = document.querySelector('base[target]');
    return b ? (b.getAttribute('target') || '').trim().toLowerCase() : '';
  }
  document.addEventListener('click', function(e) {
    var rawTarget = (e.composedPath && e.composedPath()[0]) || e.target;
    if (!rawTarget || !rawTarget.closest) return;
    var anchor = rawTarget.closest('a');
    if (!anchor) return;
    var tgt = (anchor.getAttribute('target') || resolveBaseTarget() || '').trim().toLowerCase();
    if (tgt && tgt !== '_self' && tgt !== '_top' && tgt !== '_parent') {
      var rawHref = (anchor.getAttribute('href') || '').trim();
      if (rawHref && rawHref !== '#' && !/^javascript:/i.test(rawHref)) {
        e.preventDefault();
        e.stopPropagation();
        navTop(anchor.href || rawHref);
      } else {
        anchor.setAttribute('target', '_top');
      }
    }
  }, true);
  document.addEventListener('auxclick', function(e) {
    var rawTarget = (e.composedPath && e.composedPath()[0]) || e.target;
    if (!rawTarget || !rawTarget.closest) return;
    var anchor = rawTarget.closest('a');
    if (anchor && anchor.href && /^https?:/i.test(anchor.href)) {
      e.preventDefault();
      e.stopPropagation();
      navTop(anchor.href);
    }
  }, true);
  document.addEventListener('submit', function(e) {
    var form = e.target;
    if (form && form.tagName === 'FORM') {
      var tgt = (form.getAttribute('target') || resolveBaseTarget() || '').trim().toLowerCase();
      if (tgt && tgt !== '_self' && tgt !== '_top' && tgt !== '_parent') {
        form.setAttribute('target', '_top');
      }
    }
  }, true);
})();
"#;

    fn fetch_browser_ws_path(port: u16) -> Option<String> {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(250)).ok()?;
        let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
        let req = format!(
            "GET /json/version HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
        );
        stream.write_all(req.as_bytes()).ok()?;
        let mut buf = Vec::new();
        let _ = stream.read_to_end(&mut buf);
        let text = String::from_utf8_lossy(&buf);
        let (_, body) = text.split_once("\r\n\r\n")?;
        let v: Value = serde_json::from_str(body.trim()).ok()?;
        let ws_url = v.get("webSocketDebuggerUrl")?.as_str()?;
        let rest = ws_url.strip_prefix("ws://")?;
        let idx = rest.find('/')?;
        Some(rest[idx..].to_string())
    }

    fn ws_handshake(port: u16, ws_path: &str) -> Option<TcpStream> {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(400)).ok()?;
        let _ = stream.set_read_timeout(Some(Duration::from_millis(1200)));
        let req = format!(
            "GET {ws_path} HTTP/1.1\r\n\
             Host: 127.0.0.1:{port}\r\n\
             Origin: http://127.0.0.1:{port}\r\n\
             Upgrade: websocket\r\n\
             Connection: Upgrade\r\n\
             Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\
             Sec-WebSocket-Version: 13\r\n\r\n"
        );
        stream.write_all(req.as_bytes()).ok()?;
        let mut hdr = Vec::new();
        let mut byte = [0u8; 1];
        while hdr.len() < 8192 {
            if stream.read_exact(&mut byte).is_err() {
                return None;
            }
            hdr.push(byte[0]);
            if hdr.ends_with(b"\r\n\r\n") {
                break;
            }
        }
        let hdr_str = String::from_utf8_lossy(&hdr);
        if hdr_str.contains(" 101 ") {
            Some(stream)
        } else {
            None
        }
    }

    fn ws_send_frame(stream: &mut TcpStream, opcode: u8, payload: &[u8]) -> std::io::Result<()> {
        let mut frame = Vec::with_capacity(payload.len() + 14);
        frame.push(0x80 | (opcode & 0x0f));
        let len = payload.len();
        if len < 126 {
            frame.push(0x80 | (len as u8));
        } else if len <= 65535 {
            frame.push(0x80 | 126);
            frame.extend_from_slice(&(len as u16).to_be_bytes());
        } else {
            frame.push(0x80 | 127);
            frame.extend_from_slice(&(len as u64).to_be_bytes());
        }
        let mask = [0x37u8, 0x91, 0x53, 0xA2];
        frame.extend_from_slice(&mask);
        for (i, &b) in payload.iter().enumerate() {
            frame.push(b ^ mask[i & 3]);
        }
        stream.write_all(&frame)
    }

    enum WsEvent {
        Text(String),
        Timeout,
        Closed,
    }

    fn ws_read_message(stream: &mut TcpStream) -> WsEvent {
        let mut full_payload = Vec::new();
        loop {
            let mut h2 = [0u8; 2];
            match stream.read_exact(&mut h2) {
                Ok(_) => {}
                Err(e)
                    if e.kind() == std::io::ErrorKind::WouldBlock
                        || e.kind() == std::io::ErrorKind::TimedOut =>
                {
                    if full_payload.is_empty() {
                        return WsEvent::Timeout;
                    }
                    continue;
                }
                Err(_) => return WsEvent::Closed,
            }

            let fin = (h2[0] & 0x80) != 0;
            let opcode = h2[0] & 0x0f;
            let masked = (h2[1] & 0x80) != 0;
            let mut len = (h2[1] & 0x7f) as usize;

            if len == 126 {
                let mut b = [0u8; 2];
                if stream.read_exact(&mut b).is_err() {
                    return WsEvent::Closed;
                }
                len = u16::from_be_bytes(b) as usize;
            } else if len == 127 {
                let mut b = [0u8; 8];
                if stream.read_exact(&mut b).is_err() {
                    return WsEvent::Closed;
                }
                len = u64::from_be_bytes(b) as usize;
            }

            let mut mask = [0u8; 4];
            if masked && stream.read_exact(&mut mask).is_err() {
                return WsEvent::Closed;
            }

            if len > 16 * 1024 * 1024 {
                return WsEvent::Closed;
            }
            let mut payload = vec![0u8; len];
            if len > 0 && stream.read_exact(&mut payload).is_err() {
                return WsEvent::Closed;
            }
            if masked {
                for (i, b) in payload.iter_mut().enumerate() {
                    *b ^= mask[i & 3];
                }
            }

            match opcode {
                0x8 => return WsEvent::Closed,
                0x9 => {
                    let _ = ws_send_frame(stream, 0xA, &payload);
                    continue;
                }
                0xA => continue,
                0x1 | 0x0 => {
                    full_payload.extend_from_slice(&payload);
                    if fin {
                        return WsEvent::Text(String::from_utf8_lossy(&full_payload).to_string());
                    }
                }
                _ => {
                    if fin && full_payload.is_empty() {
                        return WsEvent::Timeout;
                    }
                }
            }
        }
    }

    fn send_cdp(
        stream: &mut TcpStream,
        seq: &mut u64,
        session_id: Option<&str>,
        method: &str,
        params: Value,
    ) {
        *seq += 1;
        let mut msg = json!({
            "id": *seq,
            "method": method,
            "params": params
        });
        if let Some(sid) = session_id {
            if let Some(obj) = msg.as_object_mut() {
                obj.insert("sessionId".to_string(), Value::String(sid.to_string()));
            }
        }
        let _ = ws_send_frame(stream, 0x1, msg.to_string().as_bytes());
    }

    pub fn spawn_clean_browser_cdp_guard(port: u16, running_flag: Arc<AtomicBool>) {
        std::thread::spawn(move || {
            let _reset_on_exit = GuardReset(running_flag);
            let deadline = Instant::now() + Duration::from_secs(20);
            let mut ws_path: Option<String> = None;
            while Instant::now() < deadline {
                if let Some(p) = fetch_browser_ws_path(port) {
                    ws_path = Some(p);
                    break;
                }
                std::thread::sleep(Duration::from_millis(80));
            }
            let Some(path) = ws_path else {
                return;
            };
            let Some(mut stream) = ws_handshake(port, &path) else {
                return;
            };

            let mut seq: u64 = 0;
            let mut target_to_session: HashMap<String, String> = HashMap::new();
            let mut session_to_target: HashMap<String, String> = HashMap::new();
            let mut attached_targets: HashSet<String> = HashSet::new();
            let mut pending_popups: HashMap<String, (String, Instant)> = HashMap::new();

            send_cdp(
                &mut stream,
                &mut seq,
                None,
                "Target.setDiscoverTargets",
                json!({ "discover": true }),
            );
            send_cdp(&mut stream, &mut seq, None, "Target.getTargets", json!({}));

            let attach_if_needed = |stream: &mut TcpStream,
                                    seq: &mut u64,
                                    attached: &mut HashSet<String>,
                                    tid: &str| {
                if attached.insert(tid.to_string()) {
                    send_cdp(
                        stream,
                        seq,
                        None,
                        "Target.attachToTarget",
                        json!({ "targetId": tid, "flatten": true }),
                    );
                }
            };

            let redirect_popup = |stream: &mut TcpStream,
                                  seq: &mut u64,
                                  t2s: &HashMap<String, String>,
                                  popup_tid: &str,
                                  opener_tid: &str,
                                  url: &str| {
                if let Some(opener_sid) = t2s.get(opener_tid) {
                    send_cdp(
                        stream,
                        seq,
                        Some(opener_sid),
                        "Page.navigate",
                        json!({ "url": url }),
                    );
                }
                send_cdp(
                    stream,
                    seq,
                    None,
                    "Target.closeTarget",
                    json!({ "targetId": popup_tid }),
                );
            };

            loop {
                let ev = ws_read_message(&mut stream);
                match ev {
                    WsEvent::Closed => break,
                    WsEvent::Timeout => {
                        let now = Instant::now();
                        pending_popups
                            .retain(|_, (_, ts)| now.duration_since(*ts) < Duration::from_secs(6));
                    }
                    WsEvent::Text(raw) => {
                        let Ok(val) = serde_json::from_str::<Value>(&raw) else {
                            continue;
                        };

                        // Handle initial Target.getTargets response
                        if let Some(infos) = val
                            .get("result")
                            .and_then(|r| r.get("targetInfos"))
                            .and_then(|t| t.as_array())
                        {
                            for info in infos {
                                if info.get("type").and_then(|x| x.as_str()) == Some("page") {
                                    if let Some(tid) = info.get("targetId").and_then(|x| x.as_str()) {
                                        attach_if_needed(&mut stream, &mut seq, &mut attached_targets, tid);
                                    }
                                }
                            }
                            continue;
                        }

                        let Some(method) = val.get("method").and_then(|m| m.as_str()) else {
                            continue;
                        };
                        let params = val.get("params").cloned().unwrap_or(Value::Null);

                        match method {
                            "Target.targetCreated" => {
                                let info = &params["targetInfo"];
                                if info.get("type").and_then(|x| x.as_str()) != Some("page") {
                                    continue;
                                }
                                let Some(tid) = info.get("targetId").and_then(|x| x.as_str()) else {
                                    continue;
                                };
                                let url = info.get("url").and_then(|x| x.as_str()).unwrap_or("");
                                if let Some(opener_id) =
                                    info.get("openerId").and_then(|x| x.as_str())
                                {
                                    if url.starts_with("http://") || url.starts_with("https://") {
                                        redirect_popup(
                                            &mut stream,
                                            &mut seq,
                                            &target_to_session,
                                            tid,
                                            opener_id,
                                            url,
                                        );
                                    } else {
                                        pending_popups.insert(
                                            tid.to_string(),
                                            (opener_id.to_string(), Instant::now()),
                                        );
                                        attach_if_needed(
                                            &mut stream,
                                            &mut seq,
                                            &mut attached_targets,
                                            tid,
                                        );
                                    }
                                } else {
                                    attach_if_needed(
                                        &mut stream,
                                        &mut seq,
                                        &mut attached_targets,
                                        tid,
                                    );
                                }
                            }
                            "Target.targetInfoChanged" => {
                                let info = &params["targetInfo"];
                                let Some(tid) = info.get("targetId").and_then(|x| x.as_str()) else {
                                    continue;
                                };
                                let url = info.get("url").and_then(|x| x.as_str()).unwrap_or("");
                                if let Some((opener_id, _)) = pending_popups.get(tid).cloned() {
                                    if url.starts_with("http://") || url.starts_with("https://") {
                                        pending_popups.remove(tid);
                                        redirect_popup(
                                            &mut stream,
                                            &mut seq,
                                            &target_to_session,
                                            tid,
                                            &opener_id,
                                            url,
                                        );
                                    }
                                }
                            }
                            "Target.attachedToTarget" => {
                                let Some(sid) = params.get("sessionId").and_then(|x| x.as_str()) else {
                                    continue;
                                };
                                let info = &params["targetInfo"];
                                if let Some(tid) = info.get("targetId").and_then(|x| x.as_str()) {
                                    target_to_session.insert(tid.to_string(), sid.to_string());
                                    session_to_target.insert(sid.to_string(), tid.to_string());
                                    if pending_popups.contains_key(tid) {
                                        send_cdp(&mut stream, &mut seq, Some(sid), "Page.enable", json!({}));
                                    } else {
                                        send_cdp(&mut stream, &mut seq, Some(sid), "Page.enable", json!({}));
                                        send_cdp(
                                            &mut stream,
                                            &mut seq,
                                            Some(sid),
                                            "Page.addScriptToEvaluateOnNewDocument",
                                            json!({ "source": STAY_IN_WINDOW_JS }),
                                        );
                                        send_cdp(
                                            &mut stream,
                                            &mut seq,
                                            Some(sid),
                                            "Runtime.evaluate",
                                            json!({ "expression": STAY_IN_WINDOW_JS }),
                                        );
                                    }
                                }
                            }
                            "Page.frameNavigated" => {
                                let Some(sid) = val.get("sessionId").and_then(|x| x.as_str()) else {
                                    continue;
                                };
                                let Some(tid) = session_to_target.get(sid).cloned() else {
                                    continue;
                                };
                                if let Some((opener_id, _)) = pending_popups.get(&tid).cloned() {
                                    let url = params["frame"]["url"].as_str().unwrap_or("");
                                    if url.starts_with("http://") || url.starts_with("https://") {
                                        pending_popups.remove(&tid);
                                        redirect_popup(
                                            &mut stream,
                                            &mut seq,
                                            &target_to_session,
                                            &tid,
                                            &opener_id,
                                            url,
                                        );
                                    }
                                }
                            }
                            "Target.targetDestroyed" => {
                                if let Some(tid) = params.get("targetId").and_then(|x| x.as_str()) {
                                    pending_popups.remove(tid);
                                    attached_targets.remove(tid);
                                    if let Some(sid) = target_to_session.remove(tid) {
                                        session_to_target.remove(&sid);
                                    }
                                }
                            }
                            _ => {}
                        }
                    }
                }
            }
        });
    }
}

#[tauri::command]
async fn cmd_prepare_clean_window_extension(
    app: tauri::AppHandle,
    open_dir: Option<bool>,
) -> Result<String, String> {
    let base_dir = resolve_storage_dir(&app)?;
    let ext_dir = base_dir.join("CleanWindowExtension");
    fs::create_dir_all(&ext_dir).map_err(|e| format!("创建扩展目录失败: {e}"))?;
    let active_bridge_port = manga_collect_bridge::current_port();

    let manifest_json = r##"{
  "manifest_version": 3,
  "name": "追番看板纯净窗助手（防跳出+一键收录）",
  "version": "1.2.0",
  "description": "当从追番看板以 --app 纯净窗打开网页时，将外跳链接留在当前纯净窗内打开，并在纯漫画窗右下角提供一键收录与打包CBZ浮窗，不影响普通标签页。",
  "permissions": ["tabs", "webNavigation"],
  "host_permissions": ["http://127.0.0.1/*", "http://localhost/*"],
  "background": {
    "service_worker": "background.js"
  },
  "content_scripts": [
    {
      "matches": ["http://*/*", "https://*/*"],
      "js": ["content_bridge.js"],
      "run_at": "document_start",
      "all_frames": false
    },
    {
      "matches": ["http://*/*", "https://*/*"],
      "js": ["content.js"],
      "run_at": "document_start",
      "all_frames": false,
      "world": "MAIN"
    }
  ]
}
"##;

    let background_js = format!(
        r##"const pendingByTabId = new Map();
const handledTabIds = new Set();
const BRIDGE_PORTS = Array.from(new Set([{active_bridge_port}, 47921, 47922, 47923, 47924, 47925]));

function isHttpUrl(url) {{
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}}

async function isAppWindowByTabId(tabId) {{
  if (typeof tabId !== 'number' || tabId < 0) return null;
  try {{
    const tab = await chrome.tabs.get(tabId);
    if (!tab || typeof tab.windowId !== 'number') return null;
    const win = await chrome.windows.get(tab.windowId);
    if (win && win.type === 'app') {{
      return {{ tab, win }};
    }}
  }} catch (_) {{}}
  return null;
}}

async function isIntentionalPopupTab(tabId) {{
  try {{
    const tab = await chrome.tabs.get(tabId);
    if (!tab || typeof tab.windowId !== 'number') return false;
    const win = await chrome.windows.get(tab.windowId);
    return Boolean(win && win.type === 'popup');
  }} catch (_) {{
    return false;
  }}
}}

async function redirectNewTabToSource(newTabId, sourceTabId, sourceWindowId, url) {{
  if (!isHttpUrl(url)) return false;
  if (handledTabIds.has(newTabId)) return true;
  if (await isIntentionalPopupTab(newTabId)) return false;

  handledTabIds.add(newTabId);
  pendingByTabId.delete(newTabId);
  setTimeout(() => handledTabIds.delete(newTabId), 10000);

  try {{
    await chrome.tabs.update(sourceTabId, {{ url }});
  }} catch (_) {{
    return false;
  }}
  try {{
    await chrome.tabs.remove(newTabId);
  }} catch (_) {{}}
  try {{
    await chrome.windows.update(sourceWindowId, {{ focused: true }});
  }} catch (_) {{}}
  return true;
}}

async function postCollectToApp(payload) {{
  let lastErr = '未连接到追番养肥看板桌面端';
  for (const port of BRIDGE_PORTS) {{
    try {{
      const res = await fetch(`http://127.0.0.1:${{port}}/collect-manga`, {{
        method: 'POST',
        headers: {{ 'Content-Type': 'application/json' }},
        body: JSON.stringify(payload),
      }});
      if (res.ok) {{
        const data = await res.json().catch(() => ({{ ok: true }}));
        if (data && data.ok !== false) return {{ ok: true }};
      }}
      lastErr = `HTTP ${{res.status}}`;
    }} catch (e) {{
      lastErr = String(e || lastErr);
    }}
  }}
  return {{ ok: false, error: lastErr }};
}}

async function fetchImageAsBase64(url) {{
  if (!isHttpUrl(url)) return {{ ok: false }};
  try {{
    const res = await fetch(url, {{ credentials: 'include' }});
    if (!res.ok) return {{ ok: false }};
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength < 1024 || buf.byteLength > 25 * 1024 * 1024) {{
      return {{ ok: false }};
    }}
    const bytes = new Uint8Array(buf);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {{
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }}
    return {{ ok: true, base64: btoa(bin), mime: res.headers.get('content-type') || '' }};
  }} catch (_) {{
    return {{ ok: false }};
  }}
}}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {{
  if (msg && msg.type === 'CHECK_APP_WINDOW') {{
    const winId = sender && sender.tab ? sender.tab.windowId : undefined;
    if (typeof winId !== 'number') {{
      sendResponse({{ isApp: false }});
      return;
    }}
    chrome.windows
      .get(winId)
      .then((win) => sendResponse({{ isApp: Boolean(win && win.type === 'app') }}))
      .catch(() => sendResponse({{ isApp: false }}));
    return true;
  }}
  if (msg && msg.type === 'COLLECT_MANGA_WORK' && msg.payload) {{
    postCollectToApp(msg.payload)
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({{ ok: false, error: String(e) }}));
    return true;
  }}
  if (msg && msg.type === 'FETCH_IMAGE_BASE64' && msg.url) {{
    fetchImageAsBase64(msg.url)
      .then((r) => sendResponse(r))
      .catch(() => sendResponse({{ ok: false }}));
    return true;
  }}
}});

chrome.webNavigation.onCreatedNavigationTarget.addListener(async (details) => {{
  if (handledTabIds.has(details.tabId)) return;
  if (typeof details.sourceFrameId === 'number' && details.sourceFrameId !== 0) return;
  const ctx = await isAppWindowByTabId(details.sourceTabId);
  if (!ctx) return;
  if (await isIntentionalPopupTab(details.tabId)) return;

  if (isHttpUrl(details.url)) {{
    await redirectNewTabToSource(details.tabId, details.sourceTabId, ctx.win.id, details.url);
  }} else {{
    pendingByTabId.set(details.tabId, {{
      sourceTabId: details.sourceTabId,
      sourceWindowId: ctx.win.id,
      ts: Date.now(),
    }});
  }}
}});

chrome.tabs.onCreated.addListener(async (tab) => {{
  if (typeof tab.id !== 'number' || typeof tab.openerTabId !== 'number') return;
  if (handledTabIds.has(tab.id)) return;
  const ctx = await isAppWindowByTabId(tab.openerTabId);
  if (!ctx) return;
  if (await isIntentionalPopupTab(tab.id)) return;

  const targetUrl = tab.pendingUrl || tab.url || '';
  if (isHttpUrl(targetUrl)) {{
    await redirectNewTabToSource(tab.id, tab.openerTabId, ctx.win.id, targetUrl);
  }} else {{
    pendingByTabId.set(tab.id, {{
      sourceTabId: tab.openerTabId,
      sourceWindowId: ctx.win.id,
      ts: Date.now(),
    }});
  }}
}});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {{
  const entry = pendingByTabId.get(tabId);
  if (!entry) return;
  if (Date.now() - entry.ts > 6000) {{
    pendingByTabId.delete(tabId);
    return;
  }}
  const nextUrl = changeInfo.url || tab.pendingUrl || tab.url || '';
  if (isHttpUrl(nextUrl)) {{
    await redirectNewTabToSource(tabId, entry.sourceTabId, entry.sourceWindowId, nextUrl);
  }}
}});

chrome.tabs.onRemoved.addListener((tabId) => {{
  pendingByTabId.delete(tabId);
}});
"##
    );

    let content_bridge_js = r##"(function() {
  if (window !== window.top) return;

  function cleanText(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function metaContent(sel) {
    var el = document.querySelector(sel);
    return el ? cleanText(el.getAttribute('content') || '') : '';
  }

  function pickTitle() {
    var og = metaContent('meta[property="og:title"]');
    var sels = [
      'h1[class*="title"]', 'h1[class*="name"]', '[class*="comic-title"]',
      '[class*="manga-title"]', '[class*="book-title"]', '[class*="detail-title"]',
      'main h1', 'h1'
    ];
    for (var i = 0; i < sels.length; i++) {
      var el = document.querySelector(sels[i]);
      if (el) {
        var t = cleanText(el.textContent);
        if (t && t.length >= 2 && t.length <= 160) return t;
      }
    }
    if (og && og.length >= 2) return og.slice(0, 160);
    return cleanText(document.title).slice(0, 160);
  }

  function pickAuthor() {
    var metaA = metaContent('meta[name="author"]') || metaContent('meta[property="article:author"]');
    if (metaA && metaA.length <= 80) return metaA;
    var sels = ['[class*="author"] a', '[class*="author"]', '[class*="artist"] a', '[class*="creator"] a', '[data-author]'];
    for (var i = 0; i < sels.length; i++) {
      var el = document.querySelector(sels[i]);
      if (el) {
        var txt = cleanText(el.textContent).replace(/^(作者|Author|Artist|原作者|画师)[：:\s]*/i, '');
        if (txt && txt.length >= 1 && txt.length <= 60) return txt;
      }
    }
    return '';
  }

  function isBadSig(src, cls, alt) {
    var sig = (src + ' ' + cls + ' ' + alt).toLowerCase();
    return /avatar|logo|icon|favicon|spinner|loading|placeholder|1x1|pixel|emoji|badge|banner|ad[_-]|\\.svg(\?|$)/.test(sig);
  }

  function pickCoverInfo() {
    var bestEl = null;
    var bestUrl = '';
    var ogImg = metaContent('meta[property="og:image"]') || metaContent('meta[name="twitter:image"]');
    var sels = ['img[class*="cover"]', '[class*="cover"] img', '[class*="poster"] img', '[class*="thumb"] img', '[class*="detail"] img', '[class*="info"] img', 'main img', 'img'];
    var bestScore = -1;
    for (var i = 0; i < sels.length; i++) {
      var list = document.querySelectorAll(sels[i]);
      for (var j = 0; j < list.length && j < 40; j++) {
        var img = list[j];
        var src = img.currentSrc || img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('src') || '';
        if (!src || /^data:image\/svg/i.test(src)) continue;
        if (isBadSig(src, img.className || '', img.alt || '')) continue;
        var w = img.naturalWidth || img.clientWidth || 0;
        var h = img.naturalHeight || img.clientHeight || 0;
        if (w < 80 || h < 100) continue;
        var bonus = i < 4 ? 50000 : 0;
        var portrait = h >= w ? 20000 : 0;
        var score = bonus + portrait + Math.min(w * h, 400000);
        if (score > bestScore) {
          bestScore = score;
          bestEl = img;
          bestUrl = src;
        }
      }
      if (bestEl && i < 4) break;
    }
    var finalUrl = ogImg || bestUrl;
    if (finalUrl && !/^https?:\/\//i.test(finalUrl) && !/^data:/i.test(finalUrl)) {
      try { finalUrl = new URL(finalUrl, location.href).href; } catch (_) {}
    }
    var dataUrl = '';
    if (bestEl && bestEl.complete && bestEl.naturalWidth > 0 && bestEl.naturalHeight > 0) {
      try {
        var scale = Math.min(220 / bestEl.naturalWidth, 320 / bestEl.naturalHeight, 1);
        var cw = Math.max(1, Math.round(bestEl.naturalWidth * scale));
        var ch = Math.max(1, Math.round(bestEl.naturalHeight * scale));
        var canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        var ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bestEl, 0, 0, cw, ch);
          var encoded = canvas.toDataURL('image/webp', 0.76);
          if (encoded && encoded.length <= 26000) dataUrl = encoded;
        }
      } catch (_) {}
    }
    return { coverUrl: finalUrl || '', coverDataUrl: dataUrl };
  }

  function pickTags() {
    var out = [];
    var seen = {};
    var els = document.querySelectorAll('[class*="tag"] a, .tags a, .tag, a[rel="tag"], [class*="genre"] a, [class*="category"] a');
    for (var i = 0; i < els.length && out.length < 8; i++) {
      var t = cleanText(els[i].textContent).replace(/^#/, '');
      if (t && t.length >= 1 && t.length <= 24 && !seen[t] && !/更多|全部|首页|登录|注册/.test(t)) {
        seen[t] = true;
        out.push(t);
      }
    }
    return out;
  }

  function pickStatusLabel() {
    var nodes = document.querySelectorAll('[class*="status"], [class*="state"], .badge, .label');
    for (var i = 0; i < nodes.length && i < 20; i++) {
      var txt = cleanText(nodes[i].textContent);
      if (!txt || txt.length > 24) continue;
      if (/已完结|完结|completed/i.test(txt)) return '已完结';
      if (/连载|更新中|ongoing/i.test(txt)) return '连载中';
    }
    return '';
  }

  function extractPayload() {
    var canEl = document.querySelector('link[rel="canonical"]');
    var canHref = canEl ? cleanText(canEl.getAttribute('href') || '') : '';
    var pageUrl = location.href;
    if (canHref) {
      try {
        var absCan = new URL(canHref, location.href).href;
        if (/^https?:\/\//i.test(absCan)) pageUrl = absCan;
      } catch (_) {}
    }
    var cover = pickCoverInfo();
    var desc = metaContent('meta[property="og:description"]') || metaContent('meta[name="description"]');
    if (!desc) {
      var dEl = document.querySelector('[class*="intro"], [class*="desc"], [class*="summary"]');
      if (dEl) desc = cleanText(dEl.textContent).slice(0, 400);
    }
    return {
      url: pageUrl,
      title: pickTitle(),
      author: pickAuthor(),
      coverUrl: cover.coverUrl,
      coverDataUrl: cover.coverDataUrl,
      description: desc.slice(0, 400),
      siteName: metaContent('meta[property="og:site_name"]') || location.hostname.replace(/^www\./i, ''),
      tags: pickTags(),
      statusLabel: pickStatusLabel()
    };
  }

  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) {
      c ^= bytes[i];
      for (var k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildStoreZip(entries) {
    var enc = new TextEncoder();
    var localParts = [];
    var centralParts = [];
    var offset = 0;
    for (var i = 0; i < entries.length; i++) {
      var nameBytes = enc.encode(entries[i].name);
      var data = entries[i].data;
      var crc = crc32(data);
      var lfh = new Uint8Array(30 + nameBytes.length);
      var lv = new DataView(lfh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lfh.set(nameBytes, 30);
      localParts.push(lfh, data);

      var cdh = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(cdh.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      cdh.set(nameBytes, 46);
      centralParts.push(cdh);
      offset += lfh.length + data.length;
    }
    var cdSize = centralParts.reduce(function(acc, p) { return acc + p.length; }, 0);
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    return new Blob([].concat(localParts, centralParts, [eocd]), { type: 'application/vnd.comicbook+zip' });
  }

  function b64ToBytes(b64) {
    var bin = atob(b64);
    var u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  function detectExt(u8, mime) {
    if (u8.length >= 4 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return 'png';
    if (u8.length >= 12 && u8[0] === 0x52 && u8[1] === 0x49 && u8[8] === 0x57 && u8[9] === 0x45) return 'webp';
    if (u8.length >= 3 && u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46) return 'gif';
    if ((mime || '').indexOf('png') >= 0) return 'png';
    if ((mime || '').indexOf('webp') >= 0) return 'webp';
    return 'jpg';
  }

  function collectPageImageUrls() {
    var imgs = document.querySelectorAll('img');
    var seen = {};
    var out = [];
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      var src = img.currentSrc || img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('src') || '';
      if (!src || /^data:image\/svg/i.test(src)) continue;
      try { src = new URL(src, location.href).href; } catch (_) {}
      if (!/^https?:\/\//i.test(src)) continue;
      if (isBadSig(src, img.className || '', img.alt || '')) continue;
      var w = img.naturalWidth || img.clientWidth || 0;
      var h = img.naturalHeight || img.clientHeight || 0;
      if (w < 300 && h < 360) continue;
      if (!seen[src]) {
        seen[src] = true;
        out.push(src);
      }
    }
    return out;
  }

  function mountAppDock() {
    if (document.getElementById('__atp_manga_clean_host')) return;
    if (!(document.body || document.documentElement)) return;
    var rootHost = document.createElement('div');
    rootHost.id = '__atp_manga_clean_host';
    rootHost.style.cssText = 'position:fixed!important;right:16px!important;bottom:16px!important;z-index:2147483647!important;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif!important;';
    var shadow = rootHost.attachShadow ? rootHost.attachShadow({ mode: 'open' }) : rootHost;
    var collapsed = false;
    var wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:14px;background:rgba(24,24,27,0.92);backdrop-filter:blur(10px);box-shadow:0 8px 28px rgba(0,0,0,0.35);border:1px solid rgba(255,255,255,0.14);color:#fff;font-size:12px;';

    function mkBtn(label, title, onClick) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.style.cssText = 'width:26px;height:26px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.08);color:#e4e4e7;cursor:pointer;font-size:12px;display:inline-flex;align-items:center;justify-content:center;padding:0;line-height:1;';
      b.onclick = onClick;
      return b;
    }

    var backBtn = mkBtn('←', '后退', function() { history.back(); });
    var fwdBtn = mkBtn('→', '前进', function() { history.forward(); });
    var refBtn = mkBtn('↻', '刷新', function() { location.reload(); });

    var collectBtn = document.createElement('button');
    collectBtn.type = 'button';
    collectBtn.textContent = '★ 一键收录到纯漫画';
    collectBtn.style.cssText = 'height:26px;padding:0 11px;border-radius:8px;border:none;background:linear-gradient(135deg,#ec4899,#f43f5e);color:#fff;font-weight:600;font-size:12px;cursor:pointer;white-space:nowrap;';
    collectBtn.onclick = function() {
      collectBtn.disabled = true;
      collectBtn.textContent = '正在收录…';
      chrome.runtime.sendMessage({ type: 'COLLECT_MANGA_WORK', payload: extractPayload() }, function(resp) {
        collectBtn.disabled = false;
        if (resp && resp.ok) {
          collectBtn.textContent = '✓ 已收录到软件';
          collectBtn.style.background = 'linear-gradient(135deg,#10b981,#059669)';
        } else {
          collectBtn.textContent = '请先打开软件';
          collectBtn.style.background = '#d97706';
        }
        setTimeout(function() {
          collectBtn.textContent = '★ 一键收录到纯漫画';
          collectBtn.style.background = 'linear-gradient(135deg,#ec4899,#f43f5e)';
        }, 2400);
      });
    };

    var packBtn = document.createElement('button');
    packBtn.type = 'button';
    packBtn.textContent = '打包CBZ';
    packBtn.title = '利用当前浏览器登录态把本页漫画大图打包下载为 .cbz';
    packBtn.style.cssText = 'height:26px;padding:0 9px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:rgba(59,130,246,0.85);color:#fff;font-weight:600;font-size:11px;cursor:pointer;white-space:nowrap;';
    packBtn.onclick = async function() {
      var urls = collectPageImageUrls();
      if (!urls.length) {
        packBtn.textContent = '未检测到页图';
        setTimeout(function() { packBtn.textContent = '打包CBZ'; }, 2000);
        return;
      }
      packBtn.disabled = true;
      var entries = [];
      for (var i = 0; i < urls.length; i++) {
        packBtn.textContent = '下载 ' + (i + 1) + '/' + urls.length;
        var res = await new Promise(function(resolve) {
          chrome.runtime.sendMessage({ type: 'FETCH_IMAGE_BASE64', url: urls[i] }, function(r) {
            resolve(r || { ok: false });
          });
        });
        if (res && res.ok && res.base64) {
          var bytes = b64ToBytes(res.base64);
          var ext = detectExt(bytes, res.mime);
          var num = String(entries.length + 1).padStart(3, '0');
          entries.push({ name: num + '.' + ext, data: bytes });
        }
      }
      packBtn.disabled = false;
      if (!entries.length) {
        packBtn.textContent = '抓图失败';
        setTimeout(function() { packBtn.textContent = '打包CBZ'; }, 2200);
        return;
      }
      var zipBlob = buildStoreZip(entries);
      var a = document.createElement('a');
      a.href = URL.createObjectURL(zipBlob);
      a.download = (pickTitle() || 'manga').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) + '.cbz';
      a.click();
      setTimeout(function() { URL.revokeObjectURL(a.href); }, 5000);
      packBtn.textContent = '✓ 已导出 ' + entries.length + ' 页';
      setTimeout(function() { packBtn.textContent = '打包CBZ'; }, 2600);
    };

    var toggleBtn = mkBtn('—', '收起浮窗', function() {
      collapsed = !collapsed;
      var show = collapsed ? 'none' : 'inline-flex';
      backBtn.style.display = show;
      fwdBtn.style.display = show;
      refBtn.style.display = show;
      collectBtn.style.display = show;
      packBtn.style.display = show;
      toggleBtn.textContent = collapsed ? '★' : '—';
      toggleBtn.title = collapsed ? '展开助手' : '收起浮窗';
    });

    wrap.appendChild(backBtn);
    wrap.appendChild(fwdBtn);
    wrap.appendChild(refBtn);
    wrap.appendChild(collectBtn);
    wrap.appendChild(packBtn);
    wrap.appendChild(toggleBtn);
    shadow.appendChild(wrap);
    (document.body || document.documentElement).appendChild(rootHost);
  }

  try {
    var looksChromeless = Boolean(
      window.toolbar &&
      window.toolbar.visible === false &&
      window.locationbar &&
      window.locationbar.visible === false &&
      window.menubar &&
      window.menubar.visible === false
    );
    if (!looksChromeless) return;

    chrome.runtime.sendMessage({ type: 'CHECK_APP_WINDOW' }, function(res) {
      if (chrome.runtime.lastError || !res) return;
      try {
        window.dispatchEvent(
          new CustomEvent('__atp_app_win_state', { detail: { isApp: Boolean(res.isApp) } })
        );
      } catch (_) {}
      if (res.isApp) {
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', mountAppDock, { once: true });
        } else {
          mountAppDock();
        }
        setInterval(function() {
          if (!document.getElementById('__atp_manga_clean_host')) mountAppDock();
        }, 1800);
      }
    });
  } catch (_) {}
})();
"##;

    let content_js = r##"(function() {
  if (window !== window.top) return;
  if (window.__atpMainProfileAppGuard) return;

  var looksChromeless = false;
  try {
    looksChromeless = Boolean(
      window.toolbar &&
      window.toolbar.visible === false &&
      window.locationbar &&
      window.locationbar.visible === false &&
      window.menubar &&
      window.menubar.visible === false
    );
  } catch (_) {}
  if (!looksChromeless) return;

  window.__atpMainProfileAppGuard = true;

  var verifiedState = null;
  var origOpen = window.open;
  function isAppWinActive() {
    if (verifiedState === false) return false;
    return true;
  }

  window.addEventListener('__atp_app_win_state', function(ev) {
    if (ev && ev.detail && typeof ev.detail.isApp === 'boolean') {
      verifiedState = ev.detail.isApp;
      if (verifiedState === false && origOpen) {
        try {
          window.open = origOpen;
        } catch (_) {}
      }
    }
  });

  function navSelf(rawUrl) {
    if (!rawUrl) return;
    try {
      var abs = new URL(String(rawUrl), location.href).href;
      if (!/^https?:\/\//i.test(abs)) return;
      var a = document.createElement('a');
      a.href = abs;
      a.target = '_self';
      a.rel = 'opener';
      a.style.display = 'none';
      if (document.body || document.documentElement) {
        (document.body || document.documentElement).appendChild(a);
        a.click();
        a.remove();
        return;
      }
      location.assign(abs);
    } catch (_) {}
  }

  try {
    window.open = function(url, target, features) {
      if (!isAppWinActive()) {
        return origOpen.apply(window, arguments);
      }
      var feat = features ? String(features) : '';
      if (/\b(width|height|left|top|popup)\s*=/i.test(feat)) {
        return origOpen.apply(window, arguments);
      }
      var s = url ? String(url).trim() : '';
      if (!s || s.toLowerCase() === 'about:blank' || /^javascript:/i.test(s)) {
        return origOpen.apply(window, arguments);
      }
      navSelf(s);
      return window;
    };
  } catch (_) {}

  function resolveBaseTarget() {
    var b = document.querySelector('base[target]');
    return b ? (b.getAttribute('target') || '').trim().toLowerCase() : '';
  }

  document.addEventListener('click', function(e) {
    if (!isAppWinActive()) return;
    var rawTarget = (e.composedPath && e.composedPath()[0]) || e.target;
    if (!rawTarget || !rawTarget.closest) return;
    var anchor = rawTarget.closest('a');
    if (!anchor) return;
    var tgt = (anchor.getAttribute('target') || resolveBaseTarget() || '').trim().toLowerCase();
    if (tgt && tgt !== '_self' && tgt !== '_top' && tgt !== '_parent') {
      anchor.setAttribute('target', '_self');
    }
  }, true);

  document.addEventListener('auxclick', function(e) {
    if (!isAppWinActive() || e.button !== 1) return;
    var rawTarget = (e.composedPath && e.composedPath()[0]) || e.target;
    if (!rawTarget || !rawTarget.closest) return;
    var anchor = rawTarget.closest('a');
    if (anchor && anchor.href && /^https?:/i.test(anchor.href)) {
      e.preventDefault();
      anchor.setAttribute('target', '_self');
      navSelf(anchor.href);
    }
  }, true);

  document.addEventListener('submit', function(e) {
    if (!isAppWinActive()) return;
    var form = e.target;
    if (form && form.tagName === 'FORM') {
      var tgt = (form.getAttribute('target') || resolveBaseTarget() || '').trim().toLowerCase();
      if (tgt && tgt !== '_self' && tgt !== '_top' && tgt !== '_parent') {
        form.setAttribute('target', '_self');
      }
    }
  }, true);
})();
"##;

    fs::write(ext_dir.join("manifest.json"), manifest_json.as_bytes())
        .map_err(|e| format!("写入 manifest.json 失败: {e}"))?;
    fs::write(ext_dir.join("background.js"), background_js.as_bytes())
        .map_err(|e| format!("写入 background.js 失败: {e}"))?;
    fs::write(ext_dir.join("content_bridge.js"), content_bridge_js.as_bytes())
        .map_err(|e| format!("写入 content_bridge.js 失败: {e}"))?;
    fs::write(ext_dir.join("content.js"), content_js.as_bytes())
        .map_err(|e| format!("写入 content.js 失败: {e}"))?;

    if open_dir.unwrap_or(true) {
        open_path_with_os(&ext_dir)?;
    }
    Ok(ext_dir.to_string_lossy().to_string())
}

#[tauri::command]
async fn cmd_prepare_manga_login_sync_extension(
    app: tauri::AppHandle,
    open_dir: Option<bool>,
) -> Result<String, String> {
    let base_dir = resolve_storage_dir(&app)?;
    let ext_dir = base_dir.join("MangaCleanLoginSyncExtension");
    fs::create_dir_all(&ext_dir).map_err(|e| format!("创建纯漫画登录态同步扩展目录失败: {e}"))?;
    let active_bridge_port = manga_collect_bridge::current_port();

    let manifest_json = r##"{
  "manifest_version": 3,
  "name": "纯漫画纯净窗 · 登录态同步助手",
  "version": "1.0.0",
  "description": "仅用于手动将当前网站登录 Cookie 同步到软件内置「纯漫画纯净浏览」窗口，不修改浏览器窗口行为。",
  "permissions": ["tabs", "cookies"],
  "host_permissions": [
    "http://127.0.0.1/*",
    "http://localhost/*",
    "http://*/*",
    "https://*/*"
  ],
  "action": {
    "default_popup": "popup.html",
    "default_title": "同步当前网站登录态到纯漫画纯净窗"
  },
  "background": {
    "service_worker": "background.js"
  }
}
"##;

    let background_js = format!(
        r##"const BRIDGE_PORTS = Array.from(new Set([{active_bridge_port}, 47921, 47922, 47923, 47924, 47925]));

function isHttpUrl(url) {{
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}}

async function collectTabCookiesForApp(url) {{
  if (!isHttpUrl(url) || !chrome.cookies) return [];
  const all = [];
  const seen = new Set();
  const pushList = (list) => {{
    if (!Array.isArray(list)) return;
    for (const c of list) {{
      if (!c || !c.name) continue;
      const key = `${{c.domain}}|${{c.path}}|${{c.name}}`;
      if (seen.has(key)) continue;
      seen.add(key);
      all.push({{
        name: c.name,
        value: c.value || '',
        domain: c.domain || '',
        path: c.path || '/',
        secure: Boolean(c.secure),
        httpOnly: Boolean(c.httpOnly)
      }});
    }}
  }};
  try {{
    pushList(await chrome.cookies.getAll({{ url }}));
    const host = new URL(url).hostname;
    const parts = host.split('.');
    const rootDomain = parts.length >= 2 ? parts.slice(-2).join('.') : host;
    pushList(await chrome.cookies.getAll({{ domain: rootDomain }}));
  }} catch (_) {{}}
  return all;
}}

async function syncCookiesToApp(url) {{
  const cookies = await collectTabCookiesForApp(url);
  if (!cookies.length) return {{ ok: false, saved: 0, error: '当前网站无可读 Cookie' }};
  let lastErr = '未连接到追番养肥看板桌面端';
  for (const port of BRIDGE_PORTS) {{
    try {{
      const res = await fetch(`http://127.0.0.1:${{port}}/sync-cookies`, {{
        method: 'POST',
        headers: {{ 'Content-Type': 'application/json' }},
        body: JSON.stringify({{ url, cookies }}),
      }});
      if (res.ok) {{
        const data = await res.json().catch(() => ({{ ok: true, saved: cookies.length }}));
        if (data && data.ok !== false) return {{ ok: true, saved: data.saved || cookies.length }};
      }}
      lastErr = `HTTP ${{res.status}}`;
    }} catch (e) {{
      lastErr = String(e || lastErr);
    }}
  }}
  return {{ ok: false, saved: 0, error: lastErr }};
}}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {{
  if (msg && msg.type === 'SYNC_TAB_COOKIES' && msg.url) {{
    syncCookiesToApp(msg.url)
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({{ ok: false, saved: 0, error: String(e) }}));
    return true;
  }}
}});
"##
    );

    let popup_html = r##"<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  body { width: 290px; margin: 0; padding: 12px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: 12px; color: #18181b; background: #fff; }
  h3 { margin: 0 0 8px; font-size: 13px; }
  .host { font-size: 11px; color: #71717a; margin-bottom: 10px; word-break: break-all; background: #f4f4f5; padding: 6px 8px; border-radius: 8px; }
  button { width: 100%; padding: 8px 10px; border-radius: 8px; border: none; background: linear-gradient(135deg, #ec4899, #f43f5e); color: #fff; font-weight: 600; font-size: 12px; cursor: pointer; }
  button:hover { opacity: 0.92; }
  #status { font-size: 11px; min-height: 16px; color: #059669; margin-top: 8px; }
</style>
</head>
<body>
  <h3>纯漫画纯净窗 · 登录态同步</h3>
  <div id="site" class="host">正在读取当前标签页…</div>
  <button id="syncBtn">同步当前网站登录态到纯漫画纯净窗</button>
  <div id="status"></div>
  <script src="popup.js"></script>
</body>
</html>
"##;

    let popup_js = r##"(async function() {
  const siteEl = document.getElementById('site');
  const syncBtn = document.getElementById('syncBtn');
  const statusEl = document.getElementById('status');

  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs && tabs[0];
  if (!tab || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    siteEl.textContent = '请先切换到已登录的 http/https 漫画网页标签页';
    syncBtn.disabled = true;
    return;
  }
  siteEl.textContent = tab.url;

  syncBtn.onclick = function() {
    statusEl.style.color = '#52525b';
    statusEl.textContent = '正在同步登录 Cookie…';
    chrome.runtime.sendMessage({ type: 'SYNC_TAB_COOKIES', url: tab.url }, function(res) {
      if (res && res.ok) {
        statusEl.style.color = '#059669';
        statusEl.textContent = '✓ 已同步 ' + (res.saved || 0) + ' 条登录态到纯漫画纯净窗！';
      } else {
        statusEl.style.color = '#e11d48';
        statusEl.textContent = '同步失败：' + ((res && res.error) || '请确认桌面端已启动');
      }
    });
  };
})();
"##;

    fs::write(ext_dir.join("manifest.json"), manifest_json.as_bytes())
        .map_err(|e| format!("写入 manifest.json 失败: {e}"))?;
    fs::write(ext_dir.join("background.js"), background_js.as_bytes())
        .map_err(|e| format!("写入 background.js 失败: {e}"))?;
    fs::write(ext_dir.join("popup.html"), popup_html.as_bytes())
        .map_err(|e| format!("写入 popup.html 失败: {e}"))?;
    fs::write(ext_dir.join("popup.js"), popup_js.as_bytes())
        .map_err(|e| format!("写入 popup.js 失败: {e}"))?;

    if open_dir.unwrap_or(true) {
        open_path_with_os(&ext_dir)?;
    }
    Ok(ext_dir.to_string_lossy().to_string())
}

#[tauri::command]
async fn cmd_open_in_browser(
    app: tauri::AppHandle,
    url: String,
    browser_exe: String,
    app_mode: Option<bool>,
    isolate_clean_profile: Option<bool>,
) -> Result<(), String> {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return Err("仅支持打开 http/https 网页地址".to_string());
    }

    let exe_trimmed = browser_exe.trim();
    if exe_trimmed.is_empty() {
        return cmd_open_external_url(trimmed.to_string()).await;
    }

    let exe_lower = exe_trimmed.to_ascii_lowercase();
    let use_app = app_mode.unwrap_or(true);
    let use_isolated = isolate_clean_profile.unwrap_or(false);
    let is_firefox = exe_lower.contains("firefox");

    if (exe_trimmed.contains('\\') || exe_trimmed.contains('/')) && !Path::new(exe_trimmed).exists() {
        return Err(format!("找不到指定的浏览器程序: {exe_trimmed}"));
    }

    #[cfg(target_os = "windows")]
    let (target_exe_name, before_hwnds, board_hwnd) = if use_app {
        let exe_name = Path::new(exe_trimmed)
            .file_name()
            .map(|s| s.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        let before = if !exe_name.is_empty() {
            win32_topmost::snapshot_browser_hwnds(&exe_name)
        } else {
            std::collections::HashSet::new()
        };
        let board = app
            .get_webview_window("main")
            .or_else(|| app.webview_windows().into_values().next())
            .and_then(|w| w.hwnd().ok())
            .map(|h| h.0 as isize)
            .unwrap_or(0);
        (exe_name, before, board)
    } else {
        (String::new(), std::collections::HashSet::new(), 0)
    };

    #[cfg(not(target_os = "windows"))]
    let _ = (&app, use_isolated);

    let mut cmd = Command::new(exe_trimmed);
    #[cfg(target_os = "windows")]
    let mut spawn_cdp_guard: Option<(u16, std::sync::Arc<std::sync::atomic::AtomicBool>)> = None;

    if is_firefox {
        if use_app {
            cmd.arg("-new-window").arg(trimmed);
        } else {
            cmd.arg(trimmed);
        }
    } else {
        #[cfg(target_os = "windows")]
        if use_isolated {
            let browser_stem = Path::new(exe_trimmed)
                .file_stem()
                .map(|s| s.to_string_lossy().to_ascii_lowercase())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "chromium".to_string());
            if let Ok(base_dir) = resolve_storage_dir(&app) {
                let profile_dir = base_dir.join("CleanBrowserProfile").join(&browser_stem);
                if fs::create_dir_all(&profile_dir).is_ok() {
                    let profile_key = profile_dir.to_string_lossy().to_string();
                    let (port, maybe_flag) = cdp_guard::acquire_profile_port(&profile_key);
                    cmd.arg(format!("--user-data-dir={profile_key}"));
                    if use_app {
                        cmd.arg(format!("--remote-debugging-port={port}"));
                        cmd.arg(format!("--remote-allow-origins=http://127.0.0.1:{port}"));
                    }
                    cmd.arg("--no-first-run");
                    cmd.arg("--no-default-browser-check");
                    cmd.arg("--autoplay-policy=no-user-gesture-required");
                    let net_cfg = read_network_config_from_path(&base_dir.join(NETWORK_CFG_NAME))
                        .unwrap_or_else(find_startup_network_config);
                    for a in collect_network_browser_args(&net_cfg, false) {
                        cmd.arg(a);
                    }
                    if use_app {
                        if let Some(flag) = maybe_flag {
                            spawn_cdp_guard = Some((port, flag));
                        }
                    }
                }
            }
        }
        if use_app {
            if !use_isolated {
                cmd.arg("--autoplay-policy=no-user-gesture-required");
            }
            cmd.arg(format!("--app={trimmed}"));
        } else {
            cmd.arg(trimmed);
        }
    }

    cmd.spawn()
        .map_err(|e| format!("启动指定浏览器失败: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        if let Some((port, flag)) = spawn_cdp_guard {
            cdp_guard::spawn_clean_browser_cdp_guard(port, flag);
        }
        if use_app && !target_exe_name.is_empty() {
            win32_topmost::spawn_keep_above_board_watcher(target_exe_name, before_hwnds, board_hwnd);
        }
    }

    Ok(())
}

// ============================================================================
// ASMR 版块后端支持：网址/RJ号解析、大文件断点下载、本地文件夹扫描与 HTTP Range 流媒体服务
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsmrTrackPreview {
    pub id: String,
    pub title: String,
    pub folder: String,
    pub kind: String,
    pub stream_url: String,
    pub download_url: String,
    pub total_bytes: Option<u64>,
    pub duration_sec: Option<f64>,
    pub mime: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsmrPreviewResult {
    pub ok: bool,
    pub url: String,
    pub rj_code: String,
    pub title: String,
    pub circle: String,
    pub voice_actors: Vec<String>,
    pub cover_url: String,
    pub description: String,
    pub site_name: String,
    pub tags: Vec<String>,
    pub tracks: Vec<AsmrTrackPreview>,
    pub error: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsmrSiteWorkPreview {
    pub id: String,
    pub url: String,
    pub rj_code: Option<String>,
    pub title: String,
    pub circle: Option<String>,
    pub voice_actors: Vec<String>,
    pub cover_url: String,
    pub description: Option<String>,
    pub site_name: Option<String>,
    pub tags: Vec<String>,
    pub duration_sec: Option<f64>,
    pub has_subtitle: Option<bool>,
    pub rating: Option<f64>,
    pub dl_count: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsmrSiteNavLink {
    pub label: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsmrSiteBrowseResult {
    pub ok: bool,
    pub site_url: String,
    pub current_url: String,
    pub site_name: String,
    pub engine: String,
    pub supports_search: bool,
    pub page: u32,
    pub total_pages: Option<u32>,
    pub total_count: Option<u64>,
    pub has_next_page: bool,
    pub next_page_url: Option<String>,
    pub prev_page_url: Option<String>,
    pub works: Vec<AsmrSiteWorkPreview>,
    pub nav_links: Vec<AsmrSiteNavLink>,
    pub error: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsmrFacetOption {
    pub label: String,
    pub query: String,
    pub count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsmrSiteFacetsResult {
    pub ok: bool,
    pub tags: Vec<AsmrFacetOption>,
    pub circles: Vec<AsmrFacetOption>,
    pub vas: Vec<AsmrFacetOption>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaSiteWorkPreview {
    pub id: String,
    pub url: String,
    pub title: String,
    pub author: Option<String>,
    pub cover_url: String,
    pub description: Option<String>,
    pub site_name: Option<String>,
    pub tags: Vec<String>,
    pub status_label: Option<String>,
    pub total_count: Option<u32>,
    pub unit: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaSiteNavLink {
    pub label: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaSiteBrowseResult {
    pub ok: bool,
    pub site_url: String,
    pub current_url: String,
    pub site_name: String,
    pub engine: String,
    pub supports_search: bool,
    pub page: u32,
    pub total_pages: Option<u32>,
    pub total_count: Option<u64>,
    pub has_next_page: bool,
    pub next_page_url: Option<String>,
    pub prev_page_url: Option<String>,
    pub works: Vec<MangaSiteWorkPreview>,
    pub nav_links: Vec<MangaSiteNavLink>,
    pub error: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsmrDownloadResult {
    pub local_path: String,
    pub bytes: u64,
    pub mime: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsmrLocalScanResult {
    pub folder_path: String,
    pub title: String,
    pub cover_path: String,
    pub tracks: Vec<AsmrTrackPreviewWithLocal>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsmrTrackPreviewWithLocal {
    pub id: String,
    pub title: String,
    pub folder: String,
    pub kind: String,
    pub local_path: String,
    pub downloaded_bytes: u64,
    pub mime: String,
}

mod asmr_server {
    use std::collections::HashSet;
    use std::fs::File;
    use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
    use std::net::TcpListener;
    use std::path::{Path, PathBuf};
    use std::sync::{Mutex, OnceLock};
    use std::time::{SystemTime, UNIX_EPOCH};

    struct ServerState {
        port: u16,
        token: String,
        allowed_files: Mutex<HashSet<PathBuf>>,
    }

    static SERVER: OnceLock<Result<ServerState, String>> = OnceLock::new();

    pub fn is_allowed_media_ext(path: &Path) -> bool {
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        matches!(
            ext.as_str(),
            "mp3" | "flac" | "wav" | "m4a" | "aac" | "ogg" | "opus" | "wma" | "lrc" | "vtt" | "srt" | "ass" | "txt"
        )
    }

    pub fn mime_for_media_path(path: &Path) -> &'static str {
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        match ext.as_str() {
            "mp3" => "audio/mpeg",
            "flac" => "audio/flac",
            "wav" => "audio/wav",
            "m4a" | "aac" => "audio/mp4",
            "ogg" => "audio/ogg",
            "opus" => "audio/opus",
            "wma" => "audio/x-ms-wma",
            "vtt" => "text/vtt; charset=utf-8",
            "lrc" | "srt" | "txt" => "text/plain; charset=utf-8",
            _ => "application/octet-stream",
        }
    }

    fn percent_decode(raw: &str) -> String {
        let bytes = raw.as_bytes();
        let mut out = Vec::with_capacity(bytes.len());
        let mut i = 0;
        while i < bytes.len() {
            if bytes[i] == b'%' && i + 2 < bytes.len() {
                if let (Some(hi), Some(lo)) = (
                    (bytes[i + 1] as char).to_digit(16),
                    (bytes[i + 2] as char).to_digit(16),
                ) {
                    out.push(((hi << 4) | lo) as u8);
                    i += 3;
                    continue;
                }
            } else if bytes[i] == b'+' {
                out.push(b' ');
                i += 1;
                continue;
            }
            out.push(bytes[i]);
            i += 1;
        }
        String::from_utf8_lossy(&out).to_string()
    }

    fn percent_encode(raw: &str) -> String {
        let mut out = String::with_capacity(raw.len() * 2);
        for &b in raw.as_bytes() {
            let unreserved = b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~');
            if unreserved {
                out.push(b as char);
            } else {
                out.push_str(&format!("%{:02X}", b));
            }
        }
        out
    }

    fn make_token() -> String {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let pid = std::process::id() as u128;
        let mix = nanos ^ (pid.wrapping_mul(0x9e37_79b9_7f4a_7c15));
        format!("{:016x}{:08x}", (mix >> 32) as u64, (mix & 0xffff_ffff) as u32)
    }

    fn parse_range_header(raw: &str, total: u64) -> Option<(u64, u64)> {
        if total == 0 {
            return None;
        }
        let s = raw.trim();
        let rest = s.strip_prefix("bytes=")?;
        let first = rest.split(',').next()?.trim();
        let (start_s, end_s) = first.split_once('-')?;
        if start_s.is_empty() {
            let suffix = end_s.trim().parse::<u64>().ok()?;
            if suffix == 0 {
                return None;
            }
            let take = suffix.min(total);
            return Some((total - take, total - 1));
        }
        let start = start_s.trim().parse::<u64>().ok()?;
        if start >= total {
            return None;
        }
        let end = if end_s.trim().is_empty() {
            total - 1
        } else {
            end_s.trim().parse::<u64>().ok()?.min(total - 1)
        };
        if end < start {
            return None;
        }
        Some((start, end))
    }

    fn handle_conn(mut stream: std::net::TcpStream, state: &ServerState) {
        let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(10)));
        let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(30)));

        let mut reader = match stream.try_clone() {
            Ok(cloned) => BufReader::new(cloned),
            Err(_) => return,
        };

        let mut request_line = String::new();
        if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
            return;
        }
        let parts: Vec<&str> = request_line.trim().split_whitespace().collect();
        if parts.len() < 2 {
            return;
        }
        let method = parts[0].to_ascii_uppercase();
        let raw_target = parts[1];

        let mut range_header: Option<String> = None;
        loop {
            let mut line = String::new();
            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        break;
                    }
                    if let Some((k, v)) = trimmed.split_once(':') {
                        if k.trim().eq_ignore_ascii_case("range") {
                            range_header = Some(v.trim().to_string());
                        }
                    }
                }
            }
        }

        if method == "OPTIONS" {
            let _ = stream.write_all(
                b"HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range\r\nConnection: close\r\n\r\n",
            );
            return;
        }

        if method != "GET" && method != "HEAD" {
            let _ = stream.write_all(b"HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n");
            return;
        }

        let query = raw_target.split_once('?').map(|(_, q)| q).unwrap_or("");
        let mut token = String::new();
        let mut req_path = String::new();
        for pair in query.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                if k == "token" {
                    token = percent_decode(v);
                } else if k == "path" {
                    req_path = percent_decode(v);
                }
            }
        }

        if token != state.token || req_path.is_empty() {
            let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
            return;
        }

        let canon = match std::fs::canonicalize(&req_path) {
            Ok(p) => p,
            Err(_) => {
                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
                return;
            }
        };

        let is_authorized = state
            .allowed_files
            .lock()
            .map(|guard| guard.contains(&canon))
            .unwrap_or(false);

        if !is_authorized || !canon.is_file() || !is_allowed_media_ext(&canon) {
            let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
            return;
        }

        let mut file = match File::open(&canon) {
            Ok(f) => f,
            Err(_) => {
                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
                return;
            }
        };

        let total_len = match file.metadata() {
            Ok(m) => m.len(),
            Err(_) => {
                let _ = stream.write_all(b"HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n");
                return;
            }
        };

        let mime = mime_for_media_path(&canon);

        if let Some(ref raw_range) = range_header {
            if let Some((start, end)) = parse_range_header(raw_range, total_len) {
                let chunk_len = end - start + 1;
                let headers = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Range: bytes {start}-{end}/{total_len}\r\nContent-Length: {chunk_len}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
                );
                if stream.write_all(headers.as_bytes()).is_err() {
                    return;
                }
                if method == "HEAD" {
                    return;
                }
                if file.seek(SeekFrom::Start(start)).is_err() {
                    return;
                }
                let mut remaining = chunk_len;
                let mut buf = [0u8; 64 * 1024];
                while remaining > 0 {
                    let to_read = (remaining as usize).min(buf.len());
                    match file.read(&mut buf[..to_read]) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            if stream.write_all(&buf[..n]).is_err() {
                                break;
                            }
                            remaining -= n as u64;
                        }
                    }
                }
                return;
            }
            let headers = format!(
                "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total_len}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n"
            );
            let _ = stream.write_all(headers.as_bytes());
            return;
        }

        let headers = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Length: {total_len}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        );
        if stream.write_all(headers.as_bytes()).is_err() {
            return;
        }
        if method == "HEAD" {
            return;
        }
        let mut buf = [0u8; 64 * 1024];
        loop {
            match file.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if stream.write_all(&buf[..n]).is_err() {
                        break;
                    }
                }
            }
        }
    }

    fn ensure_started() -> Result<&'static ServerState, String> {
        let res = SERVER.get_or_init(|| {
            let listener = TcpListener::bind("127.0.0.1:0")
                .map_err(|e| format!("启动本地音频流服务失败: {e}"))?;
            let port = listener
                .local_addr()
                .map_err(|e| format!("读取本地服务端口失败: {e}"))?
                .port();
            let token = make_token();
            let state = ServerState {
                port,
                token,
                allowed_files: Mutex::new(HashSet::new()),
            };
            std::thread::spawn(move || {
                for conn in listener.incoming().flatten() {
                    if let Some(Ok(ref st)) = SERVER.get() {
                        std::thread::spawn(move || handle_conn(conn, st));
                    }
                }
            });
            Ok(state)
        });
        res.as_ref().map_err(|e| e.clone())
    }

    pub fn register_and_build_url(local_path: &Path) -> Result<String, String> {
        let state = ensure_started()?;
        let canon = std::fs::canonicalize(local_path)
            .map_err(|e| format!("定位本地音频文件失败: {e}"))?;
        if !canon.is_file() || !is_allowed_media_ext(&canon) {
            return Err("不支持的本地媒体文件类型".to_string());
        }
        if let Ok(mut guard) = state.allowed_files.lock() {
            guard.insert(canon.clone());
        }
        let encoded_path = percent_encode(&canon.to_string_lossy());
        Ok(format!(
            "http://127.0.0.1:{}/stream?token={}&path={}",
            state.port, state.token, encoded_path
        ))
    }
}

fn asmr_dir_cfg_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let (base, _) = resolve_instance_base_dir(app)?;
    fs::create_dir_all(&base).map_err(|e| format!("无法创建配置目录: {e}"))?;
    Ok(base.join(ASMR_DIR_CFG_NAME))
}

fn resolve_asmr_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(cfg_path) = asmr_dir_cfg_path(app) {
        if let Ok(raw) = fs::read_to_string(&cfg_path) {
            let custom = raw.trim();
            if !custom.is_empty() {
                let p = PathBuf::from(custom);
                fs::create_dir_all(&p).map_err(|e| format!("无法创建 ASMR 下载目录: {e}"))?;
                return Ok(p);
            }
        }
    }
    let dir = resolve_storage_dir(app)?.join("asmr_library");
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建默认 ASMR 下载目录: {e}"))?;
    Ok(dir)
}

fn sanitize_asmr_segment(raw: &str, fallback: &str) -> String {
    let mut cleaned = String::with_capacity(raw.len());
    for ch in raw.trim().chars() {
        if ch.is_control()
            || matches!(
                ch,
                '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'
            )
        {
            cleaned.push('_');
        } else {
            cleaned.push(ch);
        }
    }
    let trimmed = cleaned.trim_matches(|c: char| c == '.' || c.is_whitespace());
    let mut out = if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        fallback.to_string()
    } else {
        trimmed.to_string()
    };
    if out.chars().count() > 96 {
        out = out.chars().take(96).collect();
    }
    out
}

fn classify_asmr_ext(raw_ext: &str) -> (&'static str, &'static str) {
    match raw_ext.trim().trim_start_matches('.').to_ascii_lowercase().as_str() {
        "mp3" => ("audio", "audio/mpeg"),
        "flac" => ("audio", "audio/flac"),
        "wav" => ("audio", "audio/wav"),
        "m4a" | "aac" => ("audio", "audio/mp4"),
        "ogg" => ("audio", "audio/ogg"),
        "opus" => ("audio", "audio/opus"),
        "wma" => ("audio", "audio/x-ms-wma"),
        "vtt" => ("subtitle", "text/vtt"),
        "lrc" | "srt" | "txt" | "ass" => ("subtitle", "text/plain"),
        "zip" | "rar" | "7z" => ("archive", "application/octet-stream"),
        _ => ("other", "application/octet-stream"),
    }
}

fn curl_fetch_raw(
    url: &str,
    referer: Option<&str>,
    accept: &str,
    max_filesize: &str,
    timeout_secs: &str,
    tmp_dir: &Path,
    base_dir: Option<&Path>,
    prefix: &str,
) -> Result<(u16, String, String, Vec<u8>), String> {
    curl_fetch_raw_with_ua(
        url,
        referer,
        accept,
        max_filesize,
        timeout_secs,
        tmp_dir,
        base_dir,
        prefix,
        None,
    )
}

fn curl_fetch_raw_with_ua(
    url: &str,
    referer: Option<&str>,
    accept: &str,
    max_filesize: &str,
    timeout_secs: &str,
    tmp_dir: &Path,
    base_dir: Option<&Path>,
    prefix: &str,
    user_agent: Option<&str>,
) -> Result<(u16, String, String, Vec<u8>), String> {
    let tmp_path = next_temp_file_path(tmp_dir, prefix);
    let _guard = TempFileGuard(tmp_path.clone());
    let (proxy, ignore_cert) = resolve_effective_network_for_curl(base_dir);
    let mut cmd = build_curl_base_command(proxy.as_deref(), ignore_cert, max_filesize);
    cmd.args([
        "--max-time",
        timeout_secs,
        "--connect-timeout",
        "12",
        "-sSL",
        "-H",
        &format!("Accept: {accept}"),
        "-H",
        "Accept-Language: zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7",
    ]);
    if let Some(ua) = user_agent {
        if !ua.trim().is_empty() {
            cmd.args(["-A", ua.trim()]);
        }
    }
    if let Some(ref_url) = referer {
        if !ref_url.trim().is_empty() {
            cmd.args(["-e", ref_url.trim()]);
        }
    }
    cmd.args([
        "-w",
        "__ATP_META__%{http_code}\t%{content_type}\t%{url_effective}",
        "-o",
    ])
    .arg(&tmp_path)
    .arg(url.trim());

    let output = cmd.output().map_err(|e| format!("请求网络失败: {e}"))?;
    let stdout_str = String::from_utf8_lossy(&output.stdout);
    let meta_line = stdout_str.rsplit("__ATP_META__").next().unwrap_or("");
    let meta_parts: Vec<&str> = meta_line.split('\t').collect();
    let http_code: u16 = meta_parts
        .first()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0);
    let content_type = meta_parts
        .get(1)
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();
    let final_url = meta_parts
        .get(2)
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or(url.trim())
        .to_string();

    if !output.status.success() || http_code == 0 {
        return Err("连接目标站点失败，请检查网络或代理设置".to_string());
    }
    let bytes = fs::read(&tmp_path).unwrap_or_default();
    Ok((http_code, content_type, final_url, bytes))
}

fn extract_rj_info(input: &str) -> Option<(String, String)> {
    let bytes = input.as_bytes();
    for i in 0..bytes.len().saturating_sub(5) {
        if (bytes[i] == b'r' || bytes[i] == b'R') && (bytes[i + 1] == b'j' || bytes[i + 1] == b'J') {
            let mut end = i + 2;
            while end < bytes.len() && bytes[end].is_ascii_digit() {
                end += 1;
            }
            let digits_len = end - (i + 2);
            if (5..=10).contains(&digits_len) {
                let digits = &input[i + 2..end];
                let rj_upper = format!("RJ{digits}");
                let stripped = digits.trim_start_matches('0');
                let api_id = if stripped.is_empty() { "0" } else { stripped };
                return Some((rj_upper, api_id.to_string()));
            }
        }
    }
    None
}

fn resolve_api_media_url(raw: &str, api_base: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return trimmed.to_string();
    }
    if trimmed.starts_with("//") {
        return format!("https:{trimmed}");
    }
    if trimmed.starts_with('/') {
        return format!("{}{}", api_base.trim_end_matches('/'), trimmed);
    }
    format!("{}/{}", api_base.trim_end_matches('/'), trimmed)
}

fn flatten_kikoeru_tracks(
    nodes: &[serde_json::Value],
    folder_prefix: &str,
    api_base: &str,
    out: &mut Vec<AsmrTrackPreview>,
) {
    for node in nodes {
        let node_type = node
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let title = node
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("未命名音轨")
            .trim()
            .to_string();

        if node_type == "folder" {
            let next_folder = if folder_prefix.is_empty() {
                title.clone()
            } else {
                format!("{folder_prefix}/{title}")
            };
            if let Some(children) = node.get("children").and_then(|v| v.as_array()) {
                flatten_kikoeru_tracks(children, &next_folder, api_base, out);
            }
            continue;
        }

        let ext = title.rsplit('.').next().unwrap_or("");
        let (ext_kind, ext_mime) = classify_asmr_ext(ext);
        let kind = if ext_kind != "other" {
            ext_kind
        } else if node_type == "audio" {
            "audio"
        } else if node_type == "text" {
            "subtitle"
        } else {
            "other"
        };
        if kind != "audio" && kind != "subtitle" && kind != "archive" {
            continue;
        }

        let raw_stream = node
            .get("mediaStreamUrl")
            .or_else(|| node.get("streamUrl"))
            .or_else(|| node.get("mediaDownloadUrl"))
            .or_else(|| node.get("downloadUrl"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let raw_dl = node
            .get("mediaDownloadUrl")
            .or_else(|| node.get("downloadUrl"))
            .or_else(|| node.get("mediaStreamUrl"))
            .or_else(|| node.get("streamUrl"))
            .and_then(|v| v.as_str())
            .unwrap_or("");

        let stream_url = resolve_api_media_url(raw_stream, api_base);
        let download_url = resolve_api_media_url(raw_dl, api_base);
        if stream_url.is_empty() && download_url.is_empty() {
            continue;
        }

        let total_bytes = node.get("size").and_then(|v| v.as_u64());
        let duration_sec = node.get("duration").and_then(|v| v.as_f64());
        let idx = out.len() + 1;

        out.push(AsmrTrackPreview {
            id: format!("trk-{idx}"),
            title,
            folder: folder_prefix.to_string(),
            kind: kind.to_string(),
            stream_url: if stream_url.is_empty() {
                download_url.clone()
            } else {
                stream_url
            },
            download_url: if download_url.is_empty() {
                resolve_api_media_url(raw_stream, api_base)
            } else {
                download_url
            },
            total_bytes,
            duration_sec,
            mime: ext_mime.to_string(),
        });
    }
}

fn try_fetch_kikoeru_work(
    rj_upper: &str,
    api_id: &str,
    preferred_host: Option<&str>,
    tmp_dir: &Path,
    base_dir: Option<&Path>,
) -> Option<AsmrPreviewResult> {
    let mut bases: Vec<String> = Vec::new();
    if let Some(h) = preferred_host {
        let hl = h.trim_start_matches("www.").to_ascii_lowercase();
        if hl.starts_with("api.") {
            bases.push(format!("https://{hl}"));
        } else if hl.contains("asmr") {
            bases.push(format!("https://api.{hl}"));
        }
    }
    for cand in [
        "https://api.asmr-200.com",
        "https://api.asmr.one",
        "https://api.asmr-100.com",
        "https://api.asmr-300.com",
    ] {
        if !bases.iter().any(|b| b == cand) {
            bases.push(cand.to_string());
        }
    }

    for api_base in bases {
        let info_url = format!("{api_base}/api/workInfo/{api_id}");
        let Ok((code, _ct, _final, bytes)) = curl_fetch_raw(
            &info_url,
            Some("https://asmr.one/"),
            "application/json",
            "4194304",
            "15",
            tmp_dir,
            base_dir,
            "asmr_info",
        ) else {
            continue;
        };
        if code >= 400 || bytes.is_empty() {
            continue;
        }
        let Ok(info) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
            continue;
        };
        let title = info
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if title.is_empty() {
            continue;
        }

        let circle = info
            .get("circle")
            .and_then(|c| c.get("name"))
            .and_then(|v| v.as_str())
            .or_else(|| info.get("name").and_then(|v| v.as_str()))
            .unwrap_or("")
            .trim()
            .to_string();

        let mut voice_actors = Vec::new();
        if let Some(vas) = info.get("vas").and_then(|v| v.as_array()) {
            for va in vas {
                if let Some(name) = va.get("name").and_then(|v| v.as_str()) {
                    let t = name.trim();
                    if !t.is_empty() && !voice_actors.iter().any(|x| x == t) {
                        voice_actors.push(t.to_string());
                    }
                }
            }
        }

        let mut tags = Vec::new();
        if let Some(tag_arr) = info.get("tags").and_then(|v| v.as_array()) {
            for tg in tag_arr {
                if let Some(name) = tg
                    .get("i18n")
                    .and_then(|i| i.get("zh-cn"))
                    .and_then(|z| z.get("name"))
                    .and_then(|v| v.as_str())
                    .or_else(|| tg.get("name").and_then(|v| v.as_str()))
                {
                    let t = name.trim();
                    if !t.is_empty() && !tags.iter().any(|x| x == t) {
                        tags.push(t.to_string());
                    }
                }
            }
        }

        let raw_cover = info
            .get("mainCoverUrl")
            .or_else(|| info.get("coverUrl"))
            .or_else(|| info.get("samCoverUrl"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let cover_url = if raw_cover.is_empty() {
            format!("{api_base}/api/cover/{api_id}.jpg?type=main")
        } else {
            resolve_api_media_url(raw_cover, &api_base)
        };

        let rj_display = info
            .get("source_id")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| rj_upper.to_string());

        let tracks_url = format!("{api_base}/api/tracks/{api_id}?v=2");
        let mut tracks: Vec<AsmrTrackPreview> = Vec::new();
        if let Ok((tc, _tct, _tf, tbytes)) = curl_fetch_raw(
            &tracks_url,
            Some("https://asmr.one/"),
            "application/json",
            "8388608",
            "20",
            tmp_dir,
            base_dir,
            "asmr_tracks",
        ) {
            if tc < 400 {
                if let Ok(arr) = serde_json::from_slice::<Vec<serde_json::Value>>(&tbytes) {
                    flatten_kikoeru_tracks(&arr, "", &api_base, &mut tracks);
                }
            }
        }

        let description = info
            .get("intro")
            .or_else(|| info.get("description"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();

        return Some(AsmrPreviewResult {
            ok: true,
            url: format!("https://asmr.one/work/{rj_display}"),
            rj_code: rj_display,
            title,
            circle,
            voice_actors,
            cover_url,
            description,
            site_name: "ASMR.one".to_string(),
            tags,
            tracks,
            error: String::new(),
        });
    }
    None
}

fn push_asmr_track_candidate(
    tracks: &mut Vec<AsmrTrackPreview>,
    seen_urls: &mut std::collections::HashSet<String>,
    page_url: &tauri::Url,
    raw_url: &str,
    custom_title: &str,
) {
    if let Some(resolved) = resolve_candidate_url_with_base(raw_url, page_url) {
        if !seen_urls.insert(resolved.clone()) {
            return;
        }
        let parsed_cand: Option<tauri::Url> = resolved.parse().ok();
        let path_part = parsed_cand
            .as_ref()
            .map(|u| u.path().to_string())
            .unwrap_or_else(|| resolved.clone());
        let file_name = path_part.rsplit('/').next().unwrap_or("");
        let ext = file_name.rsplit('.').next().unwrap_or("");
        let (kind, mime) = classify_asmr_ext(ext);
        if kind != "audio" && kind != "subtitle" && kind != "archive" {
            return;
        }
        let next_idx = tracks.len() + 1;
        let title = if !custom_title.trim().is_empty() {
            custom_title.trim().to_string()
        } else if !file_name.is_empty() {
            file_name.to_string()
        } else {
            format!("音轨 {next_idx}")
        };
        tracks.push(AsmrTrackPreview {
            id: format!("trk-{next_idx}"),
            title,
            folder: String::new(),
            kind: kind.to_string(),
            stream_url: resolved.clone(),
            download_url: resolved,
            total_bytes: None,
            duration_sec: None,
            mime: mime.to_string(),
        });
    }
}

fn extract_audio_tracks_from_html(html: &str, page_url: &tauri::Url) -> Vec<AsmrTrackPreview> {
    let mut tracks = Vec::new();
    let mut seen_urls = std::collections::HashSet::new();
    let lower = html.to_ascii_lowercase();

    for tag_kw in ["<audio", "<source", "<a"] {
        let mut pos = 0;
        while let Some(rel) = lower[pos..].find(tag_kw) {
            let start = pos + rel;
            let after_kw = start + tag_kw.len();
            if after_kw < lower.len()
                && (lower.as_bytes()[after_kw].is_ascii_whitespace()
                    || lower.as_bytes()[after_kw] == b'>')
            {
                if let Some(end_rel) = lower[start..].find('>') {
                    let tag = &html[start..=start + end_rel];
                    let attrs = parse_tag_attrs_simple(tag);
                    let cand = attrs
                        .get("src")
                        .or_else(|| attrs.get("data-src"))
                        .or_else(|| attrs.get("href"))
                        .map(String::as_str)
                        .unwrap_or("");
                    let title_attr = attrs
                        .get("title")
                        .or_else(|| attrs.get("download"))
                        .map(String::as_str)
                        .unwrap_or("");
                    if !cand.is_empty() {
                        push_asmr_track_candidate(
                            &mut tracks,
                            &mut seen_urls,
                            page_url,
                            cand,
                            title_attr,
                        );
                    }
                    pos = start + end_rel + 1;
                    continue;
                }
            }
            pos = after_kw;
        }
    }

    // Fallback: scan quoted media URLs in script/JSON blocks
    for quote in [b'"', b'\''] {
        if tracks.len() >= 80 {
            break;
        }
        let mut i = 0;
        let bytes = html.as_bytes();
        while i < bytes.len() && tracks.len() < 80 {
            if bytes[i] == quote {
                let start = i + 1;
                let mut end = start;
                while end < bytes.len() && bytes[end] != quote && (end - start) < 600 {
                    if bytes[end] == b'\n' || bytes[end] == b'\r' {
                        break;
                    }
                    end += 1;
                }
                if end < bytes.len() && bytes[end] == quote {
                    let seg = &html[start..end];
                    let seg_l = seg.to_ascii_lowercase();
                    if (seg_l.starts_with("http://") || seg_l.starts_with("https://") || seg_l.starts_with('/'))
                        && (seg_l.contains(".mp3")
                            || seg_l.contains(".flac")
                            || seg_l.contains(".wav")
                            || seg_l.contains(".m4a")
                            || seg_l.contains(".opus")
                            || seg_l.contains(".ogg")
                            || seg_l.contains(".lrc")
                            || seg_l.contains(".vtt"))
                    {
                        push_asmr_track_candidate(
                            &mut tracks,
                            &mut seen_urls,
                            page_url,
                            seg,
                            "",
                        );
                    }
                    i = end + 1;
                    continue;
                }
            }
            i += 1;
        }
    }

    tracks
}

#[tauri::command]
async fn cmd_get_asmr_download_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = resolve_asmr_dir(&app)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
async fn cmd_change_asmr_download_dir(
    app: tauri::AppHandle,
    new_dir: String,
) -> Result<String, String> {
    let trimmed = new_dir.trim();
    if trimmed.is_empty() {
        return Err("下载目录路径不能为空".to_string());
    }
    let target = PathBuf::from(trimmed);
    fs::create_dir_all(&target).map_err(|e| format!("无法创建目标目录: {e}"))?;
    let cfg_path = asmr_dir_cfg_path(&app)?;
    fs::write(&cfg_path, trimmed.as_bytes()).map_err(|e| format!("保存 ASMR 下载路径配置失败: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
async fn cmd_open_asmr_dir(app: tauri::AppHandle, subpath: Option<String>) -> Result<(), String> {
    let base = resolve_asmr_dir(&app)?;
    let target = if let Some(sub) = subpath {
        let trimmed = sub.trim();
        if trimmed.is_empty() {
            base
        } else {
            let candidate_abs = PathBuf::from(trimmed);
            if candidate_abs.is_absolute() && candidate_abs.exists() {
                candidate_abs
            } else {
                let safe_sub = sanitize_asmr_segment(trimmed, "");
                let joined = base.join(&safe_sub);
                if !safe_sub.is_empty() && joined.exists() {
                    joined
                } else {
                    base
                }
            }
        }
    } else {
        base
    };
    fs::create_dir_all(&target).map_err(|e| format!("无法打开下载目录: {e}"))?;
    open_path_with_os(&target)
}

#[tauri::command]
async fn cmd_fetch_asmr_preview(
    app: tauri::AppHandle,
    url: String,
) -> Result<AsmrPreviewResult, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("请输入 ASMR 作品网址或 RJ 号".to_string());
    }
    let base_dir = resolve_storage_dir(&app).ok();
    let tmp_dir = base_dir.clone().unwrap_or_else(std::env::temp_dir);
    let _ = fs::create_dir_all(&tmp_dir);

    let rj_opt = extract_rj_info(trimmed);
    let looks_like_url = trimmed.contains('.') || trimmed.to_ascii_lowercase().starts_with("http");
    let normalized_url = if looks_like_url {
        if trimmed.to_ascii_lowercase().starts_with("http://")
            || trimmed.to_ascii_lowercase().starts_with("https://")
        {
            trimmed.to_string()
        } else {
            format!("https://{trimmed}")
        }
    } else if let Some((ref rj_upper, _)) = rj_opt {
        format!("https://asmr.one/work/{rj_upper}")
    } else {
        return Err("请输入有效的 http/https 网址或 RJ 号（例如 RJ01234567）".to_string());
    };

    let parsed_input: tauri::Url = normalized_url
        .parse()
        .map_err(|_| "网址格式不正确".to_string())?;
    let host_lower = parsed_input.host_str().unwrap_or("").to_ascii_lowercase();

    if let Some((rj_upper, api_id)) = rj_opt.clone() {
        if !looks_like_url || host_lower.contains("asmr") {
            if let Some(kikoeru_res) =
                try_fetch_kikoeru_work(&rj_upper, &api_id, parsed_input.host_str(), &tmp_dir, base_dir.as_deref())
            {
                return Ok(kikoeru_res);
            }
        }
    }

    let fetch_attempt = curl_fetch_raw(
        parsed_input.as_str(),
        None,
        "text/html,application/xhtml+xml,application/xml;q=0.9,audio/*;q=0.8,*/*;q=0.7",
        "4194304",
        "20",
        &tmp_dir,
        base_dir.as_deref(),
        "asmr_html",
    );

    let (http_code, content_type, final_url_str, bytes) = match fetch_attempt {
        Ok(res) => res,
        Err(err_msg) => {
            if let Some((rj_upper, api_id)) = rj_opt {
                if let Some(kikoeru_res) =
                    try_fetch_kikoeru_work(&rj_upper, &api_id, None, &tmp_dir, base_dir.as_deref())
                {
                    return Ok(kikoeru_res);
                }
            }
            return Err(err_msg);
        }
    };

    if http_code >= 400 {
        if let Some((rj_upper, api_id)) = rj_opt {
            if let Some(kikoeru_res) =
                try_fetch_kikoeru_work(&rj_upper, &api_id, None, &tmp_dir, base_dir.as_deref())
            {
                return Ok(kikoeru_res);
            }
        }
        return Ok(AsmrPreviewResult {
            ok: false,
            url: final_url_str,
            rj_code: String::new(),
            title: String::new(),
            circle: String::new(),
            voice_actors: Vec::new(),
            cover_url: String::new(),
            description: String::new(),
            site_name: String::new(),
            tags: Vec::new(),
            tracks: Vec::new(),
            error: format!("目标网页返回状态码 {http_code}，可能存在访问限制，请检查代理或手动补充音轨"),
        });
    }

    let final_parsed: tauri::Url = final_url_str.parse().unwrap_or(parsed_input);
    let host_label = final_parsed
        .host_str()
        .unwrap_or("")
        .trim_start_matches("www.")
        .to_string();

    if content_type.starts_with("audio/") {
        let fname = final_parsed
            .path_segments()
            .and_then(|mut s| s.next_back())
            .unwrap_or("audio.mp3")
            .to_string();
        let ext = fname.rsplit('.').next().unwrap_or("mp3");
        let (_, mime) = classify_asmr_ext(ext);
        return Ok(AsmrPreviewResult {
            ok: true,
            url: final_url_str.clone(),
            rj_code: rj_opt.map(|x| x.0).unwrap_or_default(),
            title: fname.rsplit_once('.').map(|x| x.0).unwrap_or(&fname).to_string(),
            circle: String::new(),
            voice_actors: Vec::new(),
            cover_url: String::new(),
            description: String::new(),
            site_name: host_label,
            tags: Vec::new(),
            tracks: vec![AsmrTrackPreview {
                id: "trk-1".to_string(),
                title: fname,
                folder: String::new(),
                kind: "audio".to_string(),
                stream_url: final_url_str.clone(),
                download_url: final_url_str,
                total_bytes: None,
                duration_sec: None,
                mime: mime.to_string(),
            }],
            error: String::new(),
        });
    }

    let html = String::from_utf8_lossy(&bytes);
    let (title, author, cover_url, description, site_name) =
        extract_html_preview_metadata(&html, &final_parsed);
    let mut tracks = extract_audio_tracks_from_html(&html, &final_parsed);

    // If webpage mentions an RJ code (e.g. DLsite) and found no direct tracks, try enriching tracks from Kikoeru mirrors
    let mut rj_code = rj_opt.as_ref().map(|x| x.0.clone()).unwrap_or_default();
    let mut circle = author;
    let mut voice_actors = Vec::new();
    let mut tags = Vec::new();
    let mut resolved_title = title;
    let mut resolved_cover = cover_url;

    if tracks.is_empty() {
        if let Some((found_rj, found_api_id)) = rj_opt.or_else(|| extract_rj_info(&html)) {
            if rj_code.is_empty() {
                rj_code = found_rj.clone();
            }
            if let Some(kikoeru) =
                try_fetch_kikoeru_work(&found_rj, &found_api_id, None, &tmp_dir, base_dir.as_deref())
            {
                if resolved_title.is_empty() {
                    resolved_title = kikoeru.title;
                }
                if circle.is_empty() {
                    circle = kikoeru.circle;
                }
                if resolved_cover.is_empty() {
                    resolved_cover = kikoeru.cover_url;
                }
                voice_actors = kikoeru.voice_actors;
                tags = kikoeru.tags;
                tracks = kikoeru.tracks;
            }
        }
    }

    Ok(AsmrPreviewResult {
        ok: true,
        url: final_url_str,
        rj_code,
        title: resolved_title,
        circle,
        voice_actors,
        cover_url: resolved_cover,
        description,
        site_name,
        tags,
        tracks,
        error: String::new(),
    })
}

fn percent_encode_uri_component(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() * 2);
    for &b in raw.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn strip_html_tags_to_text(raw: &str) -> String {
    let mut plain = String::with_capacity(raw.len());
    let mut in_tag = false;
    for ch in raw.chars() {
        if ch == '<' {
            in_tag = true;
            plain.push(' ');
        } else if ch == '>' {
            in_tag = false;
        } else if !in_tag {
            plain.push(ch);
        }
    }
    decode_html_entities_simple(&plain)
}

fn map_kikoeru_work_summary_rust(
    raw_work: &serde_json::Value,
    api_base: &str,
    web_origin: &str,
    site_name: &str,
) -> Option<AsmrSiteWorkPreview> {
    let title = raw_work
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if title.is_empty() {
        return None;
    }

    let raw_id = if let Some(s) = raw_work.get("id").and_then(|v| v.as_str()) {
        s.trim().to_string()
    } else if let Some(n) = raw_work.get("id").and_then(|v| v.as_u64()) {
        n.to_string()
    } else {
        String::new()
    };

    let source_id = raw_work
        .get("source_id")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let rj_code = if !source_id.is_empty() {
        source_id
    } else if !raw_id.is_empty() {
        format!("RJ{raw_id}")
    } else {
        String::new()
    };
    let work_seg = if !rj_code.is_empty() {
        rj_code.clone()
    } else {
        raw_id.clone()
    };
    if work_seg.is_empty() {
        return None;
    }

    let circle = raw_work
        .get("circle")
        .and_then(|c| c.get("name"))
        .and_then(|v| v.as_str())
        .or_else(|| raw_work.get("name").and_then(|v| v.as_str()))
        .unwrap_or("")
        .trim()
        .to_string();

    let mut voice_actors = Vec::new();
    if let Some(vas) = raw_work.get("vas").and_then(|v| v.as_array()) {
        for va in vas {
            if let Some(name) = va.get("name").and_then(|v| v.as_str()) {
                let t = name.trim();
                if !t.is_empty() && !voice_actors.iter().any(|x| x == t) {
                    voice_actors.push(t.to_string());
                }
            }
        }
    }

    let mut tags = Vec::new();
    if let Some(tag_arr) = raw_work.get("tags").and_then(|v| v.as_array()) {
        for tg in tag_arr {
            if let Some(name) = tg
                .get("i18n")
                .and_then(|i| i.get("zh-cn"))
                .and_then(|z| z.get("name"))
                .and_then(|v| v.as_str())
                .or_else(|| tg.get("name").and_then(|v| v.as_str()))
            {
                let t = name.trim();
                if !t.is_empty() && !tags.iter().any(|x| x == t) {
                    tags.push(t.to_string());
                }
            }
        }
    }

    let raw_cover = raw_work
        .get("mainCoverUrl")
        .or_else(|| raw_work.get("samCoverUrl"))
        .or_else(|| raw_work.get("thumbnailCoverUrl"))
        .or_else(|| raw_work.get("coverUrl"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let cover_url = if !raw_cover.is_empty() {
        resolve_api_media_url(raw_cover, api_base)
    } else if !raw_id.is_empty() {
        format!("{}/api/cover/{}.jpg?type=main", api_base.trim_end_matches('/'), raw_id)
    } else {
        String::new()
    };

    let description = raw_work
        .get("intro")
        .or_else(|| raw_work.get("description"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    Some(AsmrSiteWorkPreview {
        id: work_seg.clone(),
        url: format!("{}/work/{}", web_origin.trim_end_matches('/'), percent_encode_uri_component(&work_seg)),
        rj_code: if rj_code.is_empty() { None } else { Some(rj_code) },
        title,
        circle: if circle.is_empty() { None } else { Some(circle) },
        voice_actors,
        cover_url,
        description,
        site_name: Some(site_name.to_string()),
        tags,
        duration_sec: raw_work.get("duration").and_then(|v| v.as_f64()),
        has_subtitle: raw_work.get("has_subtitle").and_then(|v| v.as_bool()),
        rating: raw_work.get("rate_average_2dec").and_then(|v| v.as_f64()),
        dl_count: raw_work.get("dl_count").and_then(|v| v.as_u64()),
    })
}

fn try_browse_kikoeru_api_rust(
    api_bases: &[String],
    web_origin: &str,
    site_name: &str,
    page: u32,
    keyword: &str,
    order: &str,
    sort: &str,
    subtitle_only: bool,
    tmp_dir: &Path,
    base_dir: Option<&Path>,
) -> Option<AsmrSiteBrowseResult> {
    let safe_order = match order {
        "release" | "create_date" | "dl_count" | "rate_average_2dec" | "review_count" | "nsfw" => order,
        _ => "release",
    };
    let safe_sort = if sort == "asc" { "asc" } else { "desc" };
    let safe_page = page.clamp(1, 500);
    let sub_flag = if subtitle_only { "1" } else { "0" };
    let kw = keyword.trim();
    let ref_origin = format!("{}/", web_origin.trim_end_matches('/'));

    for api_base in api_bases {
        let clean_base = api_base.trim_end_matches('/');
        let endpoint = if kw.is_empty() {
            format!("{clean_base}/api/works?order={safe_order}&sort={safe_sort}&page={safe_page}&subtitle={sub_flag}")
        } else {
            format!(
                "{clean_base}/api/search/{}?order={safe_order}&sort={safe_sort}&page={safe_page}&subtitle={sub_flag}",
                percent_encode_uri_component(kw)
            )
        };

        let Ok((code, _ct, _final_u, bytes)) = curl_fetch_raw(
            &endpoint,
            Some(&ref_origin),
            "application/json",
            "6291456",
            "20",
            tmp_dir,
            base_dir,
            "asmr_site_browse",
        ) else {
            continue;
        };
        if code >= 400 || bytes.is_empty() {
            continue;
        }
        let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
            continue;
        };
        let Some(arr) = parsed.get("works").and_then(|v| v.as_array()) else {
            continue;
        };

        let mut works = Vec::new();
        for item in arr {
            if let Some(mapped) = map_kikoeru_work_summary_rust(item, clean_base, web_origin, site_name) {
                works.push(mapped);
            }
        }

        let pag = parsed.get("pagination");
        let total_count = pag.and_then(|p| p.get("totalCount")).and_then(|v| v.as_u64());
        let page_size = pag
            .and_then(|p| p.get("pageSize"))
            .and_then(|v| v.as_u64())
            .filter(|&n| n > 0)
            .unwrap_or(20);
        let total_pages = total_count.map(|tc| ((tc + page_size - 1) / page_size).max(1) as u32);
        let has_next_page = total_pages
            .map(|tp| safe_page < tp)
            .unwrap_or_else(|| (works.len() as u64) >= page_size);

        let current_url = if kw.is_empty() {
            format!("{}/works?page={safe_page}", web_origin.trim_end_matches('/'))
        } else {
            format!(
                "{}/works?keyword={}&page={safe_page}",
                web_origin.trim_end_matches('/'),
                percent_encode_uri_component(kw)
            )
        };

        return Some(AsmrSiteBrowseResult {
            ok: true,
            site_url: web_origin.to_string(),
            current_url,
            site_name: site_name.to_string(),
            engine: "kikoeru".to_string(),
            supports_search: true,
            page: safe_page,
            total_pages,
            total_count,
            has_next_page,
            next_page_url: None,
            prev_page_url: None,
            works,
            nav_links: Vec::new(),
            error: String::new(),
        });
    }
    None
}

fn is_skippable_site_href_rust(href: &str, page_url_str: &str) -> bool {
    if href.is_empty() || href.eq_ignore_ascii_case(page_url_str) {
        return true;
    }
    let lower = href.to_ascii_lowercase();
    let path_only = lower.split('?').next().unwrap_or(&lower);
    for ext in [
        ".css", ".js", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".ico", ".woff", ".woff2",
        ".ttf", ".eot",
    ] {
        if path_only.ends_with(ext) {
            return true;
        }
    }
    for kw in [
        "/login", "/register", "/signup", "/signin", "/logout", "/account", "/cart", "/checkout",
        "/privacy", "/terms", "/about", "/contact", "/rss", "/feed",
    ] {
        if lower.contains(kw) {
            return true;
        }
    }
    false
}

fn is_audio_file_href_rust(href: &str) -> bool {
    let lower = href.to_ascii_lowercase();
    let path_only = lower.split('?').next().unwrap_or(&lower);
    matches!(
        path_only.rsplit('.').next().unwrap_or(""),
        "mp3" | "flac" | "wav" | "m4a" | "opus" | "ogg" | "aac"
    )
}

fn pick_img_from_html_block(block: &str, page_url: &tauri::Url) -> String {
    let lower = block.to_ascii_lowercase();
    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<img") {
        let start = pos + rel;
        let after_kw = start + 4;
        if after_kw < lower.len()
            && (lower.as_bytes()[after_kw].is_ascii_whitespace()
                || lower.as_bytes()[after_kw] == b'>')
        {
            if let Some(end_rel) = lower[start..].find('>') {
                let tag = &block[start..=start + end_rel];
                let attrs = parse_tag_attrs_simple(tag);
                let raw_src = attrs
                    .get("data-src")
                    .or_else(|| attrs.get("data-original"))
                    .or_else(|| attrs.get("data-lazy-src"))
                    .or_else(|| attrs.get("data-cover"))
                    .or_else(|| attrs.get("src"))
                    .map(String::as_str)
                    .unwrap_or("");
                if let Some(resolved) = resolve_candidate_url_with_base(raw_src, page_url) {
                    let sig = format!(
                        "{} {} {}",
                        resolved,
                        attrs.get("class").map(String::as_str).unwrap_or(""),
                        attrs.get("alt").map(String::as_str).unwrap_or("")
                    )
                    .to_ascii_lowercase();
                    let skip = [
                        "avatar", "logo", "icon", "favicon", "spinner", "loading", "placeholder",
                        "1x1", "pixel", "emoji", "badge", ".svg",
                    ]
                    .iter()
                    .any(|kw| sig.contains(kw));
                    if !skip {
                        return resolved;
                    }
                }
                pos = start + end_rel + 1;
                continue;
            }
        }
        pos = after_kw;
    }
    String::new()
}

fn push_html_site_work_block(
    works: &mut Vec<AsmrSiteWorkPreview>,
    seen_urls: &mut std::collections::HashSet<String>,
    seen_rj: &mut std::collections::HashSet<String>,
    block: &str,
    page_url: &tauri::Url,
    page_url_str: &str,
    site_name: &str,
) {
    if works.len() >= 60 {
        return;
    }
    let lower = block.to_ascii_lowercase();
    let mut best_href = String::new();
    let mut best_title_attr = String::new();
    let mut best_inner = String::new();

    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<a") {
        let start = pos + rel;
        let after_kw = start + 2;
        if after_kw < lower.len()
            && (lower.as_bytes()[after_kw].is_ascii_whitespace()
                || lower.as_bytes()[after_kw] == b'>')
        {
            if let Some(gt_rel) = lower[start..].find('>') {
                let tag_end = start + gt_rel;
                let open_tag = &block[start..=tag_end];
                let close_rel = lower[tag_end + 1..].find("</a>");
                let inner = if let Some(cr) = close_rel {
                    &block[tag_end + 1..tag_end + 1 + cr]
                } else {
                    ""
                };
                let attrs = parse_tag_attrs_simple(open_tag);
                if let Some(resolved) = attrs
                    .get("href")
                    .and_then(|h| resolve_candidate_url_with_base(h, page_url))
                {
                    if !is_skippable_site_href_rust(&resolved, page_url_str) {
                        let inner_text = strip_html_tags_to_text(inner);
                        let has_rj = extract_rj_info(&resolved).is_some();
                        let has_img = inner.to_ascii_lowercase().contains("<img");
                        if best_href.is_empty() || has_rj || has_img || inner_text.chars().count() > 4 {
                            best_href = resolved;
                            best_title_attr = attrs.get("title").cloned().unwrap_or_default();
                            best_inner = inner.to_string();
                            if has_rj || has_img {
                                break;
                            }
                        }
                    }
                }
                pos = tag_end + 1;
                continue;
            }
        }
        pos = after_kw;
    }

    if best_href.is_empty() {
        return;
    }

    let rj_info = extract_rj_info(&best_href).or_else(|| extract_rj_info(block));
    let cover_url = pick_img_from_html_block(block, page_url);
    let is_audio = is_audio_file_href_rust(&best_href);
    if rj_info.is_none() && cover_url.is_empty() && !is_audio {
        return;
    }

    let mut title = String::new();
    for h_open in ["<h1", "<h2", "<h3", "<h4"] {
        if let Some(hs) = lower.find(h_open) {
            if let Some(gt) = lower[hs..].find('>') {
                let inner_start = hs + gt + 1;
                let h_close = format!("</{}", &h_open[1..]);
                if let Some(he) = lower[inner_start..].find(&h_close) {
                    let cand = strip_html_tags_to_text(&block[inner_start..inner_start + he]);
                    if cand.chars().count() >= 2 && cand.chars().count() <= 220 {
                        title = cand;
                        break;
                    }
                }
            }
        }
    }
    if title.is_empty() && best_title_attr.trim().chars().count() >= 2 {
        title = best_title_attr.trim().to_string();
    }
    if title.is_empty() {
        let inner_clean = strip_html_tags_to_text(&best_inner);
        if inner_clean.chars().count() >= 2 {
            title = inner_clean;
        }
    }
    if title.is_empty() {
        if let Some(img_start) = lower.find("<img") {
            if let Some(gt) = lower[img_start..].find('>') {
                let img_attrs = parse_tag_attrs_simple(&block[img_start..=img_start + gt]);
                let alt = img_attrs
                    .get("alt")
                    .or_else(|| img_attrs.get("title"))
                    .map(|s| s.trim())
                    .unwrap_or("");
                if alt.chars().count() >= 2 {
                    title = alt.to_string();
                }
            }
        }
    }

    if title.trim().chars().count() < 2 {
        return;
    }
    if seen_urls.contains(&best_href) {
        return;
    }
    if let Some((ref rj_upper, _)) = rj_info {
        if seen_rj.contains(rj_upper) {
            return;
        }
        seen_rj.insert(rj_upper.clone());
    }
    seen_urls.insert(best_href.clone());

    let trimmed_title: String = title.trim().chars().take(180).collect();
    let rj_opt = rj_info.map(|x| x.0);
    let id = rj_opt
        .clone()
        .unwrap_or_else(|| format!("web-{}", works.len() + 1));

    works.push(AsmrSiteWorkPreview {
        id,
        url: best_href,
        rj_code: rj_opt,
        title: trimmed_title,
        circle: None,
        voice_actors: Vec::new(),
        cover_url,
        description: None,
        site_name: Some(site_name.to_string()),
        tags: Vec::new(),
        duration_sec: None,
        has_subtitle: None,
        rating: None,
        dl_count: None,
    });
}

fn extract_tag_blocks_rust<'a>(
    html: &'a str,
    lower: &str,
    open_kw: &str,
    close_kw: &str,
    limit: usize,
) -> Vec<&'a str> {
    let mut blocks = Vec::new();
    let mut pos = 0;
    while pos < lower.len() && blocks.len() < limit {
        let Some(rel) = lower[pos..].find(open_kw) else {
            break;
        };
        let start = pos + rel;
        let after_kw = start + open_kw.len();
        if after_kw < lower.len()
            && (lower.as_bytes()[after_kw].is_ascii_whitespace()
                || lower.as_bytes()[after_kw] == b'>')
        {
            if let Some(close_rel) = lower[after_kw..].find(close_kw) {
                let end = after_kw + close_rel + close_kw.len();
                blocks.push(&html[start..end]);
                pos = end;
                continue;
            }
        }
        pos = after_kw;
    }
    blocks
}

fn extract_html_site_works_rust(
    html: &str,
    page_url: &tauri::Url,
    site_name: &str,
) -> (Vec<AsmrSiteWorkPreview>, Vec<AsmrSiteNavLink>, String, String) {
    let lower = html.to_ascii_lowercase();
    let page_url_str = page_url.as_str();
    let mut works = Vec::new();
    let mut seen_urls = std::collections::HashSet::new();
    let mut seen_rj = std::collections::HashSet::new();

    for blk in extract_tag_blocks_rust(html, &lower, "<article", "</article>", 160) {
        push_html_site_work_block(
            &mut works,
            &mut seen_urls,
            &mut seen_rj,
            blk,
            page_url,
            page_url_str,
            site_name,
        );
    }
    for blk in extract_tag_blocks_rust(html, &lower, "<li", "</li>", 200) {
        push_html_site_work_block(
            &mut works,
            &mut seen_urls,
            &mut seen_rj,
            blk,
            page_url,
            page_url_str,
            site_name,
        );
    }
    if works.len() < 3 {
        for blk in extract_tag_blocks_rust(html, &lower, "<a", "</a>", 360) {
            push_html_site_work_block(
                &mut works,
                &mut seen_urls,
                &mut seen_rj,
                blk,
                page_url,
                page_url_str,
                site_name,
            );
        }
    }

    let mut next_page_url = String::new();
    let mut prev_page_url = String::new();
    let mut nav_links = Vec::new();
    let mut seen_nav = std::collections::HashSet::new();
    let page_host = page_url.host_str().unwrap_or("");

    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<a") {
        let start = pos + rel;
        let after_kw = start + 2;
        if after_kw < lower.len()
            && (lower.as_bytes()[after_kw].is_ascii_whitespace()
                || lower.as_bytes()[after_kw] == b'>')
        {
            if let Some(gt_rel) = lower[start..].find('>') {
                let tag_end = start + gt_rel;
                let open_tag = &html[start..=tag_end];
                let close_rel = lower[tag_end + 1..].find("</a>");
                let inner = if let Some(cr) = close_rel {
                    &html[tag_end + 1..tag_end + 1 + cr]
                } else {
                    ""
                };
                let attrs = parse_tag_attrs_simple(open_tag);
                if let Some(resolved) = attrs
                    .get("href")
                    .and_then(|h| resolve_candidate_url_with_base(h, page_url))
                {
                    if !is_skippable_site_href_rust(&resolved, page_url_str) {
                        let text = strip_html_tags_to_text(inner);
                        let rel_attr = attrs.get("rel").map(|s| s.to_ascii_lowercase()).unwrap_or_default();
                        let text_l = text.to_ascii_lowercase();
                        if next_page_url.is_empty()
                            && (rel_attr == "next"
                                || matches!(text.as_str(), "下一页" | "下一頁" | "›" | "»" | ">")
                                || text_l == "next")
                        {
                            next_page_url = resolved;
                        } else if prev_page_url.is_empty()
                            && (rel_attr == "prev"
                                || matches!(text.as_str(), "上一页" | "上一頁" | "‹" | "«" | "<")
                                || text_l == "prev"
                                || text_l == "previous")
                        {
                            prev_page_url = resolved;
                        } else if nav_links.len() < 16
                            && !seen_urls.contains(&resolved)
                            && !seen_nav.contains(&resolved)
                            && (2..=22).contains(&text.chars().count())
                        {
                            if let Ok(u) = resolved.parse::<tauri::Url>() {
                                if u.host_str() == Some(page_host) && u.path() != "/" {
                                    seen_nav.insert(resolved.clone());
                                    nav_links.push(AsmrSiteNavLink {
                                        label: text,
                                        url: resolved,
                                    });
                                }
                            }
                        }
                    }
                }
                pos = tag_end + 1;
                continue;
            }
        }
        pos = after_kw;
    }

    (works, nav_links, next_page_url, prev_page_url)
}

#[tauri::command]
async fn cmd_browse_asmr_site(
    app: tauri::AppHandle,
    url: String,
    page: Option<u32>,
    keyword: Option<String>,
    order: Option<String>,
    sort: Option<String>,
    subtitle_only: Option<bool>,
) -> Result<AsmrSiteBrowseResult, String> {
    let raw_input = url.trim();
    if raw_input.is_empty() {
        return Err("请输入要浏览的 ASMR 网站地址".to_string());
    }
    let page_num = page.unwrap_or(1).clamp(1, 500);
    let kw = keyword.unwrap_or_default().trim().to_string();
    let ord = order.unwrap_or_else(|| "release".to_string());
    let srt = sort.unwrap_or_else(|| "desc".to_string());
    let sub_only = subtitle_only.unwrap_or(false);

    let normalized = if raw_input.to_ascii_lowercase().starts_with("http://")
        || raw_input.to_ascii_lowercase().starts_with("https://")
    {
        raw_input.to_string()
    } else {
        format!("https://{raw_input}")
    };
    let parsed_target: tauri::Url = normalized
        .parse()
        .map_err(|_| "网址格式不正确".to_string())?;
    let host_raw = parsed_target.host_str().unwrap_or("").to_string();
    let host_clean = host_raw.trim_start_matches("www.").to_ascii_lowercase();
    let site_origin = format!(
        "{}://{}{}",
        parsed_target.scheme(),
        host_raw,
        parsed_target
            .port()
            .map(|p| format!(":{p}"))
            .unwrap_or_default()
    );
    let default_site_name = if host_clean.is_empty() {
        host_raw.clone()
    } else {
        host_clean.clone()
    };

    let base_dir = resolve_storage_dir(&app).ok();
    let tmp_dir = base_dir.clone().unwrap_or_else(std::env::temp_dir);
    let _ = fs::create_dir_all(&tmp_dir);

    let is_known_kikoeru = host_clean == "asmr.one"
        || host_clean == "asmr-100.com"
        || host_clean == "asmr-200.com"
        || host_clean == "asmr-300.com"
        || host_clean.starts_with("api.asmr");

    if is_known_kikoeru {
        if let Some((rj_upper, api_id)) = extract_rj_info(parsed_target.path()) {
            if let Some(single) =
                try_fetch_kikoeru_work(&rj_upper, &api_id, Some(&host_raw), &tmp_dir, base_dir.as_deref())
            {
                return Ok(AsmrSiteBrowseResult {
                    ok: true,
                    site_url: site_origin,
                    current_url: single.url.clone(),
                    site_name: single.site_name.clone(),
                    engine: "kikoeru".to_string(),
                    supports_search: true,
                    page: 1,
                    total_pages: Some(1),
                    total_count: Some(1),
                    has_next_page: false,
                    next_page_url: None,
                    prev_page_url: None,
                    works: vec![AsmrSiteWorkPreview {
                        id: if single.rj_code.is_empty() {
                            rj_upper
                        } else {
                            single.rj_code.clone()
                        },
                        url: single.url,
                        rj_code: if single.rj_code.is_empty() {
                            None
                        } else {
                            Some(single.rj_code)
                        },
                        title: single.title,
                        circle: if single.circle.is_empty() {
                            None
                        } else {
                            Some(single.circle)
                        },
                        voice_actors: single.voice_actors,
                        cover_url: single.cover_url,
                        description: if single.description.is_empty() {
                            None
                        } else {
                            Some(single.description)
                        },
                        site_name: Some(single.site_name),
                        tags: single.tags,
                        duration_sec: None,
                        has_subtitle: None,
                        rating: None,
                        dl_count: None,
                    }],
                    nav_links: Vec::new(),
                    error: String::new(),
                });
            }
        }

        let mut bases = Vec::new();
        if host_clean.starts_with("api.") {
            bases.push(format!("https://{host_clean}"));
        } else {
            bases.push(format!("https://api.{host_clean}"));
        }
        for cand in [
            "https://api.asmr-200.com",
            "https://api.asmr.one",
            "https://api.asmr-100.com",
            "https://api.asmr-300.com",
        ] {
            if !bases.iter().any(|b| b == cand) {
                bases.push(cand.to_string());
            }
        }
        let web_origin = if let Some(rest) = host_clean.strip_prefix("api.") {
            format!("https://{rest}")
        } else {
            site_origin.clone()
        };

        if let Some(res) = try_browse_kikoeru_api_rust(
            &bases,
            &web_origin,
            "ASMR.one",
            page_num,
            &kw,
            &ord,
            &srt,
            sub_only,
            &tmp_dir,
            base_dir.as_deref(),
        ) {
            return Ok(res);
        }
    }

    let is_dlsite = host_clean == "dlsite.com" || host_clean.ends_with(".dlsite.com");
    let fetch_url = if is_dlsite && !kw.is_empty() {
        format!(
            "https://www.dlsite.com/maniax/fsr/=/keyword/{}/work_type_category/audio/page/{page_num}",
            percent_encode_uri_component(&kw)
        )
    } else {
        parsed_target.to_string()
    };

    let (http_code, content_type, final_url_str, bytes) = curl_fetch_raw(
        &fetch_url,
        None,
        "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
        "4194304",
        "20",
        &tmp_dir,
        base_dir.as_deref(),
        "asmr_site_html",
    )?;

    if http_code >= 400 {
        return Ok(AsmrSiteBrowseResult {
            ok: false,
            site_url: site_origin,
            current_url: final_url_str,
            site_name: default_site_name,
            engine: "html".to_string(),
            supports_search: is_dlsite,
            page: page_num,
            total_pages: None,
            total_count: None,
            has_next_page: false,
            next_page_url: None,
            prev_page_url: None,
            works: Vec::new(),
            nav_links: Vec::new(),
            error: format!("目标站点返回状态码 {http_code}，可能存在访问限制或需检查代理"),
        });
    }

    let text_body = String::from_utf8_lossy(&bytes);
    if content_type.contains("application/json") || text_body.trim_start().starts_with('{') {
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&text_body) {
            if let Some(arr) = parsed.get("works").and_then(|v| v.as_array()) {
                let mut works = Vec::new();
                for item in arr {
                    if let Some(mapped) =
                        map_kikoeru_work_summary_rust(item, &site_origin, &site_origin, &default_site_name)
                    {
                        works.push(mapped);
                    }
                }
                let has_next = works.len() >= 20;
                return Ok(AsmrSiteBrowseResult {
                    ok: true,
                    site_url: site_origin,
                    current_url: final_url_str,
                    site_name: default_site_name,
                    engine: "kikoeru".to_string(),
                    supports_search: true,
                    page: page_num,
                    total_pages: None,
                    total_count: None,
                    has_next_page: has_next,
                    next_page_url: None,
                    prev_page_url: None,
                    works,
                    nav_links: Vec::new(),
                    error: String::new(),
                });
            }
        }
    }

    let body_lower = text_body.to_ascii_lowercase();
    if body_lower.contains("kikoeru") || body_lower.contains("asmr.one") || body_lower.contains("q-app") {
        if let Some(res) = try_browse_kikoeru_api_rust(
            &[site_origin.clone()],
            &site_origin,
            &default_site_name,
            page_num,
            &kw,
            &ord,
            &srt,
            sub_only,
            &tmp_dir,
            base_dir.as_deref(),
        ) {
            return Ok(res);
        }
    }

    let final_parsed: tauri::Url = final_url_str.parse().unwrap_or(parsed_target);
    let (_t, _a, _c, _d, html_site_name) = extract_html_preview_metadata(&text_body, &final_parsed);
    let site_title = if html_site_name.is_empty() {
        default_site_name
    } else {
        html_site_name
    };
    let (mut works, nav_links, next_page_url, prev_page_url) =
        extract_html_site_works_rust(&text_body, &final_parsed, &site_title);

    if !is_dlsite && !kw.is_empty() {
        let kw_lower = kw.to_ascii_lowercase();
        works.retain(|w| {
            w.title.to_ascii_lowercase().contains(&kw_lower)
                || w.rj_code
                    .as_deref()
                    .unwrap_or("")
                    .to_ascii_lowercase()
                    .contains(&kw_lower)
                || w.circle
                    .as_deref()
                    .unwrap_or("")
                    .to_ascii_lowercase()
                    .contains(&kw_lower)
        });
    }

    Ok(AsmrSiteBrowseResult {
        ok: true,
        site_url: site_origin,
        current_url: final_url_str,
        site_name: site_title,
        engine: "html".to_string(),
        supports_search: is_dlsite,
        page: page_num,
        total_pages: None,
        total_count: None,
        has_next_page: !next_page_url.is_empty(),
        next_page_url: if next_page_url.is_empty() {
            None
        } else {
            Some(next_page_url)
        },
        prev_page_url: if prev_page_url.is_empty() {
            None
        } else {
            Some(prev_page_url)
        },
        works,
        nav_links,
        error: String::new(),
    })
}

fn parse_kikoeru_facet_array_rust(
    bytes: &[u8],
    limit: usize,
    is_tag: bool,
) -> Vec<AsmrFacetOption> {
    let Ok(serde_json::Value::Array(arr)) = serde_json::from_slice::<serde_json::Value>(bytes) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in arr {
        let raw_name = item
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if raw_name.is_empty() {
            continue;
        }
        let zh_name = if is_tag {
            item.get("i18n")
                .and_then(|i| i.get("zh-cn"))
                .and_then(|z| z.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string()
        } else {
            String::new()
        };
        let label = if zh_name.is_empty() {
            raw_name.clone()
        } else {
            zh_name
        };
        let count = item.get("count").and_then(|v| v.as_u64()).unwrap_or(0);
        out.push(AsmrFacetOption {
            label,
            query: raw_name,
            count,
        });
    }
    out.sort_by(|a, b| b.count.cmp(&a.count));
    out.truncate(limit);
    out
}

#[tauri::command]
async fn cmd_fetch_asmr_site_facets(
    app: tauri::AppHandle,
    url: String,
) -> Result<AsmrSiteFacetsResult, String> {
    let raw_input = url.trim();
    if raw_input.is_empty() {
        return Ok(AsmrSiteFacetsResult {
            ok: false,
            tags: Vec::new(),
            circles: Vec::new(),
            vas: Vec::new(),
        });
    }
    let normalized = if raw_input.to_ascii_lowercase().starts_with("http://")
        || raw_input.to_ascii_lowercase().starts_with("https://")
    {
        raw_input.to_string()
    } else {
        format!("https://{raw_input}")
    };
    let Ok(parsed) = normalized.parse::<tauri::Url>() else {
        return Ok(AsmrSiteFacetsResult {
            ok: false,
            tags: Vec::new(),
            circles: Vec::new(),
            vas: Vec::new(),
        });
    };
    let host_raw = parsed.host_str().unwrap_or("");
    let host_clean = host_raw.trim_start_matches("www.").to_ascii_lowercase();
    let site_origin = format!(
        "{}://{}{}",
        parsed.scheme(),
        host_raw,
        parsed.port().map(|p| format!(":{p}")).unwrap_or_default()
    );
    let ref_origin = format!("{}/", site_origin.trim_end_matches('/'));

    let mut bases = Vec::new();
    if host_clean.starts_with("api.") {
        bases.push(format!("https://{host_clean}"));
    } else if host_clean == "asmr.one" || host_clean.starts_with("asmr-") {
        bases.push(format!("https://api.{host_clean}"));
    } else {
        bases.push(site_origin);
    }
    for cand in [
        "https://api.asmr-200.com",
        "https://api.asmr.one",
        "https://api.asmr-100.com",
    ] {
        if !bases.iter().any(|b| b == cand) {
            bases.push(cand.to_string());
        }
    }

    let base_dir = resolve_storage_dir(&app).ok();
    let tmp_dir = base_dir.clone().unwrap_or_else(std::env::temp_dir);
    let _ = fs::create_dir_all(&tmp_dir);

    for api_base in bases {
        let clean = api_base.trim_end_matches('/');
        let tags_bytes = curl_fetch_raw(
            &format!("{clean}/api/tags/"),
            Some(&ref_origin),
            "application/json",
            "4194304",
            "15",
            &tmp_dir,
            base_dir.as_deref(),
            "asmr_facets_tags",
        )
        .ok()
        .and_then(|(code, _, _, b)| if code < 400 { Some(b) } else { None });

        let circles_bytes = curl_fetch_raw(
            &format!("{clean}/api/circles/"),
            Some(&ref_origin),
            "application/json",
            "4194304",
            "15",
            &tmp_dir,
            base_dir.as_deref(),
            "asmr_facets_circles",
        )
        .ok()
        .and_then(|(code, _, _, b)| if code < 400 { Some(b) } else { None });

        let vas_bytes = curl_fetch_raw(
            &format!("{clean}/api/vas/"),
            Some(&ref_origin),
            "application/json",
            "4194304",
            "15",
            &tmp_dir,
            base_dir.as_deref(),
            "asmr_facets_vas",
        )
        .ok()
        .and_then(|(code, _, _, b)| if code < 400 { Some(b) } else { None });

        if tags_bytes.is_none() && circles_bytes.is_none() && vas_bytes.is_none() {
            continue;
        }

        let tags = tags_bytes
            .as_deref()
            .map(|b| parse_kikoeru_facet_array_rust(b, 260, true))
            .unwrap_or_default();
        let circles = circles_bytes
            .as_deref()
            .map(|b| parse_kikoeru_facet_array_rust(b, 220, false))
            .unwrap_or_default();
        let vas = vas_bytes
            .as_deref()
            .map(|b| parse_kikoeru_facet_array_rust(b, 220, false))
            .unwrap_or_default();

        if !tags.is_empty() || !circles.is_empty() || !vas.is_empty() {
            return Ok(AsmrSiteFacetsResult {
                ok: true,
                tags,
                circles,
                vas,
            });
        }
    }

    Ok(AsmrSiteFacetsResult {
        ok: false,
        tags: Vec::new(),
        circles: Vec::new(),
        vas: Vec::new(),
    })
}

fn pick_mangadex_lang_text(val: Option<&serde_json::Value>) -> String {
    let Some(obj) = val.and_then(|v| v.as_object()) else {
        return String::new();
    };
    for key in ["zh", "zh-hk", "zh-cn", "ja-ro", "en", "ja"] {
        if let Some(s) = obj.get(key).and_then(|v| v.as_str()) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    for v in obj.values() {
        if let Some(s) = v.as_str() {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    String::new()
}

fn map_mangadex_item_rust(item: &serde_json::Value) -> Option<MangaSiteWorkPreview> {
    let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("").trim();
    if id.is_empty() {
        return None;
    }
    let attrs = item.get("attributes")?;
    let mut cover_file = String::new();
    let mut authors: Vec<String> = Vec::new();
    if let Some(rels) = item.get("relationships").and_then(|v| v.as_array()) {
        for rel in rels {
            let rtype = rel.get("type").and_then(|v| v.as_str()).unwrap_or("");
            let r_attrs = rel.get("attributes");
            if rtype == "cover_art" {
                if let Some(fn_str) = r_attrs.and_then(|a| a.get("fileName")).and_then(|v| v.as_str()) {
                    cover_file = fn_str.trim().to_string();
                }
            } else if rtype == "author" || rtype == "artist" {
                if let Some(nm) = r_attrs.and_then(|a| a.get("name")).and_then(|v| v.as_str()) {
                    let t = nm.trim();
                    if !t.is_empty() && !authors.iter().any(|x| x == t) {
                        authors.push(t.to_string());
                    }
                }
            }
        }
    }

    let mut zh_alt = String::new();
    if let Some(alts) = attrs.get("altTitles").and_then(|v| v.as_array()) {
        for alt in alts {
            let cand = pick_mangadex_lang_text(Some(alt));
            if cand.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c)) {
                zh_alt = cand;
                break;
            }
        }
    }
    let main_title = pick_mangadex_lang_text(attrs.get("title"));
    let title = if !zh_alt.is_empty() {
        zh_alt
    } else if !main_title.is_empty() {
        main_title
    } else {
        id.to_string()
    };

    let desc = pick_mangadex_lang_text(attrs.get("description"));
    let mut tags = Vec::new();
    if let Some(tag_arr) = attrs.get("tags").and_then(|v| v.as_array()) {
        for tg in tag_arr {
            let nm = pick_mangadex_lang_text(tg.get("attributes").and_then(|a| a.get("name")));
            if !nm.is_empty() && !tags.iter().any(|x| x == &nm) {
                tags.push(nm);
                if tags.len() >= 6 {
                    break;
                }
            }
        }
    }

    let st_raw = attrs
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let status_label = match st_raw.as_str() {
        "completed" => Some("已完结".to_string()),
        "ongoing" => Some("连载中".to_string()),
        _ => None,
    };
    let last_ch = attrs
        .get("lastChapter")
        .and_then(|v| v.as_str())
        .and_then(|s| s.trim().parse::<f64>().ok())
        .filter(|&n| n > 0.0)
        .map(|n| n.round() as u32);
    let cover_url = if cover_file.is_empty() {
        String::new()
    } else {
        format!(
            "https://uploads.mangadex.org/covers/{}/{}.512.jpg",
            percent_encode_uri_component(id),
            percent_encode_uri_component(&cover_file)
        )
    };
    let author_str = if authors.is_empty() {
        None
    } else {
        Some(authors.into_iter().take(2).collect::<Vec<_>>().join(", "))
    };

    Some(MangaSiteWorkPreview {
        id: id.to_string(),
        url: format!("https://mangadex.org/title/{}", percent_encode_uri_component(id)),
        title,
        author: author_str,
        cover_url,
        description: if desc.is_empty() { None } else { Some(desc) },
        site_name: Some("MangaDex".to_string()),
        tags,
        status_label,
        total_count: last_ch,
        unit: Some("话".to_string()),
    })
}

fn try_browse_mangadex_rust(
    page: u32,
    keyword: &str,
    order: &str,
    single_id: Option<&str>,
    tmp_dir: &Path,
    base_dir: Option<&Path>,
) -> Option<MangaSiteBrowseResult> {
    if let Some(sid) = single_id {
        let single_url = format!(
            "https://api.mangadex.org/manga/{}?includes[]=cover_art&includes[]=author&includes[]=artist",
            percent_encode_uri_component(sid)
        );
        if let Ok((code, _ct, _fu, bytes)) = curl_fetch_raw_with_ua(
            &single_url,
            None,
            "application/json",
            "4194304",
            "20",
            tmp_dir,
            base_dir,
            "manga_site_browse",
            Some("AnimeBoard/1.0"),
        ) {
            if code < 400 {
                if let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                    if let Some(mapped) = parsed.get("data").and_then(map_mangadex_item_rust) {
                        return Some(MangaSiteBrowseResult {
                            ok: true,
                            site_url: "https://mangadex.org".to_string(),
                            current_url: mapped.url.clone(),
                            site_name: "MangaDex".to_string(),
                            engine: "mangadex".to_string(),
                            supports_search: true,
                            page: 1,
                            total_pages: Some(1),
                            total_count: Some(1),
                            has_next_page: false,
                            next_page_url: None,
                            prev_page_url: None,
                            works: vec![mapped],
                            nav_links: Vec::new(),
                            error: String::new(),
                        });
                    }
                }
            }
        }
    }

    let safe_page = page.clamp(1, 400);
    let limit = 24u32;
    let offset = (safe_page - 1) * limit;
    let kw = keyword.trim();
    let safe_order = match order {
        "latestUploadedChapter" | "followedCount" | "rating" | "createdAt" | "relevance" => order,
        _ => "latestUploadedChapter",
    };
    let order_param = if !kw.is_empty() && safe_order == "latestUploadedChapter" {
        "order[relevance]=desc".to_string()
    } else {
        format!("order[{safe_order}]=desc")
    };

    let mut endpoint = format!(
        "https://api.mangadex.org/manga?limit={limit}&offset={offset}&includes[]=cover_art&includes[]=author&includes[]=artist&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica&{order_param}"
    );
    if !kw.is_empty() {
        endpoint.push_str("&title=");
        endpoint.push_str(&percent_encode_uri_component(kw));
    }

    let Ok((code, _ct, _fu, bytes)) = curl_fetch_raw_with_ua(
        &endpoint,
        None,
        "application/json",
        "6291456",
        "20",
        tmp_dir,
        base_dir,
        "manga_site_browse",
        Some("AnimeBoard/1.0"),
    ) else {
        return None;
    };
    if code >= 400 || bytes.is_empty() {
        return None;
    }
    let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
        return None;
    };
    let arr = parsed.get("data").and_then(|v| v.as_array())?;
    let mut works = Vec::new();
    for item in arr {
        if let Some(mapped) = map_mangadex_item_rust(item) {
            works.push(mapped);
        }
    }

    let total_count = parsed.get("total").and_then(|v| v.as_u64());
    let total_pages = total_count.map(|tc| ((tc + 23) / 24).clamp(1, 400) as u32);
    let has_next = total_pages
        .map(|tp| safe_page < tp)
        .unwrap_or_else(|| works.len() >= 24);
    let current_url = if kw.is_empty() {
        format!("https://mangadex.org/titles?page={safe_page}")
    } else {
        format!(
            "https://mangadex.org/titles?q={}&page={safe_page}",
            percent_encode_uri_component(kw)
        )
    };

    Some(MangaSiteBrowseResult {
        ok: true,
        site_url: "https://mangadex.org".to_string(),
        current_url,
        site_name: "MangaDex".to_string(),
        engine: "mangadex".to_string(),
        supports_search: true,
        page: safe_page,
        total_pages,
        total_count,
        has_next_page: has_next,
        next_page_url: None,
        prev_page_url: None,
        works,
        nav_links: Vec::new(),
        error: String::new(),
    })
}

fn push_html_manga_work_block(
    works: &mut Vec<MangaSiteWorkPreview>,
    seen_urls: &mut std::collections::HashSet<String>,
    block: &str,
    page_url: &tauri::Url,
    page_url_str: &str,
    site_name: &str,
) {
    if works.len() >= 60 {
        return;
    }
    let lower = block.to_ascii_lowercase();
    let mut best_href = String::new();
    let mut best_title_attr = String::new();
    let mut best_inner = String::new();

    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<a") {
        let start = pos + rel;
        let after_kw = start + 2;
        if after_kw < lower.len()
            && (lower.as_bytes()[after_kw].is_ascii_whitespace()
                || lower.as_bytes()[after_kw] == b'>')
        {
            if let Some(gt_rel) = lower[start..].find('>') {
                let tag_end = start + gt_rel;
                let open_tag = &block[start..=tag_end];
                let close_rel = lower[tag_end + 1..].find("</a>");
                let inner = if let Some(cr) = close_rel {
                    &block[tag_end + 1..tag_end + 1 + cr]
                } else {
                    ""
                };
                let attrs = parse_tag_attrs_simple(open_tag);
                if let Some(resolved) = attrs
                    .get("href")
                    .and_then(|h| resolve_candidate_url_with_base(h, page_url))
                {
                    if !is_skippable_site_href_rust(&resolved, page_url_str) {
                        let resolved_l = resolved.to_ascii_lowercase();
                        let has_img = inner.to_ascii_lowercase().contains("<img");
                        let looks_work = [
                            "/g/", "/manga/", "/comic/", "/book/", "/title/", "/series/",
                            "/album/", "/photos", "/gallery/", "/work/", "/detail/", "/read/",
                        ]
                        .iter()
                        .any(|p| resolved_l.contains(p));
                        let inner_text = strip_html_tags_to_text(inner);
                        if best_href.is_empty()
                            || looks_work
                            || has_img
                            || inner_text.chars().count() > 4
                        {
                            best_href = resolved;
                            best_title_attr = attrs.get("title").cloned().unwrap_or_default();
                            best_inner = inner.to_string();
                            if looks_work && has_img {
                                break;
                            }
                        }
                    }
                }
                pos = tag_end + 1;
                continue;
            }
        }
        pos = after_kw;
    }

    if best_href.is_empty() || seen_urls.contains(&best_href) {
        return;
    }
    let cover_url = pick_img_from_html_block(block, page_url);
    if cover_url.is_empty() {
        return;
    }

    let mut title = String::new();
    for h_open in ["<h1", "<h2", "<h3", "<h4", "<h5"] {
        if let Some(hs) = lower.find(h_open) {
            if let Some(gt) = lower[hs..].find('>') {
                let inner_start = hs + gt + 1;
                let h_close = format!("</{}", &h_open[1..]);
                if let Some(he) = lower[inner_start..].find(&h_close) {
                    let cand = strip_html_tags_to_text(&block[inner_start..inner_start + he]);
                    if cand.chars().count() >= 2 && cand.chars().count() <= 220 {
                        title = cand;
                        break;
                    }
                }
            }
        }
    }
    if title.is_empty() && best_title_attr.trim().chars().count() >= 2 {
        title = best_title_attr.trim().to_string();
    }
    if title.is_empty() {
        let inner_clean = strip_html_tags_to_text(&best_inner);
        if inner_clean.chars().count() >= 2 {
            title = inner_clean;
        }
    }
    if title.is_empty() {
        if let Some(img_start) = lower.find("<img") {
            if let Some(gt) = lower[img_start..].find('>') {
                let img_attrs = parse_tag_attrs_simple(&block[img_start..=img_start + gt]);
                let alt = img_attrs
                    .get("alt")
                    .or_else(|| img_attrs.get("title"))
                    .map(|s| s.trim())
                    .unwrap_or("");
                if alt.chars().count() >= 2 {
                    title = alt.to_string();
                }
            }
        }
    }
    if title.trim().chars().count() < 2 {
        return;
    }

    seen_urls.insert(best_href.clone());
    let trimmed_title: String = title.trim().chars().take(180).collect();

    works.push(MangaSiteWorkPreview {
        id: format!("mweb-{}", works.len() + 1),
        url: best_href,
        title: trimmed_title,
        author: None,
        cover_url,
        description: None,
        site_name: Some(site_name.to_string()),
        tags: Vec::new(),
        status_label: None,
        total_count: None,
        unit: None,
    });
}

fn detect_html_get_search_form_rust(html: &str, page_url: &tauri::Url) -> Option<(String, String)> {
    let lower = html.to_ascii_lowercase();
    for form_blk in extract_tag_blocks_rust(html, &lower, "<form", "</form>", 16) {
        let f_lower = form_blk.to_ascii_lowercase();
        let Some(gt_rel) = f_lower.find('>') else {
            continue;
        };
        let f_attrs = parse_tag_attrs_simple(&form_blk[..=gt_rel]);
        let method = f_attrs
            .get("method")
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_else(|| "get".to_string());
        if method != "get" {
            continue;
        }
        let mut pos = 0;
        while let Some(rel) = f_lower[pos..].find("<input") {
            let s = pos + rel;
            let Some(end_rel) = f_lower[s..].find('>') else {
                break;
            };
            let i_attrs = parse_tag_attrs_simple(&form_blk[s..=s + end_rel]);
            let i_name = i_attrs.get("name").map(|v| v.trim()).unwrap_or("");
            let i_type = i_attrs
                .get("type")
                .map(|v| v.to_ascii_lowercase())
                .unwrap_or_else(|| "text".to_string());
            if !i_name.is_empty()
                && (i_type == "search" || i_type == "text")
                && matches!(
                    i_name.to_ascii_lowercase().as_str(),
                    "q" | "s" | "k" | "kw" | "wd" | "key" | "keyword" | "search" | "query" | "title" | "name" | "f_search"
                )
            {
                let action_raw = f_attrs.get("action").map(String::as_str).unwrap_or("");
                let action_url = if action_raw.trim().is_empty() {
                    page_url.to_string()
                } else {
                    resolve_candidate_url_with_base(action_raw, page_url)
                        .unwrap_or_else(|| page_url.to_string())
                };
                return Some((action_url, i_name.to_string()));
            }
            pos = s + end_rel + 1;
        }
    }
    None
}

fn extract_html_manga_works_rust(
    html: &str,
    page_url: &tauri::Url,
    site_name: &str,
) -> (Vec<MangaSiteWorkPreview>, Vec<MangaSiteNavLink>, String, String, Option<(String, String)>) {
    let lower = html.to_ascii_lowercase();
    let page_url_str = page_url.as_str();
    let mut works = Vec::new();
    let mut seen_urls = std::collections::HashSet::new();

    for blk in extract_tag_blocks_rust(html, &lower, "<article", "</article>", 160) {
        push_html_manga_work_block(&mut works, &mut seen_urls, blk, page_url, page_url_str, site_name);
    }
    for blk in extract_tag_blocks_rust(html, &lower, "<li", "</li>", 200) {
        push_html_manga_work_block(&mut works, &mut seen_urls, blk, page_url, page_url_str, site_name);
    }
    for blk in extract_tag_blocks_rust(html, &lower, "<tr", "</tr>", 160) {
        push_html_manga_work_block(&mut works, &mut seen_urls, blk, page_url, page_url_str, site_name);
    }
    if works.len() < 3 {
        for blk in extract_tag_blocks_rust(html, &lower, "<a", "</a>", 360) {
            push_html_manga_work_block(&mut works, &mut seen_urls, blk, page_url, page_url_str, site_name);
        }
    }

    let mut next_page_url = String::new();
    let mut prev_page_url = String::new();
    let mut nav_links = Vec::new();
    let mut seen_nav = std::collections::HashSet::new();
    let page_host = page_url.host_str().unwrap_or("");

    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<a") {
        let start = pos + rel;
        let after_kw = start + 2;
        if after_kw < lower.len()
            && (lower.as_bytes()[after_kw].is_ascii_whitespace()
                || lower.as_bytes()[after_kw] == b'>')
        {
            if let Some(gt_rel) = lower[start..].find('>') {
                let tag_end = start + gt_rel;
                let open_tag = &html[start..=tag_end];
                let close_rel = lower[tag_end + 1..].find("</a>");
                let inner = if let Some(cr) = close_rel {
                    &html[tag_end + 1..tag_end + 1 + cr]
                } else {
                    ""
                };
                let attrs = parse_tag_attrs_simple(open_tag);
                if let Some(resolved) = attrs
                    .get("href")
                    .and_then(|h| resolve_candidate_url_with_base(h, page_url))
                {
                    if !is_skippable_site_href_rust(&resolved, page_url_str) {
                        let text = strip_html_tags_to_text(inner);
                        let rel_attr = attrs.get("rel").map(|s| s.to_ascii_lowercase()).unwrap_or_default();
                        let text_l = text.to_ascii_lowercase();
                        if next_page_url.is_empty()
                            && (rel_attr == "next"
                                || matches!(text.as_str(), "下一页" | "下一頁" | "›" | "»" | ">")
                                || text_l == "next")
                        {
                            next_page_url = resolved;
                        } else if prev_page_url.is_empty()
                            && (rel_attr == "prev"
                                || matches!(text.as_str(), "上一页" | "上一頁" | "‹" | "«" | "<")
                                || text_l == "prev"
                                || text_l == "previous")
                        {
                            prev_page_url = resolved;
                        } else if nav_links.len() < 16
                            && !seen_urls.contains(&resolved)
                            && !seen_nav.contains(&resolved)
                            && (2..=22).contains(&text.chars().count())
                        {
                            if let Ok(u) = resolved.parse::<tauri::Url>() {
                                if u.host_str() == Some(page_host) && u.path() != "/" {
                                    seen_nav.insert(resolved.clone());
                                    nav_links.push(MangaSiteNavLink {
                                        label: text,
                                        url: resolved,
                                    });
                                }
                            }
                        }
                    }
                }
                pos = tag_end + 1;
                continue;
            }
        }
        pos = after_kw;
    }

    let search_form = detect_html_get_search_form_rust(html, page_url);
    (works, nav_links, next_page_url, prev_page_url, search_form)
}

#[tauri::command]
async fn cmd_browse_manga_site(
    app: tauri::AppHandle,
    url: String,
    page: Option<u32>,
    keyword: Option<String>,
    order: Option<String>,
) -> Result<MangaSiteBrowseResult, String> {
    let raw_input = url.trim();
    if raw_input.is_empty() {
        return Err("请输入要浏览的漫画网站地址".to_string());
    }
    let page_num = page.unwrap_or(1).clamp(1, 500);
    let kw = keyword.unwrap_or_default().trim().to_string();
    let ord = order.unwrap_or_else(|| "latestUploadedChapter".to_string());

    let normalized = if raw_input.to_ascii_lowercase().starts_with("http://")
        || raw_input.to_ascii_lowercase().starts_with("https://")
    {
        raw_input.to_string()
    } else {
        format!("https://{raw_input}")
    };
    let parsed_target: tauri::Url = normalized
        .parse()
        .map_err(|_| "网址格式不正确".to_string())?;
    let host_raw = parsed_target.host_str().unwrap_or("").to_string();
    let host_clean = host_raw.trim_start_matches("www.").to_ascii_lowercase();
    let site_origin = format!(
        "{}://{}{}",
        parsed_target.scheme(),
        host_raw,
        parsed_target
            .port()
            .map(|p| format!(":{p}"))
            .unwrap_or_default()
    );
    let default_site_name = if host_clean.is_empty() {
        host_raw.clone()
    } else {
        host_clean.clone()
    };

    let base_dir = resolve_storage_dir(&app).ok();
    let tmp_dir = base_dir.clone().unwrap_or_else(std::env::temp_dir);
    let _ = fs::create_dir_all(&tmp_dir);

    if host_clean == "mangadex.org" || host_clean == "api.mangadex.org" {
        let path_str = parsed_target.path();
        let single_id = path_str
            .strip_prefix("/title/")
            .and_then(|rest| rest.split('/').next())
            .filter(|seg| seg.len() >= 20);
        if let Some(res) =
            try_browse_mangadex_rust(page_num, &kw, &ord, single_id, &tmp_dir, base_dir.as_deref())
        {
            return Ok(res);
        }
    }

    let is_ehentai = host_clean == "e-hentai.org" || host_clean.ends_with(".e-hentai.org");
    let is_nhentai = host_clean == "nhentai.net"
        || host_clean == "nhentai.to"
        || host_clean == "nhentai.xxx";
    let is_wnacg = host_clean.starts_with("wnacg.");

    let mut used_remote_search = false;
    let fetch_url = if !kw.is_empty() && is_ehentai {
        used_remote_search = true;
        format!(
            "https://e-hentai.org/?f_search={}&page={}",
            percent_encode_uri_component(&kw),
            page_num.saturating_sub(1)
        )
    } else if !kw.is_empty() && is_nhentai {
        used_remote_search = true;
        format!(
            "{site_origin}/search/?q={}&page={page_num}",
            percent_encode_uri_component(&kw)
        )
    } else if !kw.is_empty() && is_wnacg {
        used_remote_search = true;
        format!(
            "{site_origin}/search/?q={}&p={page_num}",
            percent_encode_uri_component(&kw)
        )
    } else {
        parsed_target.to_string()
    };

    let (mut http_code, _ct, mut final_url_str, mut bytes) = curl_fetch_raw(
        &fetch_url,
        None,
        "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "4194304",
        "20",
        &tmp_dir,
        base_dir.as_deref(),
        "manga_site_html",
    )?;

    if http_code >= 400 {
        return Ok(MangaSiteBrowseResult {
            ok: false,
            site_url: site_origin,
            current_url: final_url_str,
            site_name: default_site_name,
            engine: "html".to_string(),
            supports_search: is_ehentai || is_nhentai || is_wnacg,
            page: page_num,
            total_pages: None,
            total_count: None,
            has_next_page: false,
            next_page_url: None,
            prev_page_url: None,
            works: Vec::new(),
            nav_links: Vec::new(),
            error: format!("目标漫画站返回状态码 {http_code}，可能存在访问限制或需配置代理"),
        });
    }

    let mut text_body = String::from_utf8_lossy(&bytes).to_string();
    let mut final_parsed: tauri::Url = final_url_str.parse().unwrap_or_else(|_| parsed_target.clone());
    let (_t, _a, _c, _d, mut html_site_name) = extract_html_preview_metadata(&text_body, &final_parsed);
    let mut site_title = if html_site_name.is_empty() {
        default_site_name.clone()
    } else {
        html_site_name
    };
    let (mut works, mut nav_links, mut next_page_url, mut prev_page_url, search_form) =
        extract_html_manga_works_rust(&text_body, &final_parsed, &site_title);

    if !kw.is_empty() && !used_remote_search {
        if let Some((action_url, param_name)) = search_form.clone() {
            if let Ok(mut search_u) = action_url.parse::<tauri::Url>() {
                search_u.query_pairs_mut().append_pair(&param_name, &kw);
                if let Ok((s_code, _sct, s_final, s_bytes)) = curl_fetch_raw(
                    search_u.as_str(),
                    Some(&final_url_str),
                    "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "4194304",
                    "20",
                    &tmp_dir,
                    base_dir.as_deref(),
                    "manga_site_search",
                ) {
                    if s_code < 400 && !s_bytes.is_empty() {
                        used_remote_search = true;
                        http_code = s_code;
                        final_url_str = s_final;
                        bytes = s_bytes;
                        text_body = String::from_utf8_lossy(&bytes).to_string();
                        final_parsed = final_url_str.parse().unwrap_or(parsed_target);
                        let (_t2, _a2, _c2, _d2, hsn2) =
                            extract_html_preview_metadata(&text_body, &final_parsed);
                        html_site_name = hsn2;
                        site_title = if html_site_name.is_empty() {
                            default_site_name
                        } else {
                            html_site_name
                        };
                        let res_tuple = extract_html_manga_works_rust(&text_body, &final_parsed, &site_title);
                        works = res_tuple.0;
                        nav_links = res_tuple.1;
                        next_page_url = res_tuple.2;
                        prev_page_url = res_tuple.3;
                    }
                }
            }
        }
    }
    let _ = http_code;

    if !kw.is_empty() && !used_remote_search {
        let kw_lower = kw.to_ascii_lowercase();
        works.retain(|w| {
            w.title.to_ascii_lowercase().contains(&kw_lower)
                || w.author
                    .as_deref()
                    .unwrap_or("")
                    .to_ascii_lowercase()
                    .contains(&kw_lower)
        });
    }

    Ok(MangaSiteBrowseResult {
        ok: true,
        site_url: site_origin,
        current_url: final_url_str,
        site_name: site_title,
        engine: "html".to_string(),
        supports_search: is_ehentai || is_nhentai || is_wnacg || search_form.is_some(),
        page: page_num,
        total_pages: None,
        total_count: None,
        has_next_page: !next_page_url.is_empty(),
        next_page_url: if next_page_url.is_empty() {
            None
        } else {
            Some(next_page_url)
        },
        prev_page_url: if prev_page_url.is_empty() {
            None
        } else {
            Some(prev_page_url)
        },
        works,
        nav_links,
        error: String::new(),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaDownloadChapterItem {
    pub id: String,
    pub title: String,
    pub label: String,
    pub url: String,
    pub lang: Option<String>,
    pub pages_count: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaDownloadInspectResult {
    pub ok: bool,
    pub url: String,
    pub title: String,
    pub engine: String,
    pub chapters: Vec<MangaDownloadChapterItem>,
    pub images: Vec<String>,
    pub next_page_url: Option<String>,
    pub error: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaDownloadSaveChapter {
    pub folder_name: String,
    pub urls: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MangaDownloadSaveResult {
    pub file_path: String,
    pub bytes: u64,
    pub saved_count: u32,
    pub failed_count: u32,
}

fn crc32_ieee_bytes(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xffff_ffff;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            crc = if (crc & 1) != 0 {
                (crc >> 1) ^ 0xedb8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

struct ZipStoreEntryMeta {
    name_bytes: Vec<u8>,
    crc: u32,
    size: u32,
    offset: u32,
}

struct ZipStoreWriter {
    buf: Vec<u8>,
    entries: Vec<ZipStoreEntryMeta>,
}

impl ZipStoreWriter {
    fn new() -> Self {
        Self {
            buf: Vec::with_capacity(256 * 1024),
            entries: Vec::new(),
        }
    }

    fn add_entry(&mut self, name: &str, data: &[u8]) {
        let name_bytes = name.as_bytes().to_vec();
        let size = data.len() as u32;
        let crc = crc32_ieee_bytes(data);
        let offset = self.buf.len() as u32;
        let name_len = name_bytes.len() as u16;

        // Local file header (30 bytes + name)
        self.buf.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        self.buf.extend_from_slice(&20u16.to_le_bytes()); // version needed
        self.buf.extend_from_slice(&0x0800u16.to_le_bytes()); // UTF-8 flag
        self.buf.extend_from_slice(&0u16.to_le_bytes()); // compression 0 = store
        self.buf.extend_from_slice(&0u16.to_le_bytes()); // mod time
        self.buf.extend_from_slice(&0u16.to_le_bytes()); // mod date
        self.buf.extend_from_slice(&crc.to_le_bytes());
        self.buf.extend_from_slice(&size.to_le_bytes());
        self.buf.extend_from_slice(&size.to_le_bytes());
        self.buf.extend_from_slice(&name_len.to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes()); // extra len
        self.buf.extend_from_slice(&name_bytes);
        self.buf.extend_from_slice(data);

        self.entries.push(ZipStoreEntryMeta {
            name_bytes,
            crc,
            size,
            offset,
        });
    }

    fn finish(mut self) -> Vec<u8> {
        let cd_start = self.buf.len() as u32;
        for entry in &self.entries {
            let name_len = entry.name_bytes.len() as u16;
            self.buf.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
            self.buf.extend_from_slice(&20u16.to_le_bytes());
            self.buf.extend_from_slice(&20u16.to_le_bytes());
            self.buf.extend_from_slice(&0x0800u16.to_le_bytes());
            self.buf.extend_from_slice(&0u16.to_le_bytes());
            self.buf.extend_from_slice(&0u16.to_le_bytes());
            self.buf.extend_from_slice(&0u16.to_le_bytes());
            self.buf.extend_from_slice(&entry.crc.to_le_bytes());
            self.buf.extend_from_slice(&entry.size.to_le_bytes());
            self.buf.extend_from_slice(&entry.size.to_le_bytes());
            self.buf.extend_from_slice(&name_len.to_le_bytes());
            self.buf.extend_from_slice(&0u16.to_le_bytes());
            self.buf.extend_from_slice(&0u16.to_le_bytes());
            self.buf.extend_from_slice(&0u16.to_le_bytes());
            self.buf.extend_from_slice(&0u16.to_le_bytes());
            self.buf.extend_from_slice(&0u32.to_le_bytes());
            self.buf.extend_from_slice(&entry.offset.to_le_bytes());
            self.buf.extend_from_slice(&entry.name_bytes);
        }
        let cd_size = (self.buf.len() as u32).saturating_sub(cd_start);
        let count = (self.entries.len().min(u16::MAX as usize)) as u16;

        // End of central directory (22 bytes)
        self.buf.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes());
        self.buf.extend_from_slice(&count.to_le_bytes());
        self.buf.extend_from_slice(&count.to_le_bytes());
        self.buf.extend_from_slice(&cd_size.to_le_bytes());
        self.buf.extend_from_slice(&cd_start.to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes());
        self.buf
    }
}

fn is_bad_manga_page_img(src: &str, sig_extra: &str) -> bool {
    let lower = format!("{src} {sig_extra}").to_ascii_lowercase();
    [
        "avatar",
        "logo",
        "icon",
        "favicon",
        "spinner",
        "loading",
        "placeholder",
        "1x1",
        "pixel",
        "emoji",
        "badge",
        "banner",
        "button",
        "thumb_small",
        ".svg",
        "/static/css",
        "advertisement",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
}

fn extract_html_manga_images_and_chapters_rust(
    html: &str,
    page_url: &tauri::Url,
) -> (Vec<String>, Vec<MangaDownloadChapterItem>, Option<String>) {
    let lower = html.to_ascii_lowercase();
    let page_url_str = page_url.as_str();
    let mut images = Vec::new();
    let mut seen_imgs = std::collections::HashSet::new();

    let push_img = |raw: &str,
                    extra: &str,
                    imgs: &mut Vec<String>,
                    seen: &mut std::collections::HashSet<String>| {
        if imgs.len() >= 250 {
            return;
        }
        let cleaned = raw.trim().trim_matches('"').trim_matches('\'').replace("\\/", "/");
        if cleaned.is_empty() || cleaned.to_ascii_lowercase().starts_with("data:") {
            return;
        }
        if let Some(resolved) = resolve_candidate_url_with_base(&cleaned, page_url) {
            if !is_bad_manga_page_img(&resolved, extra) && !seen.contains(&resolved) {
                seen.insert(resolved.clone());
                imgs.push(resolved);
            }
        }
    };

    // 1. Scan <img> elements
    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<img") {
        let start = pos + rel;
        let after = start + 4;
        if after < lower.len()
            && (lower.as_bytes()[after].is_ascii_whitespace() || lower.as_bytes()[after] == b'>')
        {
            if let Some(gt_rel) = lower[start..].find('>') {
                let tag = &html[start..=start + gt_rel];
                let attrs = parse_tag_attrs_simple(tag);
                let extra = format!(
                    "{} {}",
                    attrs.get("class").map(String::as_str).unwrap_or(""),
                    attrs.get("alt").map(String::as_str).unwrap_or("")
                );
                for attr_key in ["data-src", "data-original", "data-lazy-src", "data-url", "src"] {
                    if let Some(v) = attrs.get(attr_key) {
                        push_img(v, &extra, &mut images, &mut seen_imgs);
                    }
                }
                pos = start + gt_rel + 1;
                continue;
            }
        }
        pos = after;
    }

    // 2. Scan embedded JSON/JS image URLs (common in comic reader pages)
    let mut sp = 0;
    let bytes = html.as_bytes();
    while sp < bytes.len() && images.len() < 250 {
        let Some(rel) = html[sp..].find("http") else {
            break;
        };
        let s = sp + rel;
        let mut e = s + 4;
        while e < bytes.len() {
            let ch = bytes[e];
            if matches!(
                ch,
                b'"' | b'\'' | b'<' | b'>' | b' ' | b'\n' | b'\r' | b'\t' | b')' | b']' | b'}' | b','
            ) {
                break;
            }
            e += 1;
        }
        let cand = html[s..e].replace("\\/", "/");
        let cand_l = cand.to_ascii_lowercase();
        let path_part = cand_l.split('?').next().unwrap_or(&cand_l);
        if path_part.ends_with(".jpg")
            || path_part.ends_with(".jpeg")
            || path_part.ends_with(".png")
            || path_part.ends_with(".webp")
        {
            push_img(&cand, "", &mut images, &mut seen_imgs);
        }
        sp = e.max(s + 4);
    }

    // 3. Scan <a> for chapter links + direct image links + next page
    let mut chapters = Vec::new();
    let mut seen_chap = std::collections::HashSet::new();
    let mut next_page_url: Option<String> = None;

    let mut apos = 0;
    while let Some(rel) = lower[apos..].find("<a") {
        let start = apos + rel;
        let after = start + 2;
        if after < lower.len()
            && (lower.as_bytes()[after].is_ascii_whitespace() || lower.as_bytes()[after] == b'>')
        {
            if let Some(gt_rel) = lower[start..].find('>') {
                let tag_end = start + gt_rel;
                let open_tag = &html[start..=tag_end];
                let close_rel = lower[tag_end + 1..].find("</a>");
                let inner = close_rel
                    .map(|cr| &html[tag_end + 1..tag_end + 1 + cr])
                    .unwrap_or("");
                let attrs = parse_tag_attrs_simple(open_tag);
                if let Some(resolved) = attrs
                    .get("href")
                    .and_then(|h| resolve_candidate_url_with_base(h, page_url))
                {
                    if !is_skippable_site_href_rust(&resolved, page_url_str) {
                        let res_l = resolved.to_ascii_lowercase();
                        let path_part = res_l.split('?').next().unwrap_or(&res_l);
                        if path_part.ends_with(".jpg")
                            || path_part.ends_with(".jpeg")
                            || path_part.ends_with(".png")
                            || path_part.ends_with(".webp")
                        {
                            push_img(&resolved, "", &mut images, &mut seen_imgs);
                        } else {
                            let text = strip_html_tags_to_text(inner);
                            let rel_attr = attrs
                                .get("rel")
                                .map(|s| s.to_ascii_lowercase())
                                .unwrap_or_default();
                            if next_page_url.is_none()
                                && (rel_attr == "next"
                                    || matches!(
                                        text.as_str(),
                                        "下一页" | "下一頁" | "›" | "»"
                                    )
                                    || text.eq_ignore_ascii_case("next"))
                            {
                                next_page_url = Some(resolved);
                            } else if chapters.len() < 200 && !seen_chap.contains(&resolved) {
                                let text_l = text.to_ascii_lowercase();
                                let looks_chap_url = res_l.contains("/chapter")
                                    || res_l.contains("/ep")
                                    || res_l.contains("/read")
                                    || res_l.contains("/view")
                                    || res_l.contains("/comic-");
                                let looks_chap_txt = text.contains('话')
                                    || text.contains('話')
                                    || text.contains('章')
                                    || text.contains('卷')
                                    || text_l.contains("ch.")
                                    || text_l.contains("chapter")
                                    || text_l.contains("vol.")
                                    || text_l.contains("ep.");
                                if (looks_chap_url || looks_chap_txt)
                                    && (1..=100).contains(&text.chars().count())
                                {
                                    seen_chap.insert(resolved.clone());
                                    let idx = chapters.len() + 1;
                                    chapters.push(MangaDownloadChapterItem {
                                        id: format!("ch-{idx}"),
                                        title: text.clone(),
                                        label: text,
                                        url: resolved,
                                        lang: None,
                                        pages_count: None,
                                    });
                                }
                            }
                        }
                    }
                }
                apos = tag_end + 1;
                continue;
            }
        }
        apos = after;
    }

    (images, chapters, next_page_url)
}

#[tauri::command]
async fn cmd_inspect_manga_download(
    app: tauri::AppHandle,
    url: String,
) -> Result<MangaDownloadInspectResult, String> {
    let raw_input = url.trim();
    if raw_input.is_empty() {
        return Ok(MangaDownloadInspectResult {
            ok: false,
            url: String::new(),
            title: String::new(),
            engine: "html".to_string(),
            chapters: Vec::new(),
            images: Vec::new(),
            next_page_url: None,
            error: "请输入有效的漫画网页或章节地址".to_string(),
        });
    }
    let normalized = if raw_input.to_ascii_lowercase().starts_with("http://")
        || raw_input.to_ascii_lowercase().starts_with("https://")
    {
        raw_input.to_string()
    } else {
        format!("https://{raw_input}")
    };
    let parsed_target: tauri::Url = normalized.parse().map_err(|_| "网址格式无效".to_string())?;
    let host_clean = parsed_target
        .host_str()
        .unwrap_or("")
        .trim_start_matches("www.")
        .to_ascii_lowercase();

    let base_dir = resolve_storage_dir(&app).ok();
    let tmp_dir = base_dir.clone().unwrap_or_else(std::env::temp_dir);
    let _ = fs::create_dir_all(&tmp_dir);

    // MangaDex chapter -> fetch page images via at-home server
    if host_clean == "mangadex.org" {
        let segs: Vec<&str> = parsed_target.path().split('/').filter(|s| !s.is_empty()).collect();
        if segs.len() >= 2 && segs[0] == "chapter" {
            let ch_id = segs[1];
            let endpoint = format!("https://api.mangadex.org/at-home/server/{ch_id}");
            if let Ok((code, _, _, bytes)) = curl_fetch_raw_with_ua(
                &endpoint,
                None,
                "application/json",
                "4194304",
                "20",
                &tmp_dir,
                base_dir.as_deref(),
                "md_chapter_img",
                Some("AnimeBoard/1.0"),
            ) {
                if code < 400 {
                    if let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                        let base_url = parsed
                            .get("baseUrl")
                            .and_then(|v| v.as_str())
                            .unwrap_or("https://uploads.mangadex.org");
                        let hash = parsed
                            .get("chapter")
                            .and_then(|c| c.get("hash"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        let data_arr = parsed
                            .get("chapter")
                            .and_then(|c| c.get("data"))
                            .and_then(|v| v.as_array())
                            .cloned()
                            .unwrap_or_default();
                        if !hash.is_empty() && !data_arr.is_empty() {
                            let images: Vec<String> = data_arr
                                .iter()
                                .filter_map(|v| v.as_str())
                                .map(|fname| {
                                    format!(
                                        "{}/data/{}/{}",
                                        base_url.trim_end_matches('/'),
                                        hash,
                                        fname
                                    )
                                })
                                .collect();
                            return Ok(MangaDownloadInspectResult {
                                ok: true,
                                url: normalized,
                                title: format!("Chapter {ch_id}"),
                                engine: "mangadex".to_string(),
                                chapters: Vec::new(),
                                images,
                                next_page_url: None,
                                error: String::new(),
                            });
                        }
                    }
                }
            }
        }

        // MangaDex title -> list chapters
        if segs.len() >= 2 && segs[0] == "title" {
            let manga_id = segs[1];
            let feed_url = format!(
                "https://api.mangadex.org/manga/{manga_id}/feed?limit=120&order[volume]=asc&order[chapter]=asc&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica"
            );
            if let Ok((code, _, _, bytes)) = curl_fetch_raw_with_ua(
                &feed_url,
                None,
                "application/json",
                "6291456",
                "20",
                &tmp_dir,
                base_dir.as_deref(),
                "md_feed",
                Some("AnimeBoard/1.0"),
            ) {
                if code < 400 {
                    if let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                        let arr = parsed
                            .get("data")
                            .and_then(|v| v.as_array())
                            .cloned()
                            .unwrap_or_default();
                        let mut chapters = Vec::new();
                        for item in arr {
                            let Some(cid) = item.get("id").and_then(|v| v.as_str()) else {
                                continue;
                            };
                            let attr = &item["attributes"];
                            let ch_num = attr.get("chapter").and_then(|v| v.as_str()).unwrap_or("");
                            let vol_num = attr.get("volume").and_then(|v| v.as_str()).unwrap_or("");
                            let ch_title = attr.get("title").and_then(|v| v.as_str()).unwrap_or("");
                            let lang = attr
                                .get("translatedLanguage")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string());
                            let pages_count = attr
                                .get("pages")
                                .and_then(|v| v.as_u64())
                                .map(|n| n as u32);
                            let mut label_parts = Vec::new();
                            if !vol_num.is_empty() {
                                label_parts.push(format!("Vol.{vol_num}"));
                            }
                            if !ch_num.is_empty() {
                                label_parts.push(format!("Ch.{ch_num}"));
                            } else {
                                label_parts.push("单篇".to_string());
                            }
                            if !ch_title.trim().is_empty() {
                                label_parts.push(ch_title.trim().to_string());
                            }
                            let label = label_parts.join(" ");
                            chapters.push(MangaDownloadChapterItem {
                                id: cid.to_string(),
                                title: label.clone(),
                                label,
                                url: format!("https://mangadex.org/chapter/{cid}"),
                                lang,
                                pages_count,
                            });
                        }
                        return Ok(MangaDownloadInspectResult {
                            ok: true,
                            url: normalized,
                            title: format!("MangaDex #{manga_id}"),
                            engine: "mangadex".to_string(),
                            chapters,
                            images: Vec::new(),
                            next_page_url: None,
                            error: String::new(),
                        });
                    }
                }
            }
        }
    }

    let (code, _ct, final_url, bytes) = curl_fetch_raw(
        &normalized,
        None,
        "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "4194304",
        "20",
        &tmp_dir,
        base_dir.as_deref(),
        "manga_dl_html",
    )?;
    if code >= 400 {
        return Ok(MangaDownloadInspectResult {
            ok: false,
            url: final_url,
            title: String::new(),
            engine: "html".to_string(),
            chapters: Vec::new(),
            images: Vec::new(),
            next_page_url: None,
            error: format!("网页返回状态码 {code}（若需要登录或验证，请点“浏览器纯净窗打开”后使用浮窗「打包CBZ」）"),
        });
    }

    let html = String::from_utf8_lossy(&bytes).to_string();
    let final_parsed: tauri::Url = final_url.parse().unwrap_or(parsed_target);
    let (title, _, _, _, _) = extract_html_preview_metadata(&html, &final_parsed);
    let (images, chapters, next_page_url) =
        extract_html_manga_images_and_chapters_rust(&html, &final_parsed);

    Ok(MangaDownloadInspectResult {
        ok: true,
        url: final_url,
        title,
        engine: "html".to_string(),
        chapters,
        images,
        next_page_url,
        error: String::new(),
    })
}

fn escape_xml_text(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

#[tauri::command]
async fn cmd_pack_manga_download(
    app: tauri::AppHandle,
    title: String,
    format: String,
    referer: String,
    custom_dir: Option<String>,
    comic_meta_json: Option<String>,
    chapters: Vec<MangaDownloadSaveChapter>,
    direct_urls: Vec<String>,
) -> Result<MangaDownloadSaveResult, String> {
    let base_dir = resolve_storage_dir(&app)?;
    let out_dir = match custom_dir.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(custom) => PathBuf::from(custom),
        None => base_dir.join("MangaDownloads"),
    };
    fs::create_dir_all(&out_dir).map_err(|e| format!("创建漫画保存目录失败: {e}"))?;

    let ext_out = if format.trim().eq_ignore_ascii_case("zip") {
        "zip"
    } else {
        "cbz"
    };
    let safe_title = sanitize_asmr_segment(&title, "manga");
    let mut target_path = out_dir.join(format!("{safe_title}.{ext_out}"));
    if target_path.exists() {
        for idx in 2..=99 {
            let cand = out_dir.join(format!("{safe_title} ({idx}).{ext_out}"));
            if !cand.exists() {
                target_path = cand;
                break;
            }
        }
    }

    let tmp_dir = base_dir.clone();
    let mut tasks: Vec<(String, String)> = Vec::new();
    for ch in chapters {
        let folder = sanitize_asmr_segment(&ch.folder_name, "chapter");
        for (idx, u) in ch.urls.into_iter().enumerate() {
            let trimmed = u.trim().to_string();
            let low = trimmed.to_ascii_lowercase();
            if low.starts_with("http://") || low.starts_with("https://") {
                tasks.push((format!("{folder}/{:03}", idx + 1), trimmed));
            }
        }
    }
    for (idx, u) in direct_urls.into_iter().enumerate() {
        let trimmed = u.trim().to_string();
        let low = trimmed.to_ascii_lowercase();
        if low.starts_with("http://") || low.starts_with("https://") {
            tasks.push((format!("{:03}", idx + 1), trimmed));
        }
    }

    let total = tasks.len();
    let mut zip = ZipStoreWriter::new();
    let mut saved_count: u32 = 0;
    let mut failed_count: u32 = 0;

    if let Some(meta_raw) = comic_meta_json.as_deref().filter(|s| !s.trim().is_empty()) {
        if let Ok(meta) = serde_json::from_str::<serde_json::Value>(meta_raw) {
            let t = escape_xml_text(meta.get("title").and_then(|v| v.as_str()).unwrap_or(&title));
            let a = escape_xml_text(meta.get("author").and_then(|v| v.as_str()).unwrap_or(""));
            let s = escape_xml_text(meta.get("summary").and_then(|v| v.as_str()).unwrap_or(""));
            let g = escape_xml_text(meta.get("tags").and_then(|v| v.as_str()).unwrap_or(""));
            let w = escape_xml_text(meta.get("url").and_then(|v| v.as_str()).unwrap_or(&referer));
            let xml = format!(
                "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n\
                 <ComicInfo>\n  <Title>{t}</Title>\n  <Writer>{a}</Writer>\n  <Summary>{s}</Summary>\n  <Genre>{g}</Genre>\n  <Web>{w}</Web>\n</ComicInfo>\n"
            );
            zip.add_entry("ComicInfo.xml", xml.as_bytes());
        }
    }

    let ref_opt = if referer.trim().is_empty() {
        None
    } else {
        Some(referer.trim())
    };

    for (i, (stem, img_url)) in tasks.into_iter().enumerate() {
        let _ = app.emit_to(
            "main",
            "manga-download-progress",
            serde_json::json!({
                "current": i + 1,
                "total": total,
                "saved": saved_count,
                "failed": failed_count,
            }),
        );
        match curl_fetch_raw(
            &img_url,
            ref_opt,
            "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8",
            "20971520",
            "30",
            &tmp_dir,
            Some(base_dir.as_path()),
            "manga_pack_img",
        ) {
            Ok((code, ct, _, bytes)) if code < 400 && bytes.len() >= 256 => {
                let ext = detect_image_ext_from_bytes(&bytes).unwrap_or_else(|| {
                    let ctl = ct.to_ascii_lowercase();
                    if ctl.contains("png") {
                        "png"
                    } else if ctl.contains("webp") {
                        "webp"
                    } else if ctl.contains("gif") {
                        "gif"
                    } else {
                        "jpg"
                    }
                });
                zip.add_entry(&format!("{stem}.{ext}"), &bytes);
                saved_count += 1;
            }
            _ => {
                failed_count += 1;
            }
        }
    }

    if total > 0 && saved_count == 0 {
        return Err("未能成功下载任何漫画图片（目标站点可能需要登录或存在防盗链）".to_string());
    }

    let zip_bytes = zip.finish();
    let total_bytes = zip_bytes.len() as u64;
    fs::write(&target_path, &zip_bytes).map_err(|e| format!("写入本地压缩包失败: {e}"))?;

    Ok(MangaDownloadSaveResult {
        file_path: target_path.to_string_lossy().to_string(),
        bytes: total_bytes,
        saved_count,
        failed_count,
    })
}

#[tauri::command]
async fn cmd_download_asmr_track(
    app: tauri::AppHandle,
    item_folder: String,
    rel_folder: Option<String>,
    file_name: String,
    url: String,
    referer: Option<String>,
) -> Result<AsmrDownloadResult, String> {
    let trimmed_url = url.trim();
    let lower_url = trimmed_url.to_ascii_lowercase();
    if !lower_url.starts_with("http://") && !lower_url.starts_with("https://") {
        return Err("仅支持下载 http/https 资源链接".to_string());
    }

    let asmr_dir = resolve_asmr_dir(&app)?;
    let safe_item = sanitize_asmr_segment(&item_folder, "asmr_work");
    let mut dest_dir = asmr_dir.join(&safe_item);
    if let Some(rel) = rel_folder {
        for seg in rel.split(['/', '\\']) {
            let clean_seg = sanitize_asmr_segment(seg, "");
            if !clean_seg.is_empty() {
                dest_dir = dest_dir.join(clean_seg);
            }
        }
    }
    fs::create_dir_all(&dest_dir).map_err(|e| format!("创建下载文件夹失败: {e}"))?;

    let safe_file = sanitize_asmr_segment(&file_name, "track.mp3");
    let target_path = dest_dir.join(&safe_file);
    let part_path = dest_dir.join(format!("{safe_file}.part"));

    let storage_base = resolve_storage_dir(&app).ok();
    let (proxy, ignore_cert) = resolve_effective_network_for_curl(storage_base.as_deref());
    let mut cmd = build_curl_base_command(proxy.as_deref(), ignore_cert, "4294967296");
    cmd.args([
        "--max-time",
        "1800",
        "--connect-timeout",
        "20",
        "-fSL",
        "-C",
        "-",
        "-H",
        "Accept: */*",
    ]);
    if let Some(ref_u) = referer {
        if !ref_u.trim().is_empty() {
            cmd.args(["-e", ref_u.trim()]);
        }
    }
    cmd.arg("-o").arg(&part_path).arg(trimmed_url);

    let output = cmd.output().map_err(|e| format!("执行下载失败: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let hint = stderr.lines().last().unwrap_or("网络异常或目标地址拒绝访问");
        return Err(format!("下载失败: {hint}"));
    }

    if !part_path.exists() {
        return Err("下载未生成有效文件".to_string());
    }
    if target_path.exists() {
        let _ = fs::remove_file(&target_path);
    }
    fs::rename(&part_path, &target_path).map_err(|e| format!("保存下载文件失败: {e}"))?;

    let bytes = fs::metadata(&target_path).map(|m| m.len()).unwrap_or(0);
    let mime = asmr_server::mime_for_media_path(&target_path).to_string();
    Ok(AsmrDownloadResult {
        local_path: target_path.to_string_lossy().to_string(),
        bytes,
        mime,
    })
}

#[tauri::command]
async fn cmd_get_asmr_stream_url(local_path: String) -> Result<String, String> {
    let trimmed = local_path.trim();
    if trimmed.is_empty() {
        return Err("本地文件路径不能为空".to_string());
    }
    asmr_server::register_and_build_url(Path::new(trimmed))
}

#[tauri::command]
async fn cmd_read_asmr_text_asset(
    app: tauri::AppHandle,
    local_path: Option<String>,
    url: Option<String>,
    referer: Option<String>,
) -> Result<String, String> {
    if let Some(lp) = local_path {
        let trimmed = lp.trim();
        if !trimmed.is_empty() {
            let p = Path::new(trimmed);
            if p.is_file() && asmr_server::is_allowed_media_ext(p) {
                let bytes = fs::read(p).map_err(|e| format!("读取本地字幕失败: {e}"))?;
                let slice = if bytes.len() > 2 * 1024 * 1024 {
                    &bytes[..2 * 1024 * 1024]
                } else {
                    &bytes[..]
                };
                return Ok(String::from_utf8_lossy(slice).to_string());
            }
        }
    }

    if let Some(u) = url {
        let trimmed = u.trim();
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("http://") || lower.starts_with("https://") {
            let base_dir = resolve_storage_dir(&app).ok();
            let tmp_dir = base_dir.clone().unwrap_or_else(std::env::temp_dir);
            let _ = fs::create_dir_all(&tmp_dir);
            let (code, _ct, _f, bytes) = curl_fetch_raw(
                trimmed,
                referer.as_deref(),
                "text/plain,text/vtt,*/*;q=0.8",
                "2097152",
                "15",
                &tmp_dir,
                base_dir.as_deref(),
                "asmr_sub",
            )?;
            if code >= 400 {
                return Err(format!("读取字幕文件失败（状态码 {code}）"));
            }
            return Ok(String::from_utf8_lossy(&bytes).to_string());
        }
    }

    Err("缺少可用的字幕文件地址".to_string())
}

#[tauri::command]
async fn cmd_delete_asmr_files(
    app: tauri::AppHandle,
    item_folder: Option<String>,
    local_paths: Option<Vec<String>>,
) -> Result<(), String> {
    let asmr_root = resolve_asmr_dir(&app)?;
    let canon_root = fs::canonicalize(&asmr_root).unwrap_or(asmr_root);

    if let Some(paths) = local_paths {
        for raw in paths {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(canon) = fs::canonicalize(trimmed) {
                if canon.starts_with(&canon_root) && canon.is_file() {
                    let _ = fs::remove_file(&canon);
                }
            }
        }
    }

    if let Some(folder) = item_folder {
        let safe = sanitize_asmr_segment(&folder, "");
        if !safe.is_empty() {
            let folder_path = canon_root.join(&safe);
            if let Ok(canon_folder) = fs::canonicalize(&folder_path) {
                if canon_folder.starts_with(&canon_root) && canon_folder != canon_root && canon_folder.is_dir() {
                    let _ = fs::remove_dir_all(&canon_folder);
                }
            }
        }
    }
    Ok(())
}

fn collect_local_asmr_entries(
    root: &Path,
    cur: &Path,
    depth: usize,
    cover_path: &mut String,
    tracks: &mut Vec<AsmrTrackPreviewWithLocal>,
) {
    if depth > 4 || tracks.len() >= 300 {
        return;
    }
    let Ok(entries) = fs::read_dir(cur) else {
        return;
    };
    let mut items: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
    items.sort();

    for path in items {
        if path.is_dir() {
            collect_local_asmr_entries(root, &path, depth + 1, cover_path, tracks);
            continue;
        }
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp") {
            let fname_l = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if cover_path.is_empty()
                || fname_l.contains("cover")
                || fname_l.contains("front")
                || fname_l == "folder"
            {
                *cover_path = path.to_string_lossy().to_string();
            }
            continue;
        }
        let (kind, mime) = classify_asmr_ext(&ext);
        if kind != "audio" && kind != "subtitle" {
            continue;
        }
        let rel_folder = path
            .parent()
            .and_then(|p| p.strip_prefix(root).ok())
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        let title = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("未命名")
            .to_string();
        let bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        let idx = tracks.len() + 1;
        tracks.push(AsmrTrackPreviewWithLocal {
            id: format!("loc-{idx}"),
            title,
            folder: rel_folder,
            kind: kind.to_string(),
            local_path: path.to_string_lossy().to_string(),
            downloaded_bytes: bytes,
            mime: mime.to_string(),
        });
    }
}

#[tauri::command]
async fn cmd_scan_local_asmr_folder(dir_path: String) -> Result<AsmrLocalScanResult, String> {
    let trimmed = dir_path.trim();
    if trimmed.is_empty() {
        return Err("目录路径不能为空".to_string());
    }
    let root = PathBuf::from(trimmed);
    if !root.is_dir() {
        return Err("所选路径不是有效文件夹".to_string());
    }
    let title = root
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("本地 ASMR 作品")
        .to_string();
    let mut cover_path = String::new();
    let mut tracks = Vec::new();
    collect_local_asmr_entries(&root, &root, 0, &mut cover_path, &mut tracks);

    Ok(AsmrLocalScanResult {
        folder_path: root.to_string_lossy().to_string(),
        title,
        cover_path,
        tracks,
    })
}

#[tauri::command]
async fn cmd_read_local_image_bytes(image_path: String) -> Result<MangaCoverPayload, String> {
    let trimmed = image_path.trim();
    if trimmed.is_empty() {
        return Err("图片路径不能为空".to_string());
    }
    let p = Path::new(trimmed);
    if !p.is_file() {
        return Err("图片文件不存在".to_string());
    }
    let bytes = fs::read(p).map_err(|e| format!("读取本地图片失败: {e}"))?;
    if bytes.is_empty() || bytes.len() > 8 * 1024 * 1024 {
        return Err("本地图片体积超出限制".to_string());
    }
    let ext = detect_image_ext_from_bytes(&bytes)
        .ok_or_else(|| "不支持的本地图片格式".to_string())?;
    Ok(MangaCoverPayload {
        mime: mime_for_cover_ext(ext).to_string(),
        data: bytes,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if try_run_deferred_cache_clean_from_args() {
        return;
    }
    apply_startup_pending_webview_clean();
    apply_startup_network_args();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            manga_collect_bridge::ensure_started(app.handle().clone());
            if let Some(win_cfg) = app.config().app.windows.first() {
                let subframe_script = contained_fullscreen_script(true);
                let mut builder = tauri::WebviewWindowBuilder::from_config(app.handle(), win_cfg)?
                    .initialization_script(&subframe_script);
                if let Ok(webview_dir) = resolve_webview_data_dir(app.handle()) {
                    builder = builder.data_directory(webview_dir);
                }
                builder.build()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cmd_load_data,
            cmd_save_data,
            cmd_wipe_all_disk_data,
            cmd_save_manga_cover,
            cmd_load_manga_cover,
            cmd_delete_manga_cover,
            cmd_cache_remote_manga_cover,
            cmd_fetch_remote_image,
            cmd_fetch_manga_preview,
            cmd_browse_manga_site,
            cmd_inspect_manga_download,
            cmd_pack_manga_download,
            cmd_get_asmr_download_dir,
            cmd_change_asmr_download_dir,
            cmd_open_asmr_dir,
            cmd_fetch_asmr_preview,
            cmd_browse_asmr_site,
            cmd_fetch_asmr_site_facets,
            cmd_download_asmr_track,
            cmd_get_asmr_stream_url,
            cmd_read_asmr_text_asset,
            cmd_delete_asmr_files,
            cmd_scan_local_asmr_folder,
            cmd_read_local_image_bytes,
            cmd_get_storage_dir,
            cmd_open_storage_dir,
            cmd_change_storage_dir,
            cmd_get_cache_stats,
            cmd_save_cache_config,
            cmd_clear_webview_cache,
            cmd_get_network_config,
            cmd_save_network_config,
            cmd_detect_windows_proxy,
            cmd_detect_browsers,
            cmd_restart_app,
            cmd_is_fullscreen,
            cmd_toggle_fullscreen,
            cmd_open_player_window,
            cmd_open_manga_clean_window,
            cmd_take_pending_manga_clean_collects,
            cmd_get_manga_collect_bridge_port,
            cmd_list_manga_clean_extensions,
            cmd_save_manga_clean_extensions_cfg,
            cmd_open_manga_clean_extensions_dir,
            cmd_get_manga_synced_cookies_summary,
            cmd_import_manga_cookies,
            cmd_clear_manga_synced_cookies,
            cmd_prepare_manga_login_sync_extension,
            cmd_open_in_browser,
            cmd_prepare_clean_window_extension,
            cmd_open_local_target,
            cmd_open_external_url,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            maybe_spawn_exit_cache_clean(app_handle);
        }
    });
}
