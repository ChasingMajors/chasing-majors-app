/* ================================
   Print Run Vault — app.js
   - Homepage search handoff support
   - Uses Checklist Vault theme system
   - Bottom nav handled in HTML
   - Master logger support
   - Boot overlay integration
   - Normalized query matching for homepage/trending links
   - POP Insights support
   - Jump to POP button
   - Scroll to top button
================================ */

// ---------------- CONFIG ----------------
const EXEC_URL = "https://script.google.com/macros/s/AKfycbz2GrNPpgls5Q2cwt8IkTGrtbged7J4pxIvec5F0r1JoTo-9m2OMkYvDFFz_MM0LEjOHA/exec";
const LOG_EXEC_URL = "https://script.google.com/macros/s/AKfycbyuTmGksD9ZF89Ij0VmnUeJqP0OcFL5qCe-MUjN0JonJ8QTlfpMsf0XRKZzCwLdFdiF/exec";
const STATIC_DATA_BASE = "/data/v1";
const INDEX_KEY = "prv_index_v1";
const INDEX_VER_KEY = "prv_index_ver_v1";
const THEME_KEY = "cm_theme";
const HANDOFF_FLAG_KEY = "cm_handoff_active";
const OVERLAY_MIN_MS = 0;
const STATIC_FETCH_TIMEOUT_MS = 3500;

// ---------------- DOM ----------------
const elQ = document.getElementById("q");
const elDD = document.getElementById("dropdown");
const elResults = document.getElementById("results");
const elThemeBtn = document.getElementById("themeToggle");
const elBtnSearch = document.getElementById("btnSearch");
const elBtnClear = document.getElementById("btnClear");
const elBootOverlay = document.getElementById("cmBootOverlay");

// ---------------- URL PARAM ----------------
const URL_Q = new URLSearchParams(location.search).get("code") || new URLSearchParams(location.search).get("q") || "";
const URL_CODE = new URLSearchParams(location.search).get("code") || "";

// ---------------- STATE ----------------
let INDEX = [];
let selected = null;
let initDone = false;
let bootOverlayShownAt = window.__CM_SHOW_BOOT_OVERLAY__ ? Date.now() : 0;
let STATIC_MANIFEST = null;
const STATIC_CACHE = {};
let STRUCTURED_INDEX = null;
let searchGeneration = 0;
let activeProduct = null;
let visibleLimit = 60;

// ---------------- QUERY HELPERS ----------------
function cleanQuery(value) {
  return String(value || "")
    .replace(/\u2019/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------- APPLY QUERY TO INPUT ----------------
function applyIncomingQueryToInput() {
  const incoming = cleanQuery(URL_Q || "");
  if (!incoming || !elQ) return;
  elQ.value = incoming;
}

// ---------------- THEME ----------------
function setTheme(theme) {
  const t = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", t);
  localStorage.setItem(THEME_KEY, t);

  const icon = document.getElementById("themeIcon");
  if (!icon) return;

  if (t === "dark") {
    icon.innerHTML = `<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>`;
  } else {
    icon.innerHTML = `
      <circle cx="12" cy="12" r="4"></circle>
      <path d="M12 2v2"></path><path d="M12 20v2"></path>
      <path d="M4.93 4.93l1.41 1.41"></path><path d="M17.66 17.66l1.41 1.41"></path>
      <path d="M2 12h2"></path><path d="M20 12h2"></path>
      <path d="M4.93 19.07l1.41-1.41"></path><path d="M17.66 6.34l1.41-1.41"></path>
    `;
  }
}

function loadTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === "light" || saved === "dark") setTheme(saved);
  else setTheme("light");
}

if (elThemeBtn) {
  elThemeBtn.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") || "dark";
    setTheme(cur === "dark" ? "light" : "dark");


  });
}

// ---------------- HELPERS ----------------
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#39;"
  }[m]));
}

function fmtNum(x) {
  const n = Number(String(x ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n.toLocaleString() : esc(x);
}

function fmtPct(value) {
  const s = String(value ?? "").trim();
  if (!s) return "—";
  return esc(s);
}

function fmtDateShort(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return esc(value);

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

function clearHomepageHandoff() {
  try {
    sessionStorage.removeItem("cm_home_search");
    sessionStorage.removeItem("cm_home_target");
    sessionStorage.removeItem(HANDOFF_FLAG_KEY);
  } catch (e) {}
}

function hideBootOverlay(force) {
  if (!elBootOverlay) return;

  const elapsed = Date.now() - bootOverlayShownAt;
  const remaining = Math.max(0, OVERLAY_MIN_MS - elapsed);

  setTimeout(() => {
    elBootOverlay.classList.remove("show");
    document.body.classList.remove("cm-handoff-loading");

    setTimeout(() => {
      elBootOverlay.style.display = "none";
    }, 240);
  }, force ? 0 : remaining);
}

function getThemeVars() {
  return {
    softBg: "var(--bg2)",
    badgeBg: "var(--badgeBg)",
    badgeBorder: "var(--badgeBorder)",
    badgeText: "var(--badgeText)",
    subText: "var(--sub)",
    divider: "var(--line)"
  };
}

function safeJsonArray(value) {
  if (!value) return [];
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function calcMomentumLabel(currentVal, priorVal) {
  const current = Number(currentVal || 0);
  const prior = Number(priorVal || 0);

  if (!Number.isFinite(current) || !Number.isFinite(prior)) return "—";
  if (prior <= 0) return current > 0 ? "New" : "—";

  const pct = ((current / prior) - 1) * 100;
  const rounded = Math.round(pct);

  if (rounded > 0) return `+${rounded}%`;
  return `${rounded}%`;
}

// ---------------- LOGGER ----------------
function getSessionId_() {
  try {
    const key = "cm_session_id";
    let val = localStorage.getItem(key);
    if (!val) {
      val = "cm_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
      localStorage.setItem(key, val);
    }
    return val;
  } catch (e) {
    return "cm_" + Date.now();
  }
}

function normalizeQuery_(value) {
  return cleanQuery(value)
    .toLowerCase()
    .replace(/[^\w\s']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function logEventFireAndForget_(payload) {
  const body = JSON.stringify({
    action: "logEvent",
    payload: Object.assign({
      app: "prv",
      page: "vault",
      session_id: getSessionId_(),
      referrer: document.referrer || "",
      url: location.href,
      user_agent: navigator.userAgent || "",
      status: "ok"
    }, payload || {})
  });

  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
      navigator.sendBeacon(LOG_EXEC_URL, blob);
      return;
    }
  } catch (e) {}

  fetch(LOG_EXEC_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body,
    keepalive: true
  }).catch(() => {});
}

function logSelectionFireAndForget_(sel) {
  if (!sel) return;

  logEventFireAndForget_({
    event_type: "typeahead_select",
    query: sel.DisplayName || "",
    normalized_query: normalizeQuery_(sel.DisplayName || ""),
    search_kind: "product",
    selected_name: sel.DisplayName || "",
    selected_code: sel.Code || "",
    selected_type: "product",
    sport: sel.sport || "",
    year: sel.year || "",
    route_target: "vault",
    source: "dropdown"
  });
}

// ---------------- API ----------------
async function api(action, payload = {}) {
  const res = await fetch(EXEC_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, payload })
  });

  const data = await res.json();

  if (!data || data.ok === false) {
    throw new Error(data?.error || "Request failed");
  }

  return data;
}

// ---------------- STATIC DATA ----------------
// Static JSON is the fast path. The existing Apps Script calls remain as a
// fallback so the live app still works while data files are being deployed.
async function fetchJsonWithTimeout_(url, timeoutMs = STATIC_FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: "GET",
      cache: "no-cache",
      signal: controller.signal
    });

    if (!res.ok) throw new Error(`Static file unavailable: ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function loadStaticManifest_() {
  if (STATIC_MANIFEST) return STATIC_MANIFEST;

  try {
    STATIC_MANIFEST = await fetchJsonWithTimeout_(`${STATIC_DATA_BASE}/manifest.json?refresh=${Date.now()}`);
  } catch (e) {
    STATIC_MANIFEST = { ok: false };
  }

  return STATIC_MANIFEST;
}

function staticVersion_(key, fallback = "") {
  const manifest = STATIC_MANIFEST || {};
  return String(manifest[key] || manifest.version || fallback || "");
}

async function loadStaticJsonCached_(cacheKey, url) {
  if (!STATIC_CACHE[cacheKey]) {
    const revision = staticVersion_("vault_version");
    const requestUrl = revision ? `${url}${url.includes("?") ? "&" : "?"}v=${encodeURIComponent(revision)}` : url;
    STATIC_CACHE[cacheKey] = fetchJsonWithTimeout_(requestUrl).catch(error => {
      delete STATIC_CACHE[cacheKey];
      throw error;
    });
  }
  return STATIC_CACHE[cacheKey];
}
async function loadStructuredIndex_() {
  await loadStaticManifest_();
  const index = await loadStaticJsonCached_("structured_index", "/data/v2/vault/index.json");
  if (index.schema_version !== 2 || index.source_revision !== STATIC_MANIFEST.vault_version) return null;
  STRUCTURED_INDEX = index;
  return index;
}

function normalizeIndexRows_(rows) {
  return (Array.isArray(rows) ? rows : []).map(r => ({
    Code: r.Code || r.code || "",
    DisplayName: r.DisplayName || r.displayName || r.display_name || "",
    Keywords: r.Keywords || r.keywords || "",
    year: r.year || "",
    sport: r.sport || "",
    manufacturer: r.manufacturer || "",
    product: r.product || "",
    cmURL: r.cmURL || r.cm_url || "",
    row_count: r.row_count == null || r.row_count === '' ? null : Number(r.row_count),
    status: r.status || (r.row_count == null || r.row_count === '' ? 'unknown' : Number(r.row_count) ? 'ok' : 'empty')
  })).filter(r => r.Code && r.DisplayName);
}

function isEmptyProduct_(entry) {
  return !!entry && (entry.status === 'empty' || (entry.row_count != null && entry.row_count !== '' && Number(entry.row_count) === 0));
}

async function loadStaticVaultIndex_() {
  await loadStaticManifest_();
  try {
    const structured = await loadStructuredIndex_();
    if (structured) return normalizeIndexRows_(structured.index);
  } catch (e) { /* Legacy exports stay readable during refreshes. */ }
  const data = await loadStaticJsonCached_("vault_index", `${STATIC_DATA_BASE}/vault/index.json`);
  return normalizeIndexRows_(Array.isArray(data) ? data : (data.index || data.rows || []));
}

function normalizeVaultProduct_(data, code) {
  if (!data) return null;
  const rows = Array.isArray(data.rows) ? data.rows : [];
  const meta = data.meta || {};

  if (!rows.length && !meta.displayName && !meta.DisplayName) return null;

  return {
    ok: true,
    meta: {
      code: meta.code || code || "",
      displayName: meta.displayName || meta.DisplayName || "",
      year: meta.year || "",
      sport: meta.sport || "",
      manufacturer: meta.manufacturer || "",
      product: meta.product || "",
      cmURL: meta.cmURL || meta.cm_url || ""
    },
    rows
  };
}

async function getStaticVaultProduct_(code) {
  try {
    const index = STRUCTURED_INDEX || await loadStructuredIndex_();
    const entry = index?.index.find(p => p.Code === code);
    if (entry) {
      const data = await loadStaticJsonCached_(`v2_${code}`, `/data/v2/vault/products/${encodeURIComponent(entry.file)}`);
      if (data.schema_version === 2 && data.source_revision === index.source_revision) return data;
    }
  } catch (e) { /* A newer source export may arrive before the derived view. */ }
  const bundle = await loadStaticJsonCached_("vault_bundle", `${STATIC_DATA_BASE}/vault/products/all.json`);
  let product = bundle.products?.[code];
  const file = bundle.product_map?.[code];
  if (!product && file) {
    const shard = await loadStaticJsonCached_(`shard_${file}`, `${STATIC_DATA_BASE}/vault/products/${encodeURIComponent(file)}`);
    product = shard.products?.[code];
  }
  return product ? VaultModel.product(product, code) : null;
}
async function getStaticPopSummary_(sport, code) {
  const sportKey = cleanQuery(sport).toLowerCase();
  if (!sportKey || !code) return null;
  const bundle = await loadStaticJsonCached_(`pop_${sportKey}`, `${STATIC_DATA_BASE}/vault/pop/${encodeURIComponent(sportKey)}.json`);
  const data = bundle.products?.[code];
  return data?.data || data || null;
}

// ---------------- INDEX CACHE ----------------
function loadCachedIndex_() {
  const cached = localStorage.getItem(INDEX_KEY);
  if (!cached) return [];
  try {
    return JSON.parse(cached) || [];
  } catch (e) {
    return [];
  }
}

function storeIndex_(indexArr, versionStr) {
  INDEX = Array.isArray(indexArr) ? indexArr : [];
  localStorage.setItem(INDEX_KEY, JSON.stringify(INDEX));
  if (versionStr) localStorage.setItem(INDEX_VER_KEY, String(versionStr));
}

async function ensureFreshIndex_() {
  INDEX = loadCachedIndex_();
  const forceRefresh = new URLSearchParams(location.search).get("refresh") === "1";

  try {
    await loadStaticManifest_();
    const staticVer = staticVersion_("vault_version", "");

    const staticIndex = await loadStaticVaultIndex_();
    if (staticIndex.length) {
      storeIndex_(staticIndex, staticVer || `static_${Date.now()}`);
      return;
    }
  } catch (e) {
    console.warn("Static vault index unavailable, using Apps Script fallback.", e);
  }

  try {
    const meta = await api("meta");
    const remoteVer = meta && meta.ok ? String(meta.indexVersion || "") : "";
    const localVer = localStorage.getItem(INDEX_VER_KEY) || "";

    if (forceRefresh || !INDEX.length || (remoteVer && remoteVer !== localVer)) {
      const d = await api("index");
      const fresh = (d && d.ok && Array.isArray(d.index)) ? d.index : (d.index || []);
      storeIndex_(fresh, remoteVer || localVer);
    }
  } catch (e) {
    console.warn("Index freshness check failed, using cache.", e);
  }
}

// ---------------- SEARCH HELPERS ----------------
function findBestMatch(query) {
  const q = normalizeQuery_(query);
  if (!q || !INDEX.length) return null;

  const exactDisplay = INDEX.find(i =>
    !isEmptyProduct_(i) && normalizeQuery_(i.DisplayName || "") === q
  );
  if (exactDisplay) return exactDisplay;

  const exactCode = INDEX.find(i =>
    !isEmptyProduct_(i) && normalizeQuery_(i.Code || "") === q
  );
  if (exactCode) return exactCode;

  const startsWithDisplay = INDEX.find(i =>
    !isEmptyProduct_(i) && normalizeQuery_(i.DisplayName || "").startsWith(q)
  );
  if (startsWithDisplay) return startsWithDisplay;

  const includesMatch = INDEX.find(i =>
    !isEmptyProduct_(i) && normalizeQuery_(`${i.DisplayName || ""} ${i.Keywords || ""} ${i.Code || ""}`).includes(q)
  );
  if (includesMatch) return includesMatch;

  return null;
}

function resolveByCode_(code) {
  const aliases=typeof STRUCTURED_INDEX!=='undefined' ? STRUCTURED_INDEX?.aliases || {} : {};
  const alias=aliases[code] || Object.entries(aliases).find(([legacy])=>normalizeQuery_(legacy)===normalizeQuery_(code || ''))?.[1];
  const target = normalizeQuery_(alias?.kind==='canonical_identity' && alias.products.length===1 ? alias.products[0] : code || "");
  if (!target || !INDEX.length) return null;
  return INDEX.find(i => normalizeQuery_(i.Code || "") === target) || null;
}

function renderSplitChoice_(query) {
  const split=STRUCTURED_INDEX?.aliases?.[query];
  if(!split)return false;
  if(split.kind==='canonical_identity' && split.products.length===1)return false;
  const choices=split.products.map(code=>STRUCTURED_INDEX.index.find(p=>p.Code===code)).filter(Boolean);
  elResults.innerHTML=`<section class="card"><h2>Choose a product</h2>${choices.map(p=>`<p><a href="?code=${encodeURIComponent(p.Code)}">${esc(p.DisplayName)}</a></p>`).join('')}</section>`;
  hideBootOverlay(true);
  return true;
}

// ---------------- HOMEPAGE HANDOFF ----------------
function runHomepageHandoffIfPresent() {
  if (!initDone) return;

  const urlQuery = cleanQuery(URL_Q || "");
  let savedQuery = "";
  let savedTarget = "";

  try {
    savedQuery = cleanQuery(sessionStorage.getItem("cm_home_search") || "");
    savedTarget = sessionStorage.getItem("cm_home_target") || "";
  } catch (e) {}

  const incomingQuery = urlQuery || savedQuery;

  if (!incomingQuery) {
    hideBootOverlay(true);
    return;
  }
  if (!elQ) {
    hideBootOverlay(true);
    return;
  }

  if (!urlQuery && savedTarget && savedTarget !== "vault") {
    hideBootOverlay(true);
    return;
  }

  elQ.value = incomingQuery;
  closeDropdown();

  if(renderSplitChoice_(incomingQuery))return;

  const best = (URL_CODE && resolveByCode_(URL_CODE)) || findBestMatch(incomingQuery);
  if (!best) {
    logEventFireAndForget_({
      event_type: "search_submit",
      query: incomingQuery,
      normalized_query: normalizeQuery_(incomingQuery),
      search_kind: "product",
      selected_name: "",
      selected_code: "",
      selected_type: "",
      sport: "",
      year: "",
      route_target: "vault",
      source: "homepage_handoff",
      status: "error"
    });

    elResults.innerHTML = `<div class="card" style="opacity:.8;">No matching product found for "${esc(incomingQuery)}".</div>`;
    hideBootOverlay();
    clearHomepageHandoff();
    return;
  }

  selected = best;
  elQ.value = best.DisplayName;
  logSelectionFireAndForget_(selected);

  runSearch().finally(clearHomepageHandoff);
}

// ---------------- INIT ----------------
(async function init() {
  loadTheme();
  applyIncomingQueryToInput();
  await ensureFreshIndex_();
  initDone = true;
  if (INDEX.length) runHomepageHandoffIfPresent();
  else elResults.innerHTML = '<div class="card" role="alert">The product list could not load. Reload to try again.</div>';
  injectScrollTopButton();
})();

// ---------------- DROPDOWN ----------------
function openDropdown(html) {
  elDD.innerHTML = html;
  elDD.style.display = "block";
  elQ.setAttribute("aria-expanded", "true");
}

function closeDropdown() {
  elQ.setAttribute("aria-expanded", "false");
  elQ.removeAttribute("aria-activedescendant");
  elDD.style.display = "none";
  elDD.innerHTML = "";
}

// ---------------- TYPEAHEAD ----------------
elQ.addEventListener("input", () => {
  const q = normalizeQuery_(elQ.value);
  searchGeneration++;
  selected = null;

  if (q.length < 2) {
    closeDropdown();
    return;
  }

  const hits = INDEX
    .filter(i => !isEmptyProduct_(i) && normalizeQuery_(`${i.DisplayName || ""} ${i.Keywords || ""} ${i.Code || ""}`).includes(q))
    .slice(0, 10);

  if (!hits.length) {
    closeDropdown();
    return;
  }

  openDropdown(hits.map(i => `
    <div class="ddItem" role="option" id="option-${esc(i.Code)}" data-code="${esc(i.Code)}">
      <div class="ddTitle">${esc(i.DisplayName)}</div>
      <div class="ddMeta">${esc(i.year)} • ${esc(i.sport)} • ${esc(i.manufacturer)}</div>
    </div>
  `).join(""));

  [...elDD.children].forEach(node => {
    node.onclick = async () => {
      selected = INDEX.find(x => String(x.Code) === String(node.dataset.code)) || null;
      if (!selected) return;

      elQ.value = selected.DisplayName;
      closeDropdown();

      logSelectionFireAndForget_(selected);
      await runSearch();
    };
  });
});

document.addEventListener("click", (e) => {
  const inSearch = e.target.closest(".searchWrap") || e.target.closest("#dropdown");
  if (!inSearch) closeDropdown();
});

elQ.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeDropdown();
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const items = [...elDD.children];
    if (!items.length) return;
    e.preventDefault();
    const current = items.findIndex(n=>n.id===elQ.getAttribute('aria-activedescendant'));
    const next = (current + (e.key==='ArrowDown'?1:-1) + items.length) % items.length;
    items.forEach((n,i)=>n.classList.toggle('keyboardActive',i===next));
    elQ.setAttribute('aria-activedescendant',items[next].id);
    items[next].scrollIntoView({block:'nearest'});
  }
  if (e.key === "Enter") {
    e.preventDefault();
    const item = [...elDD.children].find(n=>n.id===elQ.getAttribute('aria-activedescendant'));
    if (item) item.click(); else runSearch();
  }
});

// ---------------- BUTTONS ----------------
if (elBtnSearch) {
  elBtnSearch.onclick = runSearch;
}

if (elBtnClear) {
  elBtnClear.onclick = () => {
    searchGeneration++;
    activeProduct = null;
    history.replaceState(null, "", location.pathname);
    elQ.value = "";
    selected = null;
    closeDropdown();
    hideBootOverlay(true);
    elResults.innerHTML = `<div class="card" style="opacity:.8;">No results yet. Run a search.</div>`;
  };
}

// ---------------- SEARCH ----------------
async function runSearch() {
  if (!initDone) return;
  const query = cleanQuery(elQ.value);
  if (!query) return;
  const generation = ++searchGeneration;
  if(renderSplitChoice_(query))return;
  const product = selected || findBestMatch(query);
  closeDropdown();
  if (!product) {
    elResults.innerHTML = '<div class="card">No matching product. Try a year and product name.</div>';
    hideBootOverlay(true);
    return;
  }
  selected = product;
  elQ.value = product.DisplayName;
  activeProduct = null;
  elResults.innerHTML = '<div class="card" role="status">Loading print runs…</div>';
  try {
    let data = await getStaticVaultProduct_(product.Code);
    if (!data) data = VaultModel.product(await api("getRowsByCode", {code:product.Code}),product.Code);
    if (generation !== searchGeneration) return;
    activeProduct = data;
    visibleLimit = 60;
    renderResults(data.meta, data.rows, null);
    history.replaceState(null, "", `?code=${encodeURIComponent(product.Code)}`);
    logEventFireAndForget_({event_type:"product_view",selected_code:product.Code,selected_name:product.DisplayName,result_count:data.rows.length});
  } catch (error) {
    if (generation === searchGeneration) elResults.innerHTML = '<div class="card" role="alert">Print runs could not load. Please try Search again.</div>';
  } finally {
    if (generation === searchGeneration) hideBootOverlay(true);
  }
}

// ---------------- POP RENDER HELPERS ----------------
function renderInsightMiniStat(label, value) {
  const vars = getThemeVars();

  return `
    <div style="
      border:1px solid ${vars.divider};
      border-radius:14px;
      padding:10px 12px;
      min-width:0;
      background:${vars.softBg};
    ">
      <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:${vars.subText};margin-bottom:4px;">
        ${esc(label)}
      </div>
      <div style="font-size:18px;font-weight:800;line-height:1;">
        ${esc(value || "—")}
      </div>
    </div>
  `;
}

function renderTopList(title, items) {
  const vars = getThemeVars();
  const topItems = (items || []).slice(0, 5);

  if (!topItems.length) {
    return `
      <div style="
        border:1px solid ${vars.divider};
        border-radius:16px;
        padding:14px;
      ">
        <div style="font-weight:800;margin-bottom:8px;">${esc(title)}</div>
        <div style="color:${vars.subText};font-size:13px;">No data yet.</div>
      </div>
    `;
  }

  return `
    <div style="
      border:1px solid ${vars.divider};
      border-radius:16px;
      padding:14px;
    ">
      <div style="font-weight:800;margin-bottom:10px;">${esc(title)}</div>
      <div style="display:grid;gap:8px;">
        ${topItems.map((item, idx) => `
          <div style="
            display:flex;
            justify-content:space-between;
            gap:12px;
            align-items:flex-start;
            border-bottom:${idx === topItems.length - 1 ? "0" : `1px solid ${vars.divider}`};
            padding-bottom:${idx === topItems.length - 1 ? "0" : "8px"};
          ">
            <div style="font-size:14px;line-height:1.3;">${esc(item[0] || "—")}</div>
            <div style="
              flex:0 0 auto;
              padding:4px 8px;
              border-radius:999px;
              background:${vars.badgeBg};
              border:1px solid ${vars.badgeBorder};
              color:${vars.badgeText};
              font-size:12px;
              font-weight:700;
              white-space:nowrap;
            ">${fmtNum(item[1] || 0)}</div>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function renderPopInsights(popData) {
  const vars = getThemeVars();

  if (!popData) {
    return `
      <div class="card">
        <div style="font-weight:800;margin-bottom:6px;">POP Insights</div>
        <div style="color:${vars.subText};font-size:13px;">No POP data available for this set yet.</div>
      </div>
    `;
  }

  const topPlayers = safeJsonArray(popData.top_players_json);
  const topParallels = safeJsonArray(popData.top_parallels_json);
  const momentumLabel = calcMomentumLabel(popData.graded_past_month, popData.graded_prior_month);
  const updatedLabel = fmtDateShort(popData.run_ts);

  return `
    <div class="card">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;margin-bottom:12px;">
        <div>
          <div style="font-weight:800;font-size:20px;line-height:1.15;margin-bottom:4px;">POP Insights</div>
          <div style="color:${vars.subText};font-size:13px;">How this set is grading right now.</div>
        </div>

        ${updatedLabel ? `
          <div style="
            display:inline-flex;
            align-items:center;
            justify-content:center;
            padding:6px 12px;
            border-radius:999px;
            font-size:13px;
            font-weight:700;
            background:${vars.badgeBg};
            border:1px solid ${vars.badgeBorder};
            color:${vars.badgeText};
            white-space:nowrap;
          ">Updated ${esc(updatedLabel)}</div>
        ` : ""}
      </div>

      <div style="
        display:grid;
        grid-template-columns:repeat(auto-fit,minmax(150px,1fr));
        gap:10px;
        margin-bottom:14px;
      ">
        ${renderInsightMiniStat("Total Graded", fmtNum(popData.total_graded))}
        ${renderInsightMiniStat("Gem Rate", fmtPct(popData.weighted_gem_rate))}
        ${renderInsightMiniStat("Graded Past Month", fmtNum(popData.graded_past_month))}
        ${renderInsightMiniStat("30 Day Momentum", momentumLabel)}
      </div>

      <div style="
        display:grid;
        grid-template-columns:repeat(auto-fit,minmax(260px,1fr));
        gap:12px;
      ">
        ${renderTopList("Top Graded Players", topPlayers)}
        ${renderTopList("Top Graded Parallels", topParallels)}
      </div>
    </div>
  `;
}

// ---------------- JUMP HELPERS ----------------
function bindPopJumpButton() {
  const btn = document.getElementById("jumpToPopBtn");
  const target = document.getElementById("popInsightsCard");
  if (!btn || !target) return;

  btn.addEventListener("click", () => {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function injectScrollTopButton() {
  if (document.getElementById("cmScrollTopBtn")) return;

  const btn = document.createElement("button");
  btn.id = "cmScrollTopBtn";
  btn.type = "button";
  btn.setAttribute("aria-label", "Scroll to top");
  btn.innerHTML = "↑";

  btn.style.cssText = `
    position: fixed;
    right: 16px;
    bottom: 82px;
    width: 44px;
    height: 44px;
    border-radius: 999px;
    border: 1px solid rgba(255,255,255,0.18);
    background: rgba(255,255,255,0.92);
    color: #000;
    font-size: 22px;
    font-weight: 800;
    line-height: 1;
    display: none;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 10020;
    box-shadow: 0 10px 24px rgba(0,0,0,0.22);
  `;

  btn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  document.body.appendChild(btn);

  const updateBtn = () => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";

    btn.style.display = window.scrollY > 500 ? "flex" : "none";
    btn.style.border = isLight ? "1px solid rgba(0,0,0,0.12)" : "1px solid rgba(255,255,255,0.18)";
    btn.style.background = isLight ? "rgba(17,17,17,0.92)" : "rgba(255,255,255,0.92)";
    btn.style.color = isLight ? "#fff" : "#000";
  };

  window.addEventListener("scroll", updateBtn, { passive: true });
  window.addEventListener("resize", updateBtn);
  updateBtn();
}

// ---------------- RENDER ----------------
// Owner display order: Base, Variations, Inserts, Autographs (incl. autographed relics), Relics/Memorabilia, Other.
const ENTRY_GROUPS=['Base','Variations','Inserts','Autographs','Relics','Other'];
const GROUP_TITLES={Base:'Base',Variations:'Variations',Inserts:'Inserts',Autographs:'Autographs',Relics:'Relics & Memorabilia',Other:'Other'};
// Section of each row (Base / Variations / Inserts / Autographs / Relics). Every parallel belongs with its parent set:
// base parallels under Base, insert parallels with their insert, and so on. Sources often file parallels as "Parallels"
// with only a colour for a name ("Refractor", "Gold"); those resolve in this order:
//   auto words (incl. CPA/BCPA) -> Autographs; relic words -> Relics; variation words -> Variations;
//   source-section note; a base tier of the same product ("Common Refractors" in Finest); a set of the same product
//   whose name the parallel starts with ("MVP Buybacks Refractor" -> MVP Buybacks); otherwise the base set.
const AUTO_RE=/\b(auto(graph)?s?|auto\.|autographed|signatures?|signed|signings?|cpa|bcpa|cdpa)\b/i,
  RELIC_RE=/\b(relics?|memorabilia|materials?|patch(es)?|jerseys?|fabrics?|swatch(es)?|remnants?|bat knobs?|shoes?|game[- ]used|game[- ]worn)\b/i,
  VAR_RE=/\b(variations?|var\.|image var|ssp|super short prints?|short prints?)\b/i,
  TIER_WORDS=['super rare','uncommon','common','rare'];
const PRODUCT_SETS=new WeakMap();
function productSets(){
  const p=typeof activeProduct!=='undefined'?activeProduct:null;if(!p||!Array.isArray(p.rows))return {tiers:[],named:[]};
  if(!PRODUCT_SETS.has(p)){
    const base=p.rows.filter(x=>/^base$/i.test(String(x.category||''))).map(x=>String(x.set_name||'').toLowerCase().trim());
    // "Base Common" / "Veteran Class Base" -> tiers "common" / "veteran class"; Finest-style tier words always count.
    const tiers=[...new Set([...base.map(n=>(n.match(/^base\s+(.+)$/)||n.match(/^(.+?)\s+base$/)||[])[1]).filter(Boolean),...TIER_WORDS])].sort((a,b)=>b.length-a.length);
    const named=p.rows.filter(x=>!/^parallels?$/i.test(String(x.category||''))).map(x=>({n:String(x.set_name||'').split(/ — | - /)[0].toLowerCase().trim(),g:x})).filter(x=>x.n.split(' ').length>=2);
    PRODUCT_SETS.set(p,{tiers,named});
  }
  return PRODUCT_SETS.get(p);
}
function entryGroup(r,depth=0){
  const c=String(r.category||'').toLowerCase(),sec=String(r.section||'').toLowerCase(),name=String(r.set_name||''),all=`${c} ${sec} ${name}`.toLowerCase();
  if(AUTO_RE.test(all)&&!/facsimile/.test(all))return 'Autographs';
  if(/^relics?$/.test(c)||/^relic/.test(sec)||(RELIC_RE.test(name)&&!/\bvariations?\b/i.test(name)))return 'Relics';   // "Alternate Jersey Variation" is a variation
  // The base set's Chrome version ("Base (Chrome)", "Base Chrome", "Base Chrome Rookie") is base even when a source files it as
  // a variation; Chrome short prints (SP/SSP) stay variations.
  if(!VAR_RE.test(name)&&/^base\s*\(?chrome\)?(\s|$|\s*-)/i.test(name))return 'Base';
  if(/^variations?$/.test(c)||/^variation/.test(sec)||VAR_RE.test(name))return 'Variations';
  const par=/^parallels?$/.test(c);
  if(par){
    const srcSec=(String(r.notes||'').match(/Source section:\s*([^.]+)\./i)||[])[1]||'';
    if(VAR_RE.test(srcSec))return 'Variations';
    if(/\bbase\b/i.test(srcSec))return 'Base';
    const low=name.toLowerCase(),{tiers,named}=productSets();
    if(tiers.some(t=>low.startsWith(t+' ')))return 'Base';
    const two=w=>w.split(/\s+/).slice(0,2).join(' '),lw=low.split(/\s+/);
    if(/^base\b/.test(low))return 'Base';
    const exact=named.filter(x=>low.startsWith(x.n+' ')).sort((a,b)=>b.n.length-a.n.length)[0];
    // Shared first two words ("MVP Buybacks Refractor" ~ "MVP Buybacks Prism"); an autograph/relic set is never the
    // parent of a parallel whose own name has no autograph/relic words (those returned above).
    const near=lw.length>=3&&named.filter(x=>two(x.n)===two(low)&&!AUTO_RE.test(x.n)&&!RELIC_RE.test(x.n))[0];
    const parent=exact||near;
    if(parent&&depth<2)return entryGroup(parent.g,depth+1);
    // Named after one of the product's base sets ("Prospect X-Fractor" -> base set "Chrome Prospects").
    const fw=lw[0].replace(/s$/,''),baseNames=(activeProduct&&activeProduct.rows||[]).filter(x=>/^base$/i.test(String(x.category||''))).map(x=>String(x.set_name||'').toLowerCase());
    if(fw.length>3&&baseNames.some(n=>n.split(/\s+/).some(w=>w.replace(/s$/,'')===fw)))return 'Base';
    if(/\binserts?\b/i.test(srcSec))return 'Inserts';
    return 'Base';    // a parallel with no other parent named is a base parallel
  }
  if(/^base$/.test(c)||/^base/.test(sec)||/^base\b/i.test(name))return 'Base';   // "BASE CARDS — Gold": base subset even when the source filed it as Insert
  // Anything left is a named insert set (e.g. section "Planetary Pursuits (All 10 Card Checklists)"); checklist-size
  // bookkeeping rows stay in Other.
  if(/^checklist/.test(c))return 'Other';
  return 'Inserts';
}
const entrySubset=r=>String(r.set_name||'').split(/ — | - /)[0].trim();
const entryCount=r=>r.measurement?.value??r.serial_limit??-1;
function orderEntries(rows){
  const groups=new Map(ENTRY_GROUPS.map(g=>[g,new Map()]));
  for(const r of rows){const g=groups.get(entryGroup(r)),k=entrySubset(r);if(!g.has(k))g.set(k,[]);g.get(k).push(r);}
  const out=[];
  for(const g of ENTRY_GROUPS){
    const subsets=[...groups.get(g).values()].map(list=>list.sort((a,b)=>entryCount(b)-entryCount(a)));
    const main=list=>g==='Base'&&/^(\[?base\]?|base cards|base set)$/i.test(entrySubset(list[0]))?1:0;
    subsets.sort((a,b)=>main(b)-main(a)||entryCount(b[0])-entryCount(a[0])||entrySubset(a[0]).localeCompare(entrySubset(b[0])));
    for(const list of subsets)out.push(...list);
  }
  return out;
}
function renderResults(meta, rows) {
  if (!rows.length) {
    const cv = activeProduct && activeProduct.checklist;
    elResults.innerHTML = `
    <section class="card productHeader" role="status">
      <div class="eyebrow">${[meta.year,meta.sport,meta.manufacturer].filter(Boolean).map(esc).join(' · ')}</div>
      <h2>${esc(meta.displayName || (selected && selected.DisplayName) || "")}</h2>
      <h3>Data unavailable</h3>
      <p class="muted">Print-run data isn't available for this product yet.</p>
      ${cv ? `<div class="productStats"><a href="/checklists/?code=${encodeURIComponent(cv.code)}&sport=${encodeURIComponent(cv.sport)}&type=product">Open checklist ↗</a></div>` : ''}
    </section>`;
    return;
  }
  const categories = ENTRY_GROUPS.filter(g=>rows.some(r=>entryGroup(r)===g));
  const cv = activeProduct.checklist;
  elResults.innerHTML = `
    <section class="card productHeader">
      <div class="eyebrow">${[meta.year,meta.sport,meta.manufacturer].filter(Boolean).map(esc).join(' · ')}</div>
      <h2>${esc(meta.displayName || selected.DisplayName)}</h2>
      <div class="productStats"><span><strong>${rows.length}</strong> checklist entries</span>
      ${cv ? `<a href="/checklists/?code=${encodeURIComponent(cv.code)}&sport=${encodeURIComponent(cv.sport)}&type=product">Open checklist ↗</a>` : ''}</div>
    </section>
    <section class="card entriesCard hideSerial" id="entriesCard" aria-label="Print-run entries">
      <div class="entryTools">
        <label>Find an entry<input id="entryQuery" type="search" placeholder="Refractor, autograph, gold…"></label>
        <label>Category<select id="entryCategory"><option value="">All categories</option>${categories.map(c=>`<option value="${esc(c)}">${esc(GROUP_TITLES[c])}</option>`).join('')}</select></label>
        <label class="serialToggle"><input id="entrySerials" type="checkbox"> Show serial-numbered parallels</label>
        <label>Sort<select id="entrySort"><option value="source">Highest first</option><option value="low">Count: low to high</option><option value="name">Name: A–Z</option></select></label>
      </div>
      <div id="entryCount" class="muted" role="status"></div>
      <details class="entryLegend">
        <summary>What do these numbers mean?</summary>
        <dl>
          <dt>Print run</dt><dd>The estimated or reported number of copies produced. A qualifier (Reported, Estimated, At least, Up to, Average) says how firm that figure is. "No print-run estimate" means none is known.</dd>
          <dt>Numbered</dt><dd>The serial limit stamped on each card (e.g. /25) — a per-card ceiling, not a total of how many were made.</dd>
          <dt>Checklist size</dt><dd>How many distinct cards make up this subset.</dd>
        </dl>
      </details>
      <div id="entryColumnsTop"></div>
      <div id="entryList"></div>
      <button id="showMore" class="clearBtn" type="button" hidden>Show more entries</button>
    </section>
`;
  for (const id of ['entryQuery','entryCategory','entrySort','entrySerials']) document.getElementById(id).addEventListener(id==='entryQuery'?'input':'change',()=>{visibleLimit=60;renderEntries();});
  document.getElementById('showMore').onclick=()=>{visibleLimit+=60;renderEntries();};
  document.getElementById('entryList').addEventListener('click',e=>{const b=e.target.closest?.('.prLink');if(b)showLabOdds(b.dataset.labRow);});
  renderEntries();
}
// Print Run Lab pack odds for one row (loaded on demand from the published Lab project).
const labCache=new Map();
async function loadLabArtifact(lab){
  const key=lab.project_id+'/'+lab.revision_id;if(labCache.has(key))return labCache.get(key);
  const base='https://sentinel.chasingmajors.com/data/print-run-lab/v1/';
  const p=(async()=>{const ix=await (await fetch(base+'index.json',{cache:'no-store'})).json();
    const list=Array.isArray(ix)?ix:(ix.projects||ix.items||[]);const e=list.find(x=>x.id===lab.project_id);
    if(!e)throw Error('Print Run Lab project not found');
    return await (await fetch(base+e.path)).json();})();
  labCache.set(key,p);p.catch(()=>labCache.delete(key));return p;
}
async function showLabOdds(rowId){
  let dlg=document.getElementById('oddsDialog');
  if(!dlg){dlg=document.createElement('dialog');dlg.id='oddsDialog';dlg.className='oddsDialog';document.body.appendChild(dlg);
    dlg.addEventListener('click',e=>{if(e.target===dlg||e.target.closest('.oddsClose'))dlg.close();});}
  const lab=activeProduct.calculation_provenance.lab_provenance,row=activeProduct.rows.find(r=>String(r.id).endsWith(':print-run-lab:'+rowId));
  dlg.innerHTML=`<div class="oddsInner"><header><h3>${esc(row?.set_name||'')}</h3><button type="button" class="oddsClose" aria-label="Close">×</button></header><p class="muted" role="status">Loading pack odds…</p></div>`;
  if(!dlg.open)dlg.showModal();
  try{
    const art=await loadLabArtifact(lab),proj=art.project,calc=art.calculation||{};
    const src=proj.rows.find(x=>x.id===rowId),res=(calc.results||[]).find(x=>x.id===rowId);
    if(!src)throw Error('row');
    const count=res?.count||src.eligible||null,fmts=proj.formats,packs=calc.packTotals||[];
    const ABBR=new Set(['FDI','HTA','VB','SE','EA','CEE','HH','UK','EU','NBA','NFL','MLB','MLS']);const tc=f=>String(f).split(/(\s+|-)/).map(w=>ABBR.has(w.toUpperCase())?w.toUpperCase():w.charAt(0).toUpperCase()+w.slice(1).toLowerCase()).join('');
    const lines=fmts.map((f,i)=>{const o=src.odds?.[i];if(!o||o==='-')return '';const per=res?.byFormat?.[i]!=null&&count?res.byFormat[i]/count:null;
      return `<tr><td>${esc(tc(f))}</td><td>${esc(o)}</td><td>${Number.isFinite(packs[i])&&packs[i]>0?fmtNum(Math.round(packs[i])):'—'}</td><td>${per!=null?(per>0&&per<1?'<1':fmtNum(Math.round(per))):'—'}</td></tr>`;}).join('');
    dlg.querySelector('.oddsInner').innerHTML=`<header><h3>${esc(row?.set_name||src.name)}</h3><button type="button" class="oddsClose" aria-label="Close">×</button></header>
      <p class="muted">Pack odds from the official odds sheet, by pack format. Estimated packs and copies come from Print Run Lab and are not manufacturer-confirmed.</p>
      <div class="oddsTable"><table><thead><tr><th>Format</th><th>Pack odds</th><th>Est. packs<span class="short"></span></th><th><span class="long">Est. copies per card</span><span class="short">Per card</span></th></tr></thead><tbody>${lines||'<tr><td colspan="4">No pack odds listed for this row.</td></tr>'}</tbody></table></div>
      <p class="muted">${count?fmtNum(count)+' cards in this subset · ':''}<a href="https://sentinel.chasingmajors.com/print-run-lab/" target="_blank" rel="noopener">Print Run Lab ↗</a></p>`;
  }catch{dlg.querySelector('.oddsInner p').textContent='Pack odds could not load. Close and try again.';}
}
function renderEntries() {
  const query = document.getElementById('entryQuery').value.toLowerCase().trim();
  const category = document.getElementById('entryCategory').value;
  const sort = document.getElementById('entrySort').value;
  const showSerial=document.getElementById('entrySerials')?.checked===true;
  document.getElementById('entriesCard')?.classList?.toggle('hideSerial',!showSerial);
  const matching=activeProduct.rows.filter(r=>(!category || entryGroup(r)===category) && `${r.set_name} ${r.section}`.toLowerCase().includes(query));
  const hiddenSerial=showSerial?0:matching.filter(r=>r.serial_limit!==null).length;
  let rows = orderEntries(matching.filter(r=>showSerial||r.serial_limit===null));
  if (sort==='low') rows.sort((a,b)=>(a.measurement.value??Infinity)-(b.measurement.value??Infinity));
  if (sort==='name') rows.sort((a,b)=>a.set_name.localeCompare(b.set_name));
  const labels={estimate:'Estimated',average:'Average',lower_bound:'At least',upper_bound:'Up to',reported:'Reported',serial_limit:'Numbered',unknown:'Print run unknown'};
  document.getElementById('entryCount').textContent=`${rows.length ? Math.min(rows.length,visibleLimit) : 0} of ${rows.length} entries${category || query ? ' matching filters' : ''}${hiddenSerial?` · ${hiddenSerial} serial-numbered hidden`:''}`;
  const grouped=sort==='source';let lastGroup=null,lastSubset=null;
  const COLS=`<div class="entryColumns" aria-hidden="true"><span title="Estimated or reported copies produced">Set / parallel</span><span title="Estimated or reported copies produced">Print run</span><span title="Serial limit stamped per card (e.g. /25) — a ceiling, not a total made">Numbered</span><span title="Distinct cards in this subset">Checklist size</span></div>`;
  const top=document.getElementById('entryColumnsTop');if(top)top.innerHTML=grouped?'':COLS;
  document.getElementById('entryList').innerHTML=rows.slice(0,visibleLimit).map(r=>{
    const g=entryGroup(r),hid=hiddenSerial?matching.filter(x=>x.serial_limit!==null&&entryGroup(x)===g).length:0,head=grouped&&g!==lastGroup?`<h3 class="entryGroup">${esc(GROUP_TITLES[g])}<span>${rows.filter(x=>entryGroup(x)===g).length}${hid?` (${hid} SN hidden)`:''}</span></h3>${COLS}`:'';lastGroup=g;
    const m=r.measurement;
    const numberedOnly=r.serial_limit!==null;
    const whole=v=>v>0&&v<1?'<1':fmtNum(Math.round(v));
    const qualifier=(numberedOnly?'No print-run estimate':labels[m.kind])+(m.scope==='per_card'?' · per card':'');
    const prefix={lower_bound:'At least ',upper_bound:'Up to '}[m.kind] || '';   // words, not ≥/≤ symbols (owner)
    const srNumber=numberedOnly?`Up to ${esc(r.serial_limit)} of each card (numbered /${esc(r.serial_limit)})`:m.value===null?'Print run unknown':`${qualifier} print run ${whole(m.value)}`;
    // Checklist size repeats for every parallel of a subset: show it on the subset's first row only (grouped view).
    const sub=g+'\0'+entrySubset(r),firstOfSubset=!grouped||sub!==lastSubset;lastSubset=sub;
    const sizeText=firstOfSubset&&r.checklist_size!==null?fmtNum(r.checklist_size):'';
    return head+`<div class="entry${firstOfSubset?'':' entryCont'}"><div class="entryRow">
      <span class="entryName"><strong>${esc(r.set_name)}</strong>${sizeText?`<small class="entrySizeInline">${sizeText} cards</small>`:''}</span>
      <span class="entryNumber${numberedOnly?' isSerial':''}"><span class="srOnly">${esc(srNumber)}</span>${numberedOnly?`<strong class="mobileSerial" aria-hidden="true">/${esc(r.serial_limit)}</strong>`:''}${(()=>{const shown=numberedOnly?'':m.value===null?'—':prefix+whole(m.value),lab=activeProduct.calculation_provenance?.lab_provenance,rid=String(r.id||'').split(':print-run-lab:')[1];return lab&&rid&&shown&&shown!=='—'?`<button type="button" class="prLink" data-lab-row="${esc(rid)}" aria-label="${esc(srNumber)}. Show pack odds"><strong aria-hidden="true">${shown}</strong></button>`:`<strong aria-hidden="true">${shown}</strong>`;})()}</span>
      <span class="entrySerial"><span class="mobileLabel">Numbered </span>${r.serial_limit===null?'—':'/'+esc(r.serial_limit)}</span>
      <span class="entrySize"><span class="srOnly">Checklist size: </span><span class="mobileLabel" aria-hidden="true">Checklist size </span>${firstOfSubset?(r.checklist_size===null?'—':fmtNum(r.checklist_size)):''}</span>
      </div></div>`;
  }).join('') || '<p class="emptyEntries">No entries match these filters.</p>';
  document.getElementById('showMore').hidden=rows.length<=visibleLimit;
}
