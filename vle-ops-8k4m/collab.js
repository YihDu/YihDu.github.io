/* VLE Single-Page Big-Stage Media/Dossier Player, 12-Domain Panorama, Unified v0.2/v0.1 Pools & Realtime Encrypted Team Comments */
(function () {
  "use strict";

  const DOMAINS = [
    { key: "phys", code: "D01", zh: "物理科学", en: "Physical Sciences" },
    { key: "med", code: "D02", zh: "临床医学", en: "Clinical Medicine" },
    { key: "bio", code: "D03", zh: "生命与农林", en: "Life Sciences & Agri-Food" },
    { key: "ind", code: "D04", zh: "工业工程", en: "Industrial Engineering" },
    { key: "geo", code: "D05", zh: "土木与地学", en: "Civil & Earth Sciences" },
    { key: "trans", code: "D06", zh: "交通与航宇", en: "Transportation & Aerospace" },
    { key: "sport", code: "D07", zh: "竞技体育", en: "Competitive Sports" },
    { key: "game", code: "D08", zh: "博弈与魔术", en: "Games & Magic" },
    { key: "music", code: "D09", zh: "音乐与声学", en: "Music & Acoustics" },
    { key: "art", code: "D10", zh: "艺术与传媒", en: "Arts & Media" },
    { key: "comm", code: "D11", zh: "人类交流", en: "Human Communication" },
    { key: "forensics", code: "D12", zh: "刑侦与鉴伪", en: "Forensics & Authentication" },
  ];
  const DOM_MAP = Object.fromEntries(DOMAINS.map(d => [d.key, d]));

  const VOTE_META = {
    keep:       { icon: "", zh: "保留", en: "Keep", cls: "tg-em" },
    borderline: { icon: "", zh: "Borderline", en: "Borderline", cls: "tg-oc" },
    revise:     { icon: "", zh: "需整改", en: "Needs Fix", cls: "tg-co" },
    drop:       { icon: "", zh: "淘汰", en: "Drop", cls: "tg-vm" },
    note:       { icon: "", zh: "讨论", en: "Note", cls: "tg-gr" },
  };

  const RISK_LABELS = {
    tier1_cv:       { cls: "tg-vm", zh: "Tier1 经典CV满分", en: "Tier1 Classical CV=1.0" },
    tier1_shortcut: { cls: "tg-vm", zh: "Tier1 非视觉/音频捷径", en: "Tier1 Non-Visual Shortcut" },
    static_wrapper: { cls: "tg-oc", zh: "独立静图分类套壳", en: "Static Wrapper (§2.1#5)" },
    tier2_watch:    { cls: "tg-gr", zh: "Tier2 边界观察", en: "Tier2 Watch" },
    retired:        { cls: "tg-gr", zh: "已下线", en: "Retired in v0.2" },
  };

  const VIDEO_RE = /\.(mp4|webm|mov|m4v|mkv|avi|ogv)$/i;
  const AUDIO_RE = /\.(wav|mp3|flac|ogg|m4a|aac)$/i;
  const IMAGE_RE = /\.(png|jpe?g|webp|gif|bmp|tiff?|svg)$/i;
  const UNSUPPORTED_MEDIA_RE = /\.(avi|mkv|tiff?)$/i;

  // Realtime encrypted collab state
  const COLLAB = {
    vault: null,
    token: "",
    unlocked: false,
    unlockErr: "",
    etag: "",
    comments: [],
    byTarget: new Map(),
    votesByTarget: new Map(),
    feedOpen: false,
    selectedVote: "note",
    posting: false,
    pollTimer: null,
    pollErrors: 0,
    lastSyncAt: "",
  };

  // Pre-synced details.json cache + on-demand raw file cache + Blob URL cache
  const DETAILS = {
    loaded: false,
    prs: {},
    v02: {},
    v01: {},
    issues: {},
  };
  const FILE_CACHE = new Map();       // "repo@ref/path" -> { ok, text, err }
  const BLOB_URL_CACHE = new Map();   // rawUrl -> objectURL
  const EXTRA_FILES_CACHE = new Map(); // targetKey -> [paths]

  // Big-Stage Theater Player state ("一页大的那种播放")
  const INIT_REVIEWER = (new URLSearchParams(window.location.search).get("reviewer") || "").replace(/^@+/, "").trim();
  const STAGE = {
    playlist: INIT_REVIEWER ? "assigned" : "v02",
    domain: "",
    reviewer: INIT_REVIEWER,
    activeKey: "",
    fullscreen: false,
    assetIdx: 0,
    baseTaskIdx: 0,
    docTab: "instruction", // "instruction" | "gt" | "solve" | "eval" | "meta" | "prbody" | "file"
    rightTab: "notes",     // "notes" | "ai" | "reviews"
    customFilePath: "",
    loadingSeq: 0,
    loadedData: null,
  };

  // Section filter state
  const VF = {
    domSelected: "",
    domStage: "all",
    domReviewer: INIT_REVIEWER,
    domCap: "",
    domMod: "",
    domAi: "",
    domTalk: "",
    domQ: "",
    v02Tier: "all",
    v02Src: "all",
    v02Dom: "",
    v02Mod: "",
    v02Talk: "",
    v02Q: "",
    v01Dom: "",
    v01Risk: "all",
    v01Mod: "",
    v01Vote: "",
    v01Q: "",
    feedFilter: "all",
  };

  const TARGET_REGISTRY = new Map();
  function regTarget(key, info) {
    if (!key) return;
    const prev = TARGET_REGISTRY.get(key) || {};
    TARGET_REGISTRY.set(key, { ...prev, ...info, key });
  }

  function inferDomKey(taskId, title) {
    const s = `${taskId || ""} ${title || ""}`.toLowerCase();
    const m = s.match(/\b(phys|med|bio|ind|geo|trans|sport|game|music|art|comm|forensics)-[a-z0-9-]+\b/);
    if (m) return m[1];
    const p = String(taskId || "").split("-")[0].toLowerCase();
    return DOM_MAP[p] ? p : "";
  }

  function domBadge(dkey) {
    const d = DOM_MAP[dkey];
    if (!d) return `<span style="color:var(--muted)">—</span>`;
    return `<span style="font-size:12.5px;color:var(--ink)" title="${escHtml(d.code + ' ' + (isEn() ? d.en : d.zh))}"><span style="font-family:var(--mono);color:var(--muted);margin-right:3px">${d.code}</span>${isEn() ? d.key : d.zh}</span>`;
  }

  function modBadge(mod) {
    const m = String(mod || "").trim();
    if (!m) return `<span style="color:var(--muted)">—</span>`;
    const map = {
      silent_video: isEn() ? "Video" : "静音视频",
      audio_visual: isEn() ? "Audio-Visual" : "音视频",
      multi_image:  isEn() ? "Multi-Image" : "多图",
      single_image: isEn() ? "Single-Image" : "单图",
    };
    return `<span style="font-size:12px;color:var(--muted)">${escHtml(map[m] || m)}</span>`;
  }

  function capShort(cap) {
    const c = String(cap || "");
    if (/micro/i.test(c) || /^I\b/i.test(c)) return isEn() ? "I · Micro" : "I · 微观感知";
    if (/hyper/i.test(c) || /^II\b/i.test(c)) return isEn() ? "II · Hyper" : "II · 超大容量";
    if (/super|decod/i.test(c) || /^III\b/i.test(c)) return isEn() ? "III · Super" : "III · 超级解码";
    return c || "—";
  }

  function aiBadge(aiTier) {
    const map = {
      "strong-accept": ["tg-em", "AI:Strong"],
      "borderline":    ["tg-oc", "AI:BL"],
      "needs-fix":     ["tg-vm", "AI:Fix"],
      "reject":        ["tg-vm", "AI:Rej"],
    };
    if (!aiTier || !map[aiTier]) return "";
    return `<span class="tag ${map[aiTier][0]}">${map[aiTier][1]}</span>`;
  }

  function authorStaleTag(pr) {
    const L = lbls(pr);
    if (!L.includes("waiting-on-author")) return "";
    const ts = pr.authorWaitingSince || pr.updatedAt || pr.createdAt;
    if (!ts) return "";
    const h = Math.max(0, (Date.now() - Date.parse(ts)) / 3600000);
    const d = (h / 24).toFixed(1);
    const cls = h >= 72 ? "tg-vm" : (h >= 48 ? "tg-oc" : "tg-gr");
    const hint = h >= 72 ? t("即将满4天自动关", "Near 4d auto-close") : (h >= 48 ? t("已满2天提醒", "≥2d reminded") : t("待作者改", "Author wait"));
    return ` <span class="tag ${cls}" title="${escHtml(hint)}">${d}d</span>`;
  }

  function fmtTimeShort(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString([], { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  // Safe lightweight Markdown -> HTML formatter (escapes all HTML first)
  function renderSimpleMd(raw) {
    if (!raw) return "";
    const text = String(raw).replace(/<!--[\s\S]*?-->/g, "").trim();
    if (!text) return "";
    const blocks = text.split(/(```[\s\S]*?```)/g);
    return blocks.map(seg => {
      if (seg.startsWith("```") && seg.endsWith("```")) {
        const inner = seg.replace(/^```[^\n]*\n?/, "").replace(/```$/, "");
        return `<pre class="st-code">${escHtml(inner)}</pre>`;
      }
      const lines = seg.split(/\r?\n/);
      let out = [];
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        const h = ln.match(/^(#{1,4})\s+(.+)$/);
        if (h) {
          const sz = h[1].length <= 2 ? "14.5px" : "13.5px";
          out.push(`<div style="font-weight:700;font-size:${sz};margin:10px 0 4px;color:var(--ink)">${inlineMd(h[2])}</div>`);
        } else if (/^\s*[-*]\s+/.test(ln)) {
          out.push(`<div style="padding-left:14px;text-indent:-10px;margin:2px 0">• ${inlineMd(ln.replace(/^\s*[-*]\s+/, ""))}</div>`);
        } else if (/^\s*\d+\.\s+/.test(ln)) {
          out.push(`<div style="padding-left:14px;margin:2px 0">${inlineMd(ln.trim())}</div>`);
        } else if (/^\|.*\|$/.test(ln.trim())) {
          out.push(`<div style="font-family:var(--mono);font-size:12px;color:var(--ink2);overflow-x:auto;white-space:nowrap">${escHtml(ln)}</div>`);
        } else if (/^---+$/.test(ln.trim())) {
          out.push(`<hr style="border:none;border-top:1px dashed var(--line-strong);margin:8px 0">`);
        } else if (!ln.trim()) {
          out.push(`<div style="height:5px"></div>`);
        } else {
          out.push(`<div style="margin:2px 0">${inlineMd(ln)}</div>`);
        }
      }
      return out.join("");
    }).join("");
  }

  function inlineMd(s) {
    let h = escHtml(s);
    h = h.replace(/`([^`]+)`/g, `<code style="background:#ece9e1;padding:1px 4px;border-radius:4px;font-family:var(--mono);font-size:12px">$1</code>`);
    h = h.replace(/\*\*([^*]+)\*\*/g, `<b>$1</b>`);
    h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, `<a class="tlink" target="_blank" rel="noopener" href="$2">$1 ↗</a>`);
    return h;
  }

  // ==================== DETAILS.JSON & RAW FILE FETCHING ====================
  async function loadDetailsJson() {
    try {
      const r = await fetch(`./details.json?t=${Date.now()}`);
      if (r.ok) {
        const d = await r.json();
        DETAILS.prs = d.prs || {};
        DETAILS.v02 = d.v02 || {};
        DETAILS.v01 = d.v01 || {};
        DETAILS.issues = d.issues || {};
        DETAILS.loaded = true;
        if (STAGE.activeKey) loadStageContent(true);
      }
    } catch (_) {}
  }

  function rawUrl(repo, ref, path) {
    const cleanPath = String(path || "").split("/").map(encodeURIComponent).join("/");
    return `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(ref)}/${cleanPath}`;
  }

  function jsdelivrUrl(repo, ref, path) {
    const cleanPath = String(path || "").split("/").map(encodeURIComponent).join("/");
    // jsDelivr treats dotted refs like @v0.2-candidates as semver tags -> 404; only use jsDelivr for 40-char SHA or main
    if (!(/^[0-9a-f]{40}$/i.test(String(ref || "")) || ref === "main")) {
      return rawUrl(repo, ref, path);
    }
    return `https://cdn.jsdelivr.net/gh/${repo}@${encodeURIComponent(ref)}/${cleanPath}`;
  }

  function ghBlobUrl(repo, ref, path) {
    const cleanPath = String(path || "").split("/").map(encodeURIComponent).join("/");
    return `https://github.com/${repo}/blob/${encodeURIComponent(ref)}/${cleanPath}`;
  }

  async function fetchTextFile(repo, ref, path) {
    const ck = `${repo}@${ref}/${path}`;
    if (FILE_CACHE.has(ck)) return FILE_CACHE.get(ck);
    const urls = [rawUrl(repo, ref, path)];
    if (repo !== REPO) urls.push(rawUrl(REPO, ref, path));
    for (const u of urls) {
      try {
        const r = await fetch(u);
        if (r.ok) {
          const text = await r.text();
          const res = { ok: true, text, url: u };
          FILE_CACHE.set(ck, res);
          return res;
        }
      } catch (_) {}
    }
    const res = { ok: false, text: "", err: "404" };
    FILE_CACHE.set(ck, res);
    return res;
  }

  // Progress-streaming Blob fallback for >20MB videos where jsDelivr returns 403
  async function loadVideoBlobFallback(vidEl, rawU, fbRawU) {
    if (!vidEl || vidEl.dataset.blobTried === "1") return;
    vidEl.dataset.blobTried = "1";
    const statusEl = document.getElementById("stMediaStatus");
    if (statusEl) statusEl.textContent = t("原视频超过 CDN 20MB 限制，正在从 GitHub Raw 缓冲加载...", "Video >20MB — buffering via GitHub Raw...");
    if (BLOB_URL_CACHE.has(rawU)) {
      vidEl.src = BLOB_URL_CACHE.get(rawU);
      if (statusEl) statusEl.textContent = "";
      return;
    }
    const candidates = [rawU, fbRawU].filter(Boolean);
    for (const u of candidates) {
      try {
        const r = await fetch(u);
        if (!r.ok) continue;
        const total = Number(r.headers.get("Content-Length") || 0);
        let blob;
        if (r.body && r.body.getReader && total > 0) {
          const reader = r.body.getReader();
          const chunks = [];
          let loaded = 0;
          let lastPct = -1;
          const totMb = (total / 1048576).toFixed(1);
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            loaded += value.byteLength;
            const pct = Math.min(99, Math.round((loaded / total) * 100));
            if (pct !== lastPct && statusEl) {
              lastPct = pct;
              statusEl.textContent = t(`原视频 ${totMb} MB，正在缓冲 ${pct}%...`, `Buffering ${totMb} MB video (${pct}%)...`);
            }
          }
          const ext = (u.split(".").pop() || "mp4").toLowerCase();
          const mime = ext === "webm" ? "video/webm" : (ext === "mov" ? "video/quicktime" : "video/mp4");
          blob = new Blob(chunks, { type: mime });
        } else {
          const ab = await r.arrayBuffer();
          const ext = (u.split(".").pop() || "mp4").toLowerCase();
          const mime = ext === "webm" ? "video/webm" : (ext === "mov" ? "video/quicktime" : "video/mp4");
          blob = new Blob([ab], { type: mime });
        }
        const blobUrl = URL.createObjectURL(blob);
        BLOB_URL_CACHE.set(rawU, blobUrl);
        if (document.contains(vidEl)) {
          vidEl.src = blobUrl;
          if (statusEl) statusEl.textContent = "";
        }
        return;
      } catch (_) {}
    }
    if (statusEl) statusEl.textContent = t("浏览器无法直连播放该视频（可能为私有/已删 Fork 或非 H.264 编码），请点下方「原文件 ↗」下载查看", "Unable to stream directly (deleted fork or non-H.264 codec); use Raw link below.");
  }

  // ==================== WEBCRYPTO VAULT & PRIVATE GITHUB COMMENTS ====================
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function loadVault() {
    if (COLLAB.vault) return COLLAB.vault;
    try {
      const r = await fetch(`./vault.json?t=${Date.now()}`);
      if (r.ok) COLLAB.vault = await r.json();
    } catch (_) {}
    return COLLAB.vault;
  }

  async function decryptVaultWithPasscode(passcode) {
    const v = await loadVault();
    if (!v || !v.ct) throw new Error(t("未找到加密配置文件 vault.json", "vault.json not found"));
    const enc = new TextEncoder();
    const baseKey = await window.crypto.subtle.importKey("raw", enc.encode(passcode.trim()), "PBKDF2", false, ["deriveKey"]);
    const aesKey = await window.crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: b64ToBytes(v.salt), iterations: Number(v.iter || 150000), hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    const plain = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64ToBytes(v.iv) },
      aesKey,
      b64ToBytes(v.ct)
    );
    return new TextDecoder().decode(plain).trim();
  }

  async function tryAutoUnlock() {
    await loadVault();
    const savedPw = localStorage.getItem("vle_internal_passcode") || "";
    if (!savedPw || !COLLAB.vault) return false;
    try {
      COLLAB.token = await decryptVaultWithPasscode(savedPw);
      COLLAB.unlocked = Boolean(COLLAB.token);
      COLLAB.unlockErr = "";
      if (COLLAB.unlocked) {
        await fetchComments(true);
        startPolling();
      }
      return COLLAB.unlocked;
    } catch (_) {
      COLLAB.unlocked = false;
      return false;
    }
  }

  function startPolling() {
    if (COLLAB.pollTimer) clearInterval(COLLAB.pollTimer);
    COLLAB.pollErrors = 0;
    COLLAB.pollTimer = setInterval(() => {
      if (!COLLAB.unlocked || document.hidden) return;
      if (COLLAB.pollErrors >= 3) {
        clearInterval(COLLAB.pollTimer);
        COLLAB.pollTimer = null;
        return;
      }
      fetchComments(false);
    }, 30000);
  }

  function parseRawComments(rawList) {
    const parsed = [];
    for (const c of rawList || []) {
      const body = String(c.body || "").trim();
      if (!body) continue;
      let obj = null;
      try {
        obj = JSON.parse(body);
      } catch (_) {
        const m = body.match(/```json\s*([\s\S]*?)```/);
        if (m) {
          try { obj = JSON.parse(m[1]); } catch (__) {}
        }
      }
      if (!obj || !obj.target) continue;
      parsed.push({
        id: c.id,
        target: String(obj.target),
        targetTitle: String(obj.targetTitle || ""),
        targetUrl: String(obj.targetUrl || ""),
        author: String(obj.author || "anonymous").replace(/^@+/, ""),
        vote: VOTE_META[obj.vote] ? obj.vote : "note",
        text: String(obj.text || ""),
        ts: c.created_at || obj.ts || new Date().toISOString(),
      });
    }
    parsed.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
    COLLAB.comments = parsed;
    const byT = new Map();
    const latestVotePerUser = new Map();
    for (const item of parsed) {
      if (!byT.has(item.target)) byT.set(item.target, []);
      byT.get(item.target).push(item);
      if (item.targetTitle && !TARGET_REGISTRY.has(item.target)) {
        regTarget(item.target, { title: item.targetTitle, url: item.targetUrl });
      }
      if (item.vote && item.vote !== "note") {
        if (!latestVotePerUser.has(item.target)) latestVotePerUser.set(item.target, new Map());
        latestVotePerUser.get(item.target).set(item.author.toLowerCase(), { user: item.author, vote: item.vote });
      }
    }
    COLLAB.byTarget = byT;
    const vMap = new Map();
    for (const [tKey, uMap] of latestVotePerUser.entries()) {
      const agg = { keep: [], borderline: [], revise: [], drop: [] };
      for (const { user, vote } of uMap.values()) {
        if (agg[vote]) agg[vote].push(user);
      }
      vMap.set(tKey, agg);
    }
    COLLAB.votesByTarget = vMap;
  }

  async function fetchComments(force) {
    if (!COLLAB.unlocked || !COLLAB.vault) return;
    const { repo, issue } = COLLAB.vault;
    const baseUrl = `https://api.github.com/repos/${repo}/issues/${issue}/comments`;
    const headers = {
      Authorization: `Bearer ${COLLAB.token}`,
      Accept: "application/vnd.github+json",
    };
    if (!force && COLLAB.etag) headers["If-None-Match"] = COLLAB.etag;

    try {
      const r1 = await fetch(`${baseUrl}?per_page=100&page=1`, { headers });
      if (r1.status === 304) {
        COLLAB.pollErrors = 0;
        COLLAB.lastSyncAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        return;
      }
      if (r1.status === 401 || r1.status === 403) {
        COLLAB.unlockErr = t("内部凭证已过期或无权限，请联系 @YihDu 更新", "Internal token expired or unauthorized — contact @YihDu");
        COLLAB.unlocked = false;
        if (COLLAB.pollTimer) { clearInterval(COLLAB.pollTimer); COLLAB.pollTimer = null; }
        renderStageCommentsOnly();
        renderFeedDrawer();
        return;
      }
      if (!r1.ok) { COLLAB.pollErrors++; return; }
      COLLAB.pollErrors = 0;
      const newEtag = r1.headers.get("ETag") || "";
      const all = await r1.json();
      if (Array.isArray(all) && all.length === 100) {
        for (let page = 2; page <= 10; page++) {
          const rp = await fetch(`${baseUrl}?per_page=100&page=${page}`, {
            headers: { Authorization: `Bearer ${COLLAB.token}`, Accept: "application/vnd.github+json" },
          });
          if (!rp.ok) break;
          const batch = await rp.json();
          if (!Array.isArray(batch) || !batch.length) break;
          all.push(...batch);
          if (batch.length < 100) break;
        }
      }
      COLLAB.etag = newEtag;
      COLLAB.lastSyncAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      parseRawComments(all);
      refreshAllCollabUI();
    } catch (_) {
      COLLAB.pollErrors++;
    }
  }

  function effectiveAuthorHandle() {
    if (CURRENT_USER && CURRENT_USER !== "all") return CURRENT_USER;
    return (localStorage.getItem("vle_custom_handle") || "").replace(/^@+/, "").trim();
  }

  async function submitPasscodeUnlock(inputId) {
    const inp = document.getElementById(inputId || "stPassInput") || document.getElementById("drwPassInput");
    const pw = inp ? inp.value.trim() : "";
    if (!pw) {
      COLLAB.unlockErr = t("请输入团队内部口令", "Please enter the team passcode");
      renderStage();
      renderFeedDrawer();
      return;
    }
    try {
      const tok = await decryptVaultWithPasscode(pw);
      COLLAB.token = tok;
      COLLAB.unlocked = true;
      COLLAB.unlockErr = "";
      localStorage.setItem("vle_internal_passcode", pw);
      await fetchComments(true);
      startPolling();
      refreshAllCollabUI();
    } catch (_) {
      COLLAB.unlockErr = t("口令不正确，请重新输入", "Incorrect passcode — please try again");
      renderStage();
      renderFeedDrawer();
    }
  }

  async function submitComment(targetKeyOverride) {
    if (!COLLAB.unlocked || COLLAB.posting) return;
    const tKey = targetKeyOverride || STAGE.activeKey;
    if (!tKey) return;
    const authorInp = document.getElementById("stAuthorInput");
    const textInp = document.getElementById("stCommentText");
    const handle = ((authorInp && authorInp.value) || effectiveAuthorHandle() || "").replace(/^@+/, "").trim();
    const text = ((textInp && textInp.value) || "").trim();
    if (!handle) {
      alert(t("请先填写你的 GitHub 用户名（署名）", "Please enter your GitHub handle first"));
      if (authorInp) authorInp.focus();
      return;
    }
    if (!text && COLLAB.selectedVote === "note") {
      alert(t("请输入批注内容，或点选上方投票态度", "Please enter a comment or select a vote option"));
      if (textInp) textInp.focus();
      return;
    }
    localStorage.setItem("vle_custom_handle", handle);
    syncCustomChip();

    const reg = TARGET_REGISTRY.get(tKey) || {};
    const payload = {
      v: 1,
      target: tKey,
      targetTitle: reg.title || tKey,
      targetUrl: reg.url || "",
      author: handle,
      vote: COLLAB.selectedVote || "note",
      text,
      ts: new Date().toISOString(),
    };
    COLLAB.posting = true;
    renderStageCommentsOnly();
    try {
      const { repo, issue } = COLLAB.vault;
      const r = await fetch(`https://api.github.com/repos/${repo}/issues/${issue}/comments`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${COLLAB.token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ body: JSON.stringify(payload) }),
      });
      if (!r.ok) {
        const msg = await r.text();
        alert(t("发送失败：", "Failed to post: ") + r.status + " " + msg.slice(0, 120));
      } else {
        if (textInp) textInp.value = "";
        COLLAB.selectedVote = "note";
        await fetchComments(true);
      }
    } catch (e) {
      alert(t("网络异常，发送失败：", "Network error: ") + String(e));
    } finally {
      COLLAB.posting = false;
      renderStageCommentsOnly();
    }
  }

  async function deleteOwnComment(commentId) {
    if (!COLLAB.unlocked || !commentId) return;
    if (!confirm(t("确认删除这条内部批注？", "Delete this internal comment?"))) return;
    try {
      const { repo } = COLLAB.vault;
      const r = await fetch(`https://api.github.com/repos/${repo}/issues/comments/${commentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${COLLAB.token}`, Accept: "application/vnd.github+json" },
      });
      if (r.ok) await fetchComments(true);
    } catch (_) {}
  }

  function hasConflictVote(targetKey) {
    const v = COLLAB.votesByTarget.get(targetKey);
    if (!v) return false;
    const pos = v.keep.length > 0;
    const neg = v.drop.length > 0 || v.revise.length > 0;
    return pos && neg;
  }

  function matchesTalkFilter(targetKey, filterVal) {
    if (!filterVal) return true;
    const cmts = COLLAB.byTarget.get(targetKey) || [];
    const v = COLLAB.votesByTarget.get(targetKey) || { keep: [], borderline: [], revise: [], drop: [] };
    if (filterVal === "commented") return cmts.length > 0;
    if (filterVal === "conflict") return hasConflictVote(targetKey);
    if (filterVal === "keep") return v.keep.length > 0;
    if (filterVal === "borderline") return v.borderline.length > 0;
    if (filterVal === "revise") return v.revise.length > 0;
    if (filterVal === "drop") return v.drop.length > 0;
    return true;
  }

  // Clean minimalist table cell trigger (no rainbow badge stack or emojis)
  function collabCellHtml(targetKey, title, url, sub) {
    regTarget(targetKey, { title, url, sub });
    const cmts = COLLAB.byTarget.get(targetKey) || [];
    const v = COLLAB.votesByTarget.get(targetKey) || { keep: [], borderline: [], revise: [], drop: [] };
    const summary = [];
    if (v.keep.length) summary.push(`<span class="tag tg-em">${t("留", "K")}${v.keep.length}</span>`);
    if (v.borderline.length) summary.push(`<span class="tag tg-oc">BL${v.borderline.length}</span>`);
    if (v.revise.length) summary.push(`<span class="tag tg-co">${t("改", "F")}${v.revise.length}</span>`);
    if (v.drop.length) summary.push(`<span class="tag tg-vm">${t("删", "D")}${v.drop.length}</span>`);
    const safeKey = escHtml(targetKey).replace(/'/g, "\\'");
    const isCurrent = STAGE.activeKey === targetKey;
    const btnTxt = cmts.length ? `${t("批注", "Notes")} (${cmts.length})` : t("查看", "Open");
    return `<div class="collab-cell" onclick="event.stopPropagation();window.VLECollab.openTarget('${safeKey}')">
      ${summary.join("")}
      <button type="button" class="cbtn ${cmts.length || isCurrent ? "has" : ""}">${btnTxt}</button>
    </div>`;
  }

  function updateFeedHeaderBtn() {
    const btn = document.getElementById("teamFeedBtn");
    if (!btn) return;
    const en = isEn();
    if (!COLLAB.unlocked) {
      btn.textContent = en ? "Internal Notes" : "内部批注";
    } else {
      btn.textContent = en ? `Team Notes (${COLLAB.comments.length})` : `团队批注 (${COLLAB.comments.length})`;
    }
  }

  function isFixPr(p) {
    const L = lbls(p), tl = (p.title || "").toLowerCase();
    return L.includes("task-fix") || tl.startsWith("[fix]") || tl.startsWith("fix(");
  }

  // ==================== UNIFIED CORPUS BUILDER ====================
  function buildUnifiedItems() {
    const items = [];
    const seenKeys = new Set();
    const v01 = STATE.v01_tasks || [];
    const v02Branch = STATE.v02_branch_tasks || [];
    const prs = STATE.prs || [];

    // Open PRs (new, fix, design, infra)
    prs.forEach(p => {
      const c = classifyPR(p);
      const L = lbls(p), m = prMeta(p);
      const fixFlag = isFixPr(p);
      const dk = p.domainKey || inferDomKey(p.taskId, p.title);
      let pool = "open_0_2";
      let poolOrder = 2;
      if (fixFlag) {
        pool = "fix";
        poolOrder = 2.5;
      } else if (c === "design") {
        pool = "design";
        poolOrder = 2.8;
      } else if (c === "infra") {
        pool = "infra";
        poolOrder = 5;
      } else if (p.draft) {
        pool = "draft";
        poolOrder = 3.5;
      } else if (L.includes("v0.2-candidate") || L.includes("ready-to-merge") || m.cnt >= 2) {
        pool = L.includes("v0.2-borderline") ? "v02_bl" : "v02_strong";
        poolOrder = 0;
      } else if (L.includes("waiting-on-author")) {
        pool = "waiting_author";
        poolOrder = 3;
      } else if (m.cnt === 1) {
        pool = "open_1_2";
        poolOrder = 1.5;
      }
      const key = `PR#${p.number}`;
      seenKeys.add(key);
      items.push({
        key,
        kind: "open_pr",
        prClass: fixFlag ? "fix" : c,
        isFix: fixFlag,
        isDesign: L.includes("design-todo"),
        pool,
        poolSub: "open_pr",
        poolOrder,
        prNumber: p.number,
        taskId: p.taskId || "",
        touchedTasks: p.touchedTasks || [],
        title: p.title,
        domainKey: dk,
        capability: p.capability || "",
        modality: p.modality || "",
        sourcePlatform: p.sourcePlatform || "",
        sourceLicense: p.sourceLicense || "",
        facePolicy: p.facePolicy || "",
        author: p.author || "",
        url: ghItemUrl(p, "PR"),
        headRepo: p.headRepo || REPO,
        headSha: p.headRefOid || "",
        aiTier: p.aiTier || "",
        isBorderline: L.includes("v0.2-borderline"),
        approvals: m.cnt,
        pendingReviewers: m.req,
        assignedTo: [...new Set([...m.req, ...((p.assignees || []).map(a => a && a.login).filter(Boolean))])],
        reviewers: [...m.appr, ...m.req],
        labels: L,
        raw: p,
      });
    });

    // v0.2-candidates branch tasks (14)
    v02Branch.forEach(b => {
      const dk = b.domainKey || inferDomKey(b.task_id, "");
      const key = b.prNumber ? `PR#${b.prNumber}` : `TASK:${b.task_id}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      items.push({
        key,
        kind: "v02_branch",
        prClass: "new",
        pool: b.tier === "borderline" ? "v02_bl" : "v02_strong",
        poolSub: "branch",
        poolOrder: 1,
        prNumber: b.prNumber,
        taskId: b.task_id,
        title: `${b.task_id}${b.prNumber ? ` (#${b.prNumber})` : ""}`,
        domainKey: dk,
        capability: b.capability || "",
        modality: b.modality || "",
        sourcePlatform: b.sourcePlatform || "",
        sourceLicense: b.sourceLicense || "",
        author: b.author || "",
        url: b.prUrl || b.treeUrl,
        treeUrl: b.treeUrl,
        headRepo: REPO,
        headSha: STATE.staging_branch || "v0.2-candidates",
        aiTier: "",
        watchNote: b.watchNote || "",
        raw: b,
      });
    });

    // v0.1 122 corpus tasks
    v01.forEach(t => {
      const dk = t.domainKey || inferDomKey(t.task_id, "");
      const key = `TASK:${t.task_id}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      const isHighRisk = Boolean(
        t.isHighRisk !== undefined
          ? t.isHighRisk
          : (t.activeInV02 !== false && t.riskTier && t.riskTier !== "retired")
      );
      items.push({
        key,
        kind: "v01_task",
        prClass: "v01",
        pool: t.activeInV02 === false ? "v01_retired" : "v01",
        poolOrder: 4,
        taskId: t.task_id,
        title: t.task_id,
        domainKey: dk,
        capability: t.capability || "",
        modality: t.modality || "",
        sourcePlatform: t.sourcePlatform || "",
        author: t.auditor || "",
        assignedTo: isHighRisk ? ["bijiaxihh"] : (t.auditor ? [t.auditor] : []),
        url: `https://github.com/${REPO}/tree/main/tasks/${t.task_id}`,
        headRepo: REPO,
        headSha: "main",
        aiTier: "",
        isHighRisk,
        riskTier: t.riskTier || "",
        riskNote: t.riskNote || "",
        linkedIssues: t.linked_issues || [],
        targetedIssues: t.targeted_issues || [],
        openFixPrs: t.open_fix_prs || [],
        mergedFixPrs: t.merged_fix_prs || [],
        raw: t,
      });
    });

    return items;
  }

  function findItemByKey(key) {
    if (!key) return null;
    const all = buildUnifiedItems();
    const hit = all.find(x => x.key === key);
    if (hit) return hit;
    // Also check open issues
    if (key.startsWith("ISS#")) {
      const num = Number(key.slice(4));
      const iss = (STATE.issues || []).find(i => i.number === num);
      if (iss) {
        const firstTid = (iss.mentionedTasks && iss.mentionedTasks[0]) || "";
        return {
          key,
          kind: "issue",
          pool: lbls(iss).includes("task-fix") ? "fix" : "design",
          taskId: firstTid,
          domainKey: inferDomKey(firstTid, iss.title),
          title: iss.title,
          author: iss.author || "",
          assignedTo: (iss.assignees || []).map(a => a && a.login).filter(Boolean),
          url: ghItemUrl(iss, "Issue"),
          labels: lbls(iss),
          raw: iss,
        };
      }
    }
    if (key.startsWith("DOM:")) {
      const dk = key.slice(4);
      const d = DOM_MAP[dk];
      if (d) {
        return {
          key,
          kind: "domain",
          domainKey: dk,
          title: `${d.code} ${isEn() ? d.en : d.zh}`,
          url: "",
        };
      }
    }
    return null;
  }

  const TEAM_ROSTER = [
    "bijiaxihh", "joeyyhu", "Qiming-Zhu", "hongxing-pan", "lijm48", "rosierao",
    "WangRongsheng", "satsuki2486441738", "haideraltahan", "hxwxss", "tongxuluo", "YihDu",
  ];

  function matchesReviewer(item, revFilter) {
    if (!revFilter) return true;
    const assigned = (item.assignedTo || []).map(u => String(u).toLowerCase());
    if (revFilter === "__unassigned__") return assigned.length === 0;
    return assigned.includes(revFilter.toLowerCase());
  }

  function buildIssueStageItem(iss) {
    const firstTid = (iss.mentionedTasks && iss.mentionedTasks[0]) || "";
    const isFixIss = lbls(iss).includes("task-fix");
    return {
      key: `ISS#${iss.number}`,
      kind: "issue",
      prClass: isFixIss ? "fix" : "design",
      pool: isFixIss ? "fix" : "design",
      taskId: firstTid,
      domainKey: inferDomKey(firstTid, iss.title),
      title: iss.title,
      author: iss.author || "",
      url: ghItemUrl(iss, "Issue"),
      assignedTo: (iss.assignees || []).map(a => a && a.login).filter(Boolean),
      labels: lbls(iss),
      raw: iss,
    };
  }

  function getOpenAssignedUniverse() {
    const all = buildUnifiedItems();
    const openPrs = all.filter(x => x.kind === "open_pr" && !x.raw.draft);
    const openIssues = (STATE.issues || []).map(buildIssueStageItem);
    return [...openPrs, ...openIssues];
  }

  function getPlaylistItems() {
    const all = buildUnifiedItems();
    let list = [];
    if (STAGE.playlist === "assigned") {
      list = getOpenAssignedUniverse();
      list.sort((a, b) => {
        if (a.kind === "open_pr" && b.kind === "open_pr") return comparePrPriority(a.raw, b.raw);
        if (a.kind === "open_pr") return -1;
        if (b.kind === "open_pr") return 1;
        return (b.raw.number || 0) - (a.raw.number || 0);
      });
    } else if (STAGE.playlist === "v02") {
      list = all.filter(x => x.pool === "v02_strong" || x.pool === "v02_bl");
    } else if (STAGE.playlist === "in_review") {
      list = all.filter(x => x.pool === "open_1_2" || x.pool === "open_0_2");
      list.sort((a, b) => comparePrPriority(a.raw, b.raw));
    } else if (STAGE.playlist === "all_new") {
      list = all.filter(x => x.prClass === "new" && x.kind === "open_pr" && !x.raw.draft);
      list.sort((a, b) => comparePrPriority(a.raw, b.raw));
    } else if (STAGE.playlist === "v01_risk") {
      list = all.filter(x => x.kind === "v01_task" && x.isHighRisk);
    } else if (STAGE.playlist === "v01_all") {
      list = all.filter(x => x.kind === "v01_task");
    } else if (STAGE.playlist === "fix") {
      const fixPrs = all.filter(x => x.kind === "open_pr" && x.isFix)
        .sort((a, b) => (Number(Boolean(a.raw.draft)) - Number(Boolean(b.raw.draft))) || ((b.prNumber || 0) - (a.prNumber || 0)));
      const fixIssues = (STATE.issues || [])
        .filter(i => lbls(i).includes("task-fix"))
        .map(buildIssueStageItem)
        .sort((a, b) => (b.raw.number || 0) - (a.raw.number || 0));
      list = [...fixPrs, ...fixIssues];
    } else if (STAGE.playlist === "design") {
      const desPrs = all.filter(x => x.kind === "open_pr" && x.isDesign);
      const desIssues = (STATE.issues || []).filter(i => lbls(i).includes("design-todo")).map(buildIssueStageItem);
      list = [...desPrs, ...desIssues];
    } else if (STAGE.playlist === "commented") {
      list = all.filter(x => (COLLAB.byTarget.get(x.key) || []).length > 0);
    } else {
      list = all;
    }

    if (STAGE.domain) {
      list = list.filter(x => x.domainKey === STAGE.domain);
    }
    if (STAGE.reviewer) {
      list = list.filter(x => matchesReviewer(x, STAGE.reviewer));
    }
    return list;
  }

  function getDetailRecord(item) {
    if (!item) return {};
    if (item.kind === "open_pr" && item.prNumber) {
      return DETAILS.prs[String(item.prNumber)] || {};
    }
    if (item.kind === "v02_branch" && item.taskId) {
      return DETAILS.v02[item.taskId] || {};
    }
    if (item.kind === "v01_task" && item.taskId) {
      return DETAILS.v01[item.taskId] || {};
    }
    if (item.kind === "issue" && item.raw && item.raw.number) {
      return DETAILS.issues[String(item.raw.number)] || {};
    }
    return {};
  }

  // ==================== BIG-STAGE ASYNC CONTENT LOADER ====================
  async function loadStageContent(forceReload) {
    const item = findItemByKey(STAGE.activeKey);
    if (!item) return;
    const seq = ++STAGE.loadingSeq;

    const det = getDetailRecord(item);
    const prRepo = det.headRepo || item.headRepo || REPO;
    const prRef = det.headSha || item.headSha || (item.kind === "v02_branch" ? (STATE.staging_branch || "v0.2-candidates") : "main");

    // Resolve Fix PR / Issue baseTasks (original tasks from v0.2-candidates or main)
    const baseTasks = Array.isArray(det.baseTasks) ? det.baseTasks : [];
    const safeBtIdx = baseTasks.length ? Math.min(STAGE.baseTaskIdx, baseTasks.length - 1) : 0;
    const activeBase = baseTasks[safeBtIdx] || null;

    const changedSet = new Set(Array.isArray(det.prChangedFiles) ? det.prChangedFiles : []);
    const largeSet = new Set([
      ...((det.largeFiles) || []),
      ...((activeBase && activeBase.largeFiles) || []),
    ]);

    // Build unified file map: path -> { path, repo, ref, modified, baseRepo, baseRef, isLarge }
    const fileMap = new Map();
    if (activeBase && Array.isArray(activeBase.files)) {
      for (const fp of activeBase.files) {
        if (!fp) continue;
        const isMod = item.kind === "open_pr" && changedSet.has(fp);
        fileMap.set(fp, {
          path: fp,
          repo: isMod ? prRepo : REPO,
          ref: isMod ? prRef : activeBase.ref,
          modified: isMod,
          baseRepo: REPO,
          baseRef: activeBase.ref,
          isLarge: largeSet.has(fp),
        });
      }
      // Also include any PR-modified files (including new files added by the Fix PR or files on other tasks)
      if (item.kind === "open_pr") {
        const prFiles = Array.isArray(det.files) ? det.files : [];
        for (const fp of prFiles) {
          if (!fp) continue;
          const belongsToActive = fp.startsWith(`tasks/${activeBase.taskId}/`);
          const belongsToAnyTask = fp.startsWith("tasks/");
          if (belongsToActive || !belongsToAnyTask) {
            const prev = fileMap.get(fp);
            fileMap.set(fp, {
              path: fp,
              repo: prRepo,
              ref: prRef,
              modified: true,
              baseRepo: prev ? prev.baseRepo : REPO,
              baseRef: prev ? prev.baseRef : activeBase.ref,
              isLarge: largeSet.has(fp),
            });
          }
        }
      }
    } else {
      let files = Array.isArray(det.files) && det.files.length ? [...det.files] : (EXTRA_FILES_CACHE.get(item.key) || []);
      if (!files.length && item.taskId) {
        files = [
          `tasks/${item.taskId}/instruction.md`,
          `tasks/${item.taskId}/task.toml`,
          `tasks/${item.taskId}/solution/solve.sh`,
          `tasks/${item.taskId}/tests/evaluate.py`,
          `tasks/${item.taskId}/tests/gt.json`,
          `tasks/${item.taskId}/tests/test.sh`,
        ];
      }
      for (const fp of files) {
        if (!fp) continue;
        fileMap.set(fp, {
          path: fp,
          repo: prRepo,
          ref: prRef,
          modified: false,
          baseRepo: "",
          baseRef: "",
          isLarge: largeSet.has(fp),
        });
      }
    }

    const activeTid = (activeBase && activeBase.taskId) || item.taskId || "";
    const fileEntries = [...fileMap.values()].sort((a, b) => a.path.localeCompare(b.path));
    const sortedFiles = fileEntries.map(e => e.path);

    // Categorize files
    const media = [];
    let instrEnt = null;
    let tomlEnt = null;
    let provEnt = null;
    const gtEnts = [];
    const solveEnts = [];
    const evalEnts = [];

    for (const ent of fileEntries) {
      const p = ent.path;
      const low = p.toLowerCase();
      const base = low.split("/").pop() || "";
      const inAssets = low.includes("/environment/assets/");
      const inAuthoring = low.includes("/authoring/") || low.includes("/tests/");
      const unsupported = UNSUPPORTED_MEDIA_RE.test(low);
      const shortRel = p.replace(/^tasks\/[^/]+\//, "");
      const dispName = inAuthoring ? `[authoring] ${base}` : (inAssets ? shortRel.replace(/^environment\/assets\//, "") : shortRel);
      const tier = inAssets ? (unsupported ? 1 : 0) : (inAuthoring ? 3 : 2);

      if (VIDEO_RE.test(low)) {
        media.push({ ...ent, type: "video", name: base, dispName, tier, unsupported });
      } else if (AUDIO_RE.test(low)) {
        media.push({ ...ent, type: "audio", name: base, dispName, tier, unsupported });
      } else if (IMAGE_RE.test(low)) {
        media.push({ ...ent, type: "image", name: base, dispName, tier, unsupported });
      } else if (base === "instruction.md") {
        instrEnt = ent;
      } else if (base === "task.toml") {
        tomlEnt = ent;
      } else if (base === "provenance.md" || base === "notice") {
        if (!provEnt || base === "provenance.md") provEnt = ent;
      } else if (low.includes("/solution/") || base === "solve.sh") {
        solveEnts.push(ent);
      } else if (
        low.includes("/tests/") &&
        (base.includes("gt") || base.includes("ground_truth") || base.includes("expected") || base.includes("answer") || /\.(json|csv|tsv|txt|yaml|yml)$/i.test(base))
      ) {
        gtEnts.push(ent);
      } else if (low.includes("/tests/") && /\.(py|sh)$/i.test(base)) {
        evalEnts.push(ent);
      }
    }

    // Priority: environment/assets/ playable FIRST -> env/assets unsupported -> other task media -> authoring/tests helper images LAST!
    const typeOrd = { video: 0, audio: 1, image: 2 };
    media.sort((a, b) => (a.tier - b.tier) || (typeOrd[a.type] - typeOrd[b.type]) || a.path.localeCompare(b.path));

    // Guarantee canonical spec/answer paths are probed when activeTid is known
    const defRepo = activeBase ? REPO : prRepo;
    const defRef = activeBase ? activeBase.ref : prRef;
    const mkFallback = fp => ({ path: fp, repo: defRepo, ref: defRef, modified: false, baseRepo: "", baseRef: "", isLarge: false });
    if (activeTid) {
      const baseP = `tasks/${activeTid}/`;
      if (!instrEnt) instrEnt = mkFallback(`${baseP}instruction.md`);
      if (!tomlEnt) tomlEnt = mkFallback(`${baseP}task.toml`);
      if (!solveEnts.length) solveEnts.push(mkFallback(`${baseP}solution/solve.sh`));
      if (!evalEnts.length) evalEnts.push(mkFallback(`${baseP}tests/evaluate.py`), mkFallback(`${baseP}tests/test.sh`));
      if (!gtEnts.length) gtEnts.push(mkFallback(`${baseP}tests/gt.json`), mkFallback(`${baseP}tests/expected.json`));
    }

    const loadKeySig = `${item.key}@${prRef}@bt=${activeTid}`;
    if (!forceReload && STAGE.loadedData && STAGE.loadedData.sig === loadKeySig && STAGE.loadedData.files.length === sortedFiles.length) {
      return;
    }

    STAGE.loadedData = {
      sig: loadKeySig,
      key: item.key,
      repo: defRepo,
      ref: defRef,
      prRepo,
      prRef,
      activeTid,
      activeBase,
      baseTasks,
      prChangedFiles: Array.isArray(det.prChangedFiles) ? det.prChangedFiles : [],
      fileMap,
      files: sortedFiles,
      media,
      loading: true,
      docs: { instruction: null, gt: [], solve: [], eval: [], toml: null, provenance: null, custom: null },
    };
    if (STAGE.assetIdx >= media.length) STAGE.assetIdx = 0;
    renderStage();

    // Fetch core text specs in parallel from raw.githubusercontent.com (ZERO GitHub API rate limit!)
    const fetchList = [];
    const queueFetch = (k, ent) => {
      if (!ent) return;
      fetchList.push(fetchTextFile(ent.repo, ent.ref, ent.path).then(r => ({ k, ent, r })));
    };
    queueFetch("instruction", instrEnt);
    queueFetch("toml", tomlEnt);
    queueFetch("provenance", provEnt);
    gtEnts.slice(0, 4).forEach(e => queueFetch("gt", e));
    solveEnts.slice(0, 3).forEach(e => queueFetch("solve", e));
    evalEnts.slice(0, 3).forEach(e => queueFetch("eval", e));

    const results = await Promise.all(fetchList);
    if (seq !== STAGE.loadingSeq) return; // user switched items

    const docs = { instruction: null, gt: [], solve: [], eval: [], toml: null, provenance: null, custom: null };
    for (const { k, ent, r } of results) {
      if (!r.ok) continue;
      const entry = { path: ent.path, text: r.text, repo: ent.repo, ref: ent.ref, modified: ent.modified, baseRepo: ent.baseRepo, baseRef: ent.baseRef };
      if (k === "instruction" || k === "toml" || k === "provenance") {
        docs[k] = entry;
      } else {
        docs[k].push(entry);
      }
    }
    STAGE.loadedData = { ...STAGE.loadedData, loading: false, docs };

    // Auto-select sensible default tab if instruction.md doesn't exist
    if (!docs.instruction && STAGE.docTab === "instruction") {
      if (det.body) STAGE.docTab = "prbody";
      else if (docs.gt.length) STAGE.docTab = "gt";
      else if (docs.eval.length) STAGE.docTab = "eval";
    }
    renderStageDocPaneOnly();
  }

  function prettyFormatCode(path, text) {
    if (!text) return "";
    if (/\.json$/i.test(path)) {
      try {
        return JSON.stringify(JSON.parse(text), null, 2);
      } catch (_) {}
    }
    return text;
  }

  // ==================== BIG-STAGE PLAYER RENDERER ====================
  function ensureActiveStageItem() {
    const list = getPlaylistItems();
    if (!STAGE.activeKey || !findItemByKey(STAGE.activeKey)) {
      if (list.length) {
        STAGE.activeKey = list[0].key;
      } else {
        const all = buildUnifiedItems();
        if (all.length) STAGE.activeKey = all[0].key;
      }
    }
    return list;
  }

  function renderFileHeaderHtml(f, ld) {
    const en = isEn();
    const fRepo = f.repo || (ld && ld.repo) || REPO;
    const fRef = f.ref || (ld && ld.ref) || "main";
    const modTag = f.modified ? ` <span class="tag tg-oc">${en ? "Modified in PR" : "本 PR 修改"}</span>` : "";
    const origLink = f.modified && f.baseRepo && f.baseRef
      ? `<a class="tlink" style="color:var(--muted)" target="_blank" rel="noopener" href="${ghBlobUrl(f.baseRepo, f.baseRef, f.path)}">${en ? "Original ↗" : "原题版 ↗"}</a>`
      : "";
    return `<div class="st-file-hd">
      <span>${escHtml(f.path)}${modTag}</span>
      <span style="display:inline-flex;gap:10px">${origLink}<a class="tlink" target="_blank" rel="noopener" href="${ghBlobUrl(fRepo, fRef, f.path)}">GitHub ↗</a></span>
    </div>`;
  }

  function renderStageDocPaneHtml(item, det, ld) {
    const en = isEn();
    const docs = (ld && ld.docs) || { instruction: null, gt: [], solve: [], eval: [], toml: null, provenance: null, custom: null };
    const bodyTabLbl = item.kind === "issue" ? (en ? "Issue Body" : "Issue 描述") : (en ? "PR Description" : "PR 描述");

    const tabBtns = [
      ["instruction", en ? "Prompt" : "题目", Boolean(docs.instruction)],
      ["gt",          en ? `Ground Truth (${docs.gt.length})` : `标准答案 (${docs.gt.length})`, docs.gt.length > 0],
      ["solve",       en ? `Solution (${docs.solve.length})` : `参考解法 (${docs.solve.length})`, docs.solve.length > 0],
      ["eval",        en ? `Evaluator (${docs.eval.length})` : `评测脚本 (${docs.eval.length})`, docs.eval.length > 0],
      ["meta",        en ? "Config & Files" : "配置与文件", Boolean(docs.toml || (ld && ld.files.length))],
      ["prbody",      bodyTabLbl, Boolean(det.body)],
    ];

    let contentHtml = "";
    if (ld && ld.loading && STAGE.docTab !== "prbody") {
      contentHtml = `<div style="padding:26px;text-align:center;color:var(--muted)">${t("正在从 GitHub 直读题目与答案文件...", "Loading task prompt & ground-truth files from GitHub...")}</div>`;
    } else if (STAGE.docTab === "instruction") {
      contentHtml = docs.instruction
        ? `${docs.instruction.modified ? renderFileHeaderHtml(docs.instruction, ld) : ""}<div class="st-md">${renderSimpleMd(docs.instruction.text)}</div>`
        : `<div class="st-empty">${t("该条目未包含 instruction.md（可切换查看「PR/Issue 描述」或「配置与文件」）", "No instruction.md found — switch to Description or Config & Files.")}</div>`;
    } else if (STAGE.docTab === "gt") {
      contentHtml = docs.gt.length
        ? docs.gt.map(f => `${renderFileHeaderHtml(f, ld)}<pre class="st-code">${escHtml(prettyFormatCode(f.path, f.text).slice(0, 24000))}</pre>`).join("")
        : `<div class="st-empty">${t("tests/ 目录下未发现独立 gt/expected 数据文件，请查看「评测脚本」或「参考解法」确认真值位置", "No standalone gt/expected file in tests/ — inspect Evaluator or Solution tab.")}</div>`;
    } else if (STAGE.docTab === "solve") {
      contentHtml = docs.solve.length
        ? docs.solve.map(f => `${renderFileHeaderHtml(f, ld)}<pre class="st-code">${escHtml(f.text.slice(0, 24000))}</pre>`).join("")
        : `<div class="st-empty">${t("未发现 solution/solve.sh", "No solution/solve.sh found.")}</div>`;
    } else if (STAGE.docTab === "eval") {
      contentHtml = docs.eval.length
        ? docs.eval.map(f => `${renderFileHeaderHtml(f, ld)}<pre class="st-code">${escHtml(f.text.slice(0, 28000))}</pre>`).join("")
        : `<div class="st-empty">${t("未发现 tests/*.py 或 tests/*.sh 评测脚本", "No evaluator script found in tests/.")}</div>`;
    } else if (STAGE.docTab === "prbody") {
      contentHtml = det.body
        ? `<div class="st-md">${renderSimpleMd(det.body)}</div>`
        : `<div class="st-empty">${t("该条目暂无正文（v0.1 存量题请查看题目 Prompt / task.toml）", "No description body for this item.")}</div>`;
    } else if (STAGE.docTab === "file" && docs.custom) {
      contentHtml = `${renderFileHeaderHtml(docs.custom, ld)}<pre class="st-code">${escHtml(prettyFormatCode(docs.custom.path, docs.custom.text).slice(0, 28000))}</pre>`;
    } else {
      // meta & all files
      const parts = [];
      if (docs.toml) {
        parts.push(`${renderFileHeaderHtml(docs.toml, ld)}<pre class="st-code">${escHtml(docs.toml.text)}</pre>`);
      }
      if (docs.provenance) {
        parts.push(`${renderFileHeaderHtml(docs.provenance, ld)}<div class="st-md">${renderSimpleMd(docs.provenance.text)}</div>`);
      }
      if (ld && ld.files.length) {
        parts.push(`<div class="st-file-hd"><span>${en ? `All Files (${ld.files.length})` : `全部文件 (${ld.files.length})`} — ${en ? "click any text/code file to preview" : "点击文本/代码文件可就地预览"}</span></div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;padding:6px 0">
            ${ld.files.map(fp => {
              const ent = ld.fileMap && ld.fileMap.get(fp);
              const fRepo = (ent && ent.repo) || ld.repo;
              const fRef = (ent && ent.ref) || ld.ref;
              const isMod = Boolean(ent && ent.modified);
              const short = fp.replace(/^tasks\/[^/]+\//, "");
              const isMedia = VIDEO_RE.test(fp) || AUDIO_RE.test(fp) || IMAGE_RE.test(fp);
              const safeP = escHtml(fp).replace(/'/g, "\\'");
              const modStyle = isMod ? "border-color:var(--oc);background:var(--oc-bg);color:var(--oc)" : "";
              return isMedia
                ? `<a class="pr-chip" style="${modStyle}" target="_blank" rel="noopener" href="${ghBlobUrl(fRepo, fRef, fp)}">${isMod ? "✎ " : ""}${escHtml(short)} ↗</a>`
                : `<button type="button" class="pr-chip" style="cursor:pointer;${modStyle}" onclick="window.VLECollab.previewFile('${safeP}')">${isMod ? "✎ " : ""}${escHtml(short)}</button>`;
            }).join("")}
          </div>`);
      }
      contentHtml = parts.join("") || `<div class="st-empty">${t("暂无配置文件列表", "No file metadata available.")}</div>`;
    }

    return `
      <div class="utabs">
        ${tabBtns.map(([k, lbl, has]) => `
          <button type="button" class="utab ${STAGE.docTab === k ? "active" : ""}${has ? "" : " dim"}" onclick="window.VLECollab.setStageDocTab('${k}')">${lbl}</button>
        `).join("")}
        ${STAGE.docTab === "file" && STAGE.customFilePath ? `<button type="button" class="utab active">${escHtml(STAGE.customFilePath.split("/").pop())}</button>` : ""}
      </div>
      <div class="st-docbox">${contentHtml}</div>`;
  }

  function renderStageDocPaneOnly() {
    const box = document.getElementById("stDocPaneRoot");
    if (!box) return;
    const item = findItemByKey(STAGE.activeKey);
    if (!item) return;
    const det = getDetailRecord(item);
    box.innerHTML = renderStageDocPaneHtml(item, det, STAGE.loadedData);
  }

  function renderStageCommentsHtml(item) {
    const en = isEn();
    const key = item.key;
    const list = COLLAB.byTarget.get(key) || [];
    const votes = COLLAB.votesByTarget.get(key) || { keep: [], borderline: [], revise: [], drop: [] };
    const curHandle = effectiveAuthorHandle();

    const votePills = ["keep", "borderline", "revise", "drop"].map(k => {
      const arr = votes[k] || [];
      if (!arr.length) return "";
      const vm = VOTE_META[k];
      return `<span class="tag ${vm.cls}" title="${escHtml(arr.map(u => "@" + u).join(", "))}">${en ? vm.en : vm.zh} ${arr.length}</span>`;
    }).filter(Boolean).join(" ");

    if (!COLLAB.unlocked) {
      return `
        <div style="padding:14px 0">
          <div style="font-size:13px;color:var(--ink2);margin-bottom:10px">
            ${en ? "Enter the team passcode once to view and post private internal notes (invisible to PR authors)." : "输入一次团队口令解锁内部批注与投票（外部作者不可见）。"}
          </div>
          <div style="display:flex;gap:8px">
            <input id="stPassInput" type="password" placeholder="${en ? "Team passcode..." : "输入团队口令..."}" style="flex:1" onkeydown="if(event.key==='Enter')window.VLECollab.submitPasscode('stPassInput')" />
            <button type="button" class="btn btn-dark" onclick="window.VLECollab.submitPasscode('stPassInput')">${en ? "Unlock" : "解锁"}</button>
          </div>
          ${COLLAB.unlockErr ? `<div style="color:var(--vm);margin-top:6px;font-size:12.5px">${escHtml(COLLAB.unlockErr)}</div>` : ""}
        </div>`;
    }

    return `
      <div>
        ${votePills ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">${votePills}</div>` : ""}
        <div>
          ${list.map(c => {
            const vm = VOTE_META[c.vote] || VOTE_META.note;
            const canDel = curHandle && curHandle.toLowerCase() === c.author.toLowerCase();
            return `<div class="st-cmt-item">
              <div class="st-cmt-hd">
                <span>${ghUserLink(c.author, true)} <span class="tag ${vm.cls}">${en ? vm.en : vm.zh}</span></span>
                <span style="display:inline-flex;align-items:center;gap:8px;color:var(--muted);font-size:11.5px">
                  ${fmtTimeShort(c.ts)}
                  ${canDel ? `<button type="button" class="link-del" onclick="window.VLECollab.deleteComment(${c.id})">${en ? "Delete" : "删除"}</button>` : ""}
                </span>
              </div>
              ${c.text ? `<div class="st-cmt-txt">${escHtml(c.text)}</div>` : ""}
            </div>`;
          }).join("") || `<div class="st-empty">${en ? "No internal notes yet." : "暂无内部批注，在下方直接投票或留言。"}</div>`}
        </div>
      </div>`;
  }

  function renderStageComposerHtml(item) {
    const en = isEn();
    if (!COLLAB.unlocked) return "";
    const curHandle = effectiveAuthorHandle();
    return `
      <div class="st-compose">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            ${Object.entries(VOTE_META).map(([k, vm]) => `
              <button type="button" class="fchip ${COLLAB.selectedVote === k ? "active" : ""}" onclick="window.VLECollab.setVote('${k}')">${en ? vm.en : vm.zh}</button>
            `).join("")}
          </div>
          <span style="font-size:12px;color:var(--muted)">
            ${curHandle ? `@${escHtml(curHandle)}` : t("未署名", "No handle")}
            <button type="button" class="link-del" style="margin-left:4px;color:var(--ink2)" onclick="window.VLECollab.promptCustomUser()">${t("修改", "Edit")}</button>
          </span>
        </div>
        <div style="display:flex;gap:8px;align-items:flex-end">
          <textarea id="stCommentText" rows="2" placeholder="${en ? "Write private internal note (Cmd/Ctrl+Enter)..." : "写内部批注（仅团队可见，Cmd/Ctrl+Enter 发送）..."}" onkeydown="if((event.metaKey||event.ctrlKey)&&event.key==='Enter')window.VLECollab.submitComment()"></textarea>
          <button type="button" class="btn btn-dark" style="height:36px;white-space:nowrap" ${COLLAB.posting ? "disabled" : ""} onclick="window.VLECollab.submitComment()">${COLLAB.posting ? "..." : (en ? "Post" : "发送")}</button>
        </div>
      </div>`;
  }

  function renderStageCommentsOnly() {
    const item = findItemByKey(STAGE.activeKey);
    if (!item) return;
    const pane = document.getElementById("stNotesPane");
    if (pane) pane.innerHTML = renderStageCommentsHtml(item);
    const comp = document.getElementById("stComposerRoot");
    if (comp) comp.innerHTML = renderStageComposerHtml(item);
    const tabCnt = document.getElementById("stNotesTabCnt");
    if (tabCnt) tabCnt.textContent = String((COLLAB.byTarget.get(item.key) || []).length);
  }

  function renderStage() {
    const root = document.getElementById("stageRoot");
    if (!root) return;
    const en = isEn();
    const list = ensureActiveStageItem();
    const item = findItemByKey(STAGE.activeKey);
    const curIdx = item ? list.findIndex(x => x.key === item.key) : -1;

    const det = getDetailRecord(item);
    const ld = STAGE.loadedData && item && STAGE.loadedData.key === item.key ? STAGE.loadedData : null;
    const media = (ld && ld.media) || [];
    const safeAssetIdx = media.length ? Math.min(STAGE.assetIdx, media.length - 1) : 0;
    const activeAsset = media[safeAssetIdx] || null;

    // Count assigned items per team member across all open PRs & Issues
    const assignedUni = getOpenAssignedUniverse();
    const revCounts = {};
    let unassignedCnt = 0;
    assignedUni.forEach(x => {
      const arr = x.assignedTo || [];
      if (!arr.length) unassignedCnt++;
      arr.forEach(u => {
        const k = String(u).toLowerCase();
        revCounts[k] = (revCounts[k] || 0) + 1;
      });
    });
    const extraRevs = [...new Set(assignedUni.flatMap(x => x.assignedTo || []))]
      .filter(u => !TEAM_ROSTER.some(t => t.toLowerCase() === u.toLowerCase()));
    const allRevOptions = [...TEAM_ROSTER, ...extraRevs];

    // Playlist chips counts
    const allU = buildUnifiedItems();
    const fixPrCnt = allU.filter(x => x.kind === "open_pr" && x.isFix).length;
    const fixIssCnt = (STATE.issues || []).filter(i => lbls(i).includes("task-fix")).length;
    const plCounts = {
      assigned: STAGE.reviewer ? assignedUni.filter(x => matchesReviewer(x, STAGE.reviewer)).length : assignedUni.length,
      v02: allU.filter(x => x.pool === "v02_strong" || x.pool === "v02_bl").length,
      in_review: allU.filter(x => x.pool === "open_1_2" || x.pool === "open_0_2").length,
      all_new: allU.filter(x => x.prClass === "new" && x.kind === "open_pr" && !x.raw.draft).length,
      v01_risk: allU.filter(x => x.kind === "v01_task" && x.isHighRisk).length,
      v01_all: allU.filter(x => x.kind === "v01_task").length,
      fix: fixPrCnt + fixIssCnt,
      commented: allU.filter(x => (COLLAB.byTarget.get(x.key) || []).length > 0).length,
    };

    const playlistChips = [
      ["assigned",  STAGE.reviewer && STAGE.reviewer !== "__unassigned__" ? `@${STAGE.reviewer} (${plCounts.assigned})` : (en ? `By Assignee (${plCounts.assigned})` : `全部待办 (${plCounts.assigned})`)],
      ["v02",       en ? `v0.2 Pool (${plCounts.v02})` : `v0.2 候选池 (${plCounts.v02})`],
      ["in_review", en ? `In Review (${plCounts.in_review})` : `在审新题 (${plCounts.in_review})`],
      ["all_new",   en ? `All New PRs (${plCounts.all_new})` : `全部新题 (${plCounts.all_new})`],
      ["fix",       en ? `Fixes & Fix Issues (${plCounts.fix})` : `老题修 Bug & Issue (${plCounts.fix})`],
      ["v01_risk",  en ? `v0.1 Unresolved Risk (${plCounts.v01_risk})` : `v0.1 未解高危 (${plCounts.v01_risk})`],
      ["v01_all",   en ? `v0.1 All (${plCounts.v01_all})` : `v0.1 全部 (${plCounts.v01_all})`],
      ["commented", en ? `Discussed (${plCounts.commented})` : `已有批注 (${plCounts.commented})`],
    ];

    let stageMainHtml = "";
    if (!item) {
      stageMainHtml = `<div class="st-empty">${t("当前筛选下暂无可播放条目", "No items match the current playlist filter.")}</div>`;
    } else {
      regTarget(item.key, { title: item.title, url: item.url });

      // Build Media Player HTML (handles per-file origin, >20MB progress fallback, .avi/.mkv/.tiff notice, build-time-fetch notice)
      let mediaHtml = "";
      let autoLargeFallback = null;
      if (activeAsset && ld) {
        const aRepo = activeAsset.repo || ld.repo;
        const aRef = activeAsset.ref || ld.ref;
        const jUrl = jsdelivrUrl(aRepo, aRef, activeAsset.path);
        const rUrl = rawUrl(aRepo, aRef, activeAsset.path);
        const fbUrl = aRepo !== REPO ? rawUrl(REPO, aRef, activeAsset.path) : "";
        const gUrl = ghBlobUrl(aRepo, aRef, activeAsset.path);
        const escR = escHtml(rUrl).replace(/'/g, "\\'");
        const escFb = escHtml(fbUrl).replace(/'/g, "\\'");

        let viewerEl = "";
        if (activeAsset.unsupported) {
          const extUp = (activeAsset.name.split(".").pop() || "").toUpperCase();
          viewerEl = `
            <div style="padding:36px 24px;text-align:center;color:#d6d3cd;max-width:520px">
              <div style="font-family:var(--mono);font-size:13px;color:#fbbf24;margin-bottom:8px">.${escHtml(extUp)} ${en ? "Format Not Natively Playable in Browser" : "格式浏览器无法原生解码"}</div>
              <div style="font-size:13px;color:#a8a49c;margin-bottom:16px">
                ${en ? "Chrome / Safari cannot decode .avi / .mkv / .tiff directly. Download the raw file to inspect locally." : "Chrome / Safari 不支持直接播放 .avi / .mkv 或显示 .tiff 原图，请直接下载本地查看："}
              </div>
              <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
                <a class="btn btn-dark" style="border-color:rgba(255,255,255,0.28)" target="_blank" rel="noopener" href="${escHtml(rUrl)}">${en ? "Download Raw File ↗" : "直接下载原文件 ↗"}</a>
                <a class="btn" target="_blank" rel="noopener" href="${escHtml(gUrl)}">GitHub ↗</a>
              </div>
            </div>`;
        } else if (activeAsset.type === "video") {
          if (activeAsset.isLarge) {
            viewerEl = `<video id="stVideoPlayer" class="st-video" controls playsinline preload="metadata"></video>`;
            autoLargeFallback = { rawU: rUrl, fbRawU: fbUrl };
          } else {
            viewerEl = `
              <video id="stVideoPlayer" class="st-video" controls playsinline preload="metadata"
                src="${escHtml(jUrl)}"
                onerror="window.VLECollab.videoFallback(this,'${escR}','${escFb}')"></video>`;
          }
        } else if (activeAsset.type === "audio") {
          viewerEl = `
            <div style="padding:36px 20px;text-align:center;width:100%">
              <div style="color:#fff;font-family:var(--mono);font-size:13px;margin-bottom:14px">${escHtml(activeAsset.dispName || activeAsset.name)}</div>
              <audio controls preload="metadata" style="width:min(480px,95%)" src="${escHtml(jUrl)}" onerror="this.onerror=null;this.src='${escR}'"></audio>
            </div>`;
        } else {
          viewerEl = `
            <a target="_blank" rel="noopener" href="${escHtml(rUrl)}" title="${en ? "Click to open full-resolution image" : "点击新窗口查看原图"}" style="display:flex;align-items:center;justify-content:center;width:100%;height:100%">
              <img class="st-img" src="${escHtml(rUrl)}" onerror="this.onerror=null;this.src='${escHtml(jUrl)}'" alt="${escHtml(activeAsset.name)}" />
            </a>`;
        }

        const assetControl = media.length > 1
          ? `<div style="display:inline-flex;align-items:center;gap:6px">
              <button type="button" class="st-mlink" style="background:none;border:none;cursor:pointer;padding:0 4px" onclick="window.VLECollab.setStageAsset(${(safeAssetIdx - 1 + media.length) % media.length})">←</button>
              <select class="st-asset-sel" onchange="window.VLECollab.setStageAsset(Number(this.value))">
                ${media.map((a, idx) => `<option value="${idx}" ${idx === safeAssetIdx ? "selected" : ""}>${idx + 1}/${media.length} · ${a.modified ? "✎ " : ""}${escHtml(a.dispName || a.name)}</option>`).join("")}
              </select>
              <button type="button" class="st-mlink" style="background:none;border:none;cursor:pointer;padding:0 4px" onclick="window.VLECollab.setStageAsset(${(safeAssetIdx + 1) % media.length})">→</button>
            </div>`
          : `<span style="font-family:var(--mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${activeAsset.modified ? "✎ " : ""}${escHtml(activeAsset.dispName || activeAsset.name)}</span>`;

        mediaHtml = `
          <div class="st-media-wrap">
            <div class="st-media-canvas">${viewerEl}</div>
            <div id="stMediaStatus" style="font-size:12px;color:#fbbf24;padding:0 12px;background:#141413"></div>
            <div class="st-media-foot">
              ${assetControl}
              <span style="display:inline-flex;gap:12px;flex-shrink:0">
                <a class="st-mlink" target="_blank" rel="noopener" href="${escHtml(rUrl)}">${en ? "Raw ↗" : "原文件 ↗"}</a>
                <a class="st-mlink" target="_blank" rel="noopener" href="${escHtml(gUrl)}">GitHub ↗</a>
              </span>
            </div>
          </div>`;
      } else {
        const hasBuildFetch = ld && (ld.files || []).some(p => /(?:prepare|fetch)\.py$/i.test(p));
        const emptyMediaMsg = !DETAILS.loaded
          ? t("正在加载素材索引...", "Loading media index...")
          : (hasBuildFetch
            ? t("该题素材通过 prepare.py / fetch.py 在容器构建时拉取（Git 未直接提交视频/图片），请查看下方「配置与文件」", "Assets are fetched at container build time via prepare.py / fetch.py (not committed in Git) — inspect Config & Files below.")
            : t("该条目无视频/图片素材，请查看下方配置与文件", "No video/image asset indexed — see Config & Files below."));
        mediaHtml = `
          <div class="st-media-wrap" style="padding:28px 18px;text-align:center;color:#9c9890;font-size:13px">${emptyMediaMsg}</div>`;
      }

      // Build Fix PR / Issue original-task context bar (shows original task switcher + v0.1 risk + PR modified files!)
      let fixContextHtml = "";
      if (ld && ((ld.baseTasks && ld.baseTasks.length) || (item.isFix && ld.prChangedFiles && ld.prChangedFiles.length))) {
        const bts = ld.baseTasks || [];
        const actBt = ld.activeBase;
        const v01RefObj = actBt ? (STATE.v01_tasks || []).find(x => x.task_id === actBt.taskId) : null;
        const riskBadge = v01RefObj && v01RefObj.riskTier && RISK_LABELS[v01RefObj.riskTier]
          ? `<span class="tag ${RISK_LABELS[v01RefObj.riskTier].cls}" title="${escHtml(v01RefObj.riskNote || "")}">${en ? RISK_LABELS[v01RefObj.riskTier].en : RISK_LABELS[v01RefObj.riskTier].zh}</span>`
          : "";
        const mergedFixBadges = v01RefObj && (v01RefObj.merged_fix_prs || []).length
          ? v01RefObj.merged_fix_prs.map(n => `<a class="tag tg-em" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/pull/${n}">${en ? `Merged Fix #${n}` : `v0.2已修 #${n}`} ↗</a>`).join(" ")
          : "";
        const btControls = bts.length > 1
          ? bts.map((bt, idx) => `<button type="button" class="fchip ${idx === Math.min(STAGE.baseTaskIdx, bts.length - 1) ? "active" : ""}" onclick="window.VLECollab.setBaseTask(${idx})">${escHtml(bt.taskId)} <span style="opacity:.7">(${escHtml(bt.branch)})</span></button>`).join("")
          : (actBt ? `<span style="font-family:var(--mono);font-weight:600;color:var(--ink)">${escHtml(actBt.taskId)}</span> <span class="tag tg-gr">${escHtml(actBt.branch)}</span> <a class="tlink" style="font-size:12px;color:var(--muted)" target="_blank" rel="noopener" href="https://github.com/${REPO}/tree/${encodeURIComponent(actBt.branch)}/tasks/${encodeURIComponent(actBt.taskId)}">${en ? "Open Original ↗" : "看原题目录 ↗"}</a>` : "");
        const modFiles = (item.kind === "open_pr" && ld.prChangedFiles && ld.prChangedFiles.length)
          ? `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px;font-size:12px;color:var(--muted)">
              <span>${en ? `Modified in PR (${ld.prChangedFiles.length}):` : `本 PR 修改 (${ld.prChangedFiles.length})：`}</span>
              ${ld.prChangedFiles.slice(0, 12).map(fp => {
                const short = fp.replace(/^tasks\/[^/]+\//, "");
                const safeP = escHtml(fp).replace(/'/g, "\\'");
                const isMed = VIDEO_RE.test(fp) || AUDIO_RE.test(fp) || IMAGE_RE.test(fp);
                return isMed
                  ? `<a class="pr-chip" style="border-color:var(--oc);background:var(--oc-bg);color:var(--oc)" target="_blank" rel="noopener" href="${ghBlobUrl(ld.prRepo, ld.prRef, fp)}">✎ ${escHtml(short)} ↗</a>`
                  : `<button type="button" class="pr-chip" style="cursor:pointer;border-color:var(--oc);background:var(--oc-bg);color:var(--oc)" onclick="window.VLECollab.previewFile('${safeP}')">✎ ${escHtml(short)}</button>`;
              }).join("")}
            </div>`
          : "";
        fixContextHtml = `
          <div class="st-fix-bar">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px">
              <span style="color:var(--muted)">${en ? "Original Task Loaded:" : "已关联原题："}</span>
              ${btControls}
              ${riskBadge}
              ${mergedFixBadges}
            </div>
            ${v01RefObj && v01RefObj.riskNote ? `<div style="font-size:12px;color:var(--ink2);margin-top:4px">${escHtml(v01RefObj.riskNote)}</div>` : ""}
            ${modFiles}
          </div>`;
      }

      // Build Right-Column tabbed content (ONLY ONE reading stream visible at a time!)
      const aiC = det.aiComment;
      const aiBodyHtml = aiC && aiC.body
        ? `<div class="st-md">${renderSimpleMd(aiC.body)}</div><div style="margin-top:8px;font-size:11.5px;color:var(--muted)">${fmtTimeShort(aiC.updatedAt)}</div>`
        : (item.aiTier
          ? `<div class="st-empty">${t(`该 PR 已标注 ai:${item.aiTier}（早期离线批跑仅贴标签，未发布公开评论正文）`, `Labeled ai:${item.aiTier} via offline batch run (no public comment body posted).`)}</div>`
          : `<div class="st-empty">${t("该条目暂无 AI 预筛报告", "No AI pre-screen comment on this item.")}</div>`);

      const hRevs = det.reviews || [];
      const hCmts = det.comments || [];
      let revHtml = "";
      if (item.kind === "v01_task") {
        const rl = item.riskTier && RISK_LABELS[item.riskTier];
        const issLinks = (item.linkedIssues || []).map(n => {
          const cl = String(n).replace("#", "");
          return `<a class="tag tg-vm" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/issues/${cl}">Issue #${cl} ↗</a>`;
        }).join(" ");
        const fixLinks = (item.openFixPrs || []).map(n => `<a class="tag tg-oc" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/pull/${n}">Open Fix #${n} ↗</a>`).join(" ");
        const mergedFixLinks = (item.mergedFixPrs || []).map(n => `<a class="tag tg-em" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/pull/${n}">${en ? `Merged Fix #${n}` : `v0.2已修 #${n}`} ↗</a>`).join(" ");
        revHtml = `
          <div style="display:flex;flex-direction:column;gap:8px;font-size:13px">
            <div>${rl ? `<span class="tag ${rl.cls}">${en ? rl.en : rl.zh}</span>` : `<span class="tag tg-em">${en ? "Baseline Clean" : "基线未触红线"}</span>`}</div>
            ${item.riskNote ? `<div style="color:var(--ink)">${escHtml(item.riskNote)}</div>` : ""}
            ${(mergedFixLinks || issLinks || fixLinks) ? `<div style="display:flex;gap:6px;flex-wrap:wrap">${mergedFixLinks} ${fixLinks} ${issLinks}</div>` : `<div style="color:var(--muted);font-size:12.5px">${t("无未关闭的社区质疑 Issue 或待审 Fix PR", "No open issues or fix PRs.")}</div>`}
          </div>`;
      } else {
        const revBlocks = hRevs.map(r => {
          const stCls = r.state === "APPROVED" ? "tg-em" : (r.state === "CHANGES_REQUESTED" ? "tg-vm" : "tg-gr");
          const stLbl = r.state === "APPROVED" ? "Approve" : (r.state === "CHANGES_REQUESTED" ? "Changes" : "Comment");
          return `<div class="st-cmt-item">
            <div class="st-cmt-hd">
              <span>${ghUserLink(r.author, true)} <span class="tag ${stCls}">${stLbl}</span> ${r.tier ? `<span class="tag tg-gr">${escHtml(r.tier)}</span>` : ""}</span>
              <span style="color:var(--muted);font-size:11.5px">${fmtTimeShort(r.submittedAt)}</span>
            </div>
            ${r.body ? `<div class="st-md" style="font-size:13px">${renderSimpleMd(r.body)}</div>` : ""}
          </div>`;
        });
        const cmtBlocks = hCmts.map(c => `<div class="st-cmt-item">
          <div class="st-cmt-hd">
            <span>${ghUserLink(c.author, true)} <span style="color:var(--muted)">${t("PR 留言", "Comment")}</span></span>
            <span style="color:var(--muted);font-size:11.5px">${fmtTimeShort(c.createdAt)}</span>
          </div>
          <div class="st-md" style="font-size:13px">${renderSimpleMd(c.body)}</div>
        </div>`);
        const allBlocks = [...revBlocks, ...cmtBlocks];
        revHtml = allBlocks.length ? allBlocks.join("") : `<div class="st-empty">${t("暂无审稿意见或 PR 讨论", "No reviews or PR comments yet.")}</div>`;
      }

      const noteCnt = (COLLAB.byTarget.get(item.key) || []).length;
      const revTotCnt = hRevs.length + hCmts.length;
      const rightPaneBody = STAGE.rightTab === "ai"
        ? aiBodyHtml
        : (STAGE.rightTab === "reviews" ? revHtml : `<div id="stNotesPane">${renderStageCommentsHtml(item)}</div>`);

      // Single quiet metadata line (zero pill stack)
      const metaParts = [
        `<span style="font-family:var(--mono);color:var(--ink);font-weight:600">${escHtml(item.key)}</span>`,
        item.pool === "v02_strong" ? `<span class="tag tg-em">v0.2 Strong</span>` : (item.pool === "v02_bl" ? `<span class="tag tg-oc">v0.2 Borderline</span>` : ""),
        item.domainKey ? domBadge(item.domainKey) : "",
        item.modality ? modBadge(item.modality) : "",
        item.capability ? escHtml(capShort(item.capability)) : "",
        aiBadge(item.aiTier),
        (item.assignedTo && item.assignedTo.length) ? `${en ? "Assigned" : "指派"} ${item.assignedTo.map(u => ghUserLink(u, true)).join(", ")}` : "",
        item.author ? `by ${ghUserLink(item.author, true)}` : "",
        item.watchNote ? `<span class="tag tg-oc">${escHtml(item.watchNote)}</span>` : "",
      ].filter(Boolean).join(" · ");

      stageMainHtml = `
        <div class="st-title-block">
          <div class="st-meta-line">${metaParts}</div>
          <h2 class="st-h2">${escHtml(item.title)}</h2>
        </div>
        ${fixContextHtml}

        <div class="st-grid">
          <div class="st-left">
            ${mediaHtml}
            <div id="stDocPaneRoot">${renderStageDocPaneHtml(item, det, ld)}</div>
          </div>

          <div class="st-right">
            <div class="utabs">
              <button type="button" class="utab ${STAGE.rightTab === "notes" ? "active" : ""}" onclick="window.VLECollab.setRightTab('notes')">${en ? "Internal Notes" : "内部批注"} (<span id="stNotesTabCnt">${noteCnt}</span>)</button>
              <button type="button" class="utab ${STAGE.rightTab === "ai" ? "active" : ""}${aiC ? "" : " dim"}" onclick="window.VLECollab.setRightTab('ai')">${en ? "AI Opinion" : "AI 预筛意见"}</button>
              <button type="button" class="utab ${STAGE.rightTab === "reviews" ? "active" : ""}" onclick="window.VLECollab.setRightTab('reviews')">${item.kind === "v01_task" ? (en ? "v0.1 Audit" : "v0.1 风险") : `${en ? "Reviews" : "审稿意见"} (${revTotCnt})`}</button>
            </div>
            <div class="st-right-pane" id="stRightPaneRoot">${rightPaneBody}</div>
            <div id="stComposerRoot">${renderStageComposerHtml(item)}</div>
          </div>
        </div>`;
    }

    const wrapCls = STAGE.fullscreen ? "st-shell st-fullscreen" : "st-shell";
    root.innerHTML = `
      <div class="${wrapCls}">
        <div class="st-bar">
          <div class="st-bar-left">
            <select onchange="window.VLECollab.setPlaylist(this.value, false)" aria-label="Playlist">
              ${playlistChips.map(([k, lbl]) => `<option value="${k}" ${STAGE.playlist === k ? "selected" : ""}>${lbl}</option>`).join("")}
            </select>
            <select onchange="window.VLECollab.setStageReviewer(this.value)" aria-label="Assignee">
              <option value="">${en ? "All Assignees" : "全部指派人"}</option>
              ${allRevOptions.map(u => {
                const c = revCounts[u.toLowerCase()] || 0;
                const sel = STAGE.reviewer.toLowerCase() === u.toLowerCase() ? "selected" : "";
                return `<option value="${escHtml(u)}" ${sel}>@${escHtml(u)} (${c})</option>`;
              }).join("")}
              <option value="__unassigned__" ${STAGE.reviewer === "__unassigned__" ? "selected" : ""}>${en ? `Unassigned (${unassignedCnt})` : `未指派 (${unassignedCnt})`}</option>
            </select>
            <select onchange="window.VLECollab.setStageDomain(this.value)" aria-label="Domain">
              <option value="">${en ? "All 12 Domains" : "全部 12 学科"}</option>
              ${DOMAINS.map(d => `<option value="${d.key}" ${STAGE.domain === d.key ? "selected" : ""}>${d.code} ${en ? d.en : d.zh}</option>`).join("")}
            </select>
            <select onchange="window.VLECollab.openTarget(this.value, true)" style="max-width:260px" aria-label="Jump to item">
              ${list.map((x, idx) => `<option value="${escHtml(x.key)}" ${x.key === STAGE.activeKey ? "selected" : ""}>${idx + 1}. [${x.key}]${x.raw && x.raw.draft ? " [Draft]" : ""} ${escHtml((x.taskId || x.title).slice(0, 44))}</option>`).join("")}
            </select>
          </div>
          <div class="st-bar-right">
            <button type="button" class="btn" ${list.length < 2 ? "disabled" : ""} onclick="window.VLECollab.stepStage(-1)">← ${en ? "Prev" : "上一题"}</button>
            <span style="font-family:var(--mono);font-size:12.5px;color:var(--ink2);min-width:44px;text-align:center">${curIdx >= 0 ? `${curIdx + 1}/${list.length}` : `—/${list.length}`}</span>
            <button type="button" class="btn" ${list.length < 2 ? "disabled" : ""} onclick="window.VLECollab.stepStage(1)">${en ? "Next" : "下一题"} →</button>
            ${item && item.url ? `<a class="btn" target="_blank" rel="noopener" href="${escHtml(item.url)}">GitHub ↗</a>` : ""}
            <button type="button" class="btn" onclick="window.VLECollab.toggleFullscreen()">${STAGE.fullscreen ? (en ? "Exit" : "退出全屏") : (en ? "Fullscreen" : "全屏")}</button>
          </div>
        </div>
        ${stageMainHtml}
      </div>`;
    if (typeof autoLargeFallback !== "undefined" && autoLargeFallback) {
      const vEl = document.getElementById("stVideoPlayer");
      if (vEl) loadVideoBlobFallback(vEl, autoLargeFallback.rawU, autoLargeFallback.fbRawU);
    }
  }

  // ==================== LIGHTWEIGHT TEAM FEED DRAWER (TOP-RIGHT BUTTON ONLY) ====================
  function renderFeedDrawer() {
    const root = document.getElementById("collabDrawerRoot");
    if (!root) return;
    if (!COLLAB.feedOpen) {
      root.innerHTML = "";
      return;
    }
    const en = isEn();
    let bodyHtml = "";
    if (!COLLAB.unlocked) {
      bodyHtml = `
        <div class="drw-box">
          <div style="font-weight:700;font-size:15px;margin-bottom:6px">${en ? "Unlock Private Team Notes" : "输入口令解锁内部私密批注"}</div>
          <div style="color:var(--ink2);font-size:13px;margin-bottom:12px">
            ${en ? "All comments & votes live in a private repo (invisible to external PR authors)." : "所有讨论与去留表决均加密存入内部私有库（外部投稿作者不可见）。输入一次团队口令即可解锁。"}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input id="drwPassInput" type="password" placeholder="${en ? "Enter team passcode..." : "输入团队内部口令..."}" style="flex:1;min-width:180px;padding:8px 11px;font-size:13.5px" onkeydown="if(event.key==='Enter')window.VLECollab.submitPasscode('drwPassInput')" />
            <button class="btn btn-dark" onclick="window.VLECollab.submitPasscode('drwPassInput')">${en ? "Unlock" : "解锁"}</button>
          </div>
          ${COLLAB.unlockErr ? `<div style="color:var(--vm);font-weight:600;margin-top:8px">${escHtml(COLLAB.unlockErr)}</div>` : ""}
        </div>`;
    } else {
      const all = [...COLLAB.comments].reverse();
      const filtered = all.filter(c => {
        if (VF.feedFilter === "conflict") return hasConflictVote(c.target);
        if (VF.feedFilter !== "all") return c.vote === VF.feedFilter;
        return true;
      });
      bodyHtml = `
        <div class="toolbar" style="margin-bottom:12px">
          ${[
            ["all", en ? "All" : "全部"],
            ["conflict", en ? "Split Votes" : "有分歧"],
            ["keep", en ? "Keep" : "保留"],
            ["borderline", "Borderline"],
            ["revise", en ? "Needs Fix" : "需整改"],
            ["drop", en ? "Drop" : "淘汰"],
          ].map(([k, lbl]) => `<button class="fchip ${VF.feedFilter === k ? "active" : ""}" onclick="window.VLECollab.setFeedFilter('${k}')">${lbl}</button>`).join("")}
          <button class="btn" style="margin-left:auto" onclick="window.VLECollab.refreshNow()">${en ? "Sync" : "刷新"}</button>
        </div>
        <div class="drw-list">
          ${filtered.map(c => {
            const vm = VOTE_META[c.vote] || VOTE_META.note;
            const reg = TARGET_REGISTRY.get(c.target) || {};
            const title = reg.title || c.targetTitle || c.target;
            const safeKey = escHtml(c.target).replace(/'/g, "\\'");
            return `<div class="drw-cmt" style="cursor:pointer" onclick="window.VLECollab.closeFeed();window.VLECollab.openTarget('${safeKey}')">
              <div class="drw-cmt-hd">
                <span><b>@${escHtml(c.author)}</b> <span class="tag ${vm.cls}">${en ? vm.en : vm.zh}</span></span>
                <span style="color:var(--muted);font-size:12px">${fmtTimeShort(c.ts)}</span>
              </div>
              <div style="font-size:12.5px;font-weight:600;color:var(--ink);margin:3px 0">${escHtml(c.target)} · ${escHtml(title)}</div>
              ${c.text ? `<div class="drw-cmt-txt">${escHtml(c.text)}</div>` : ""}
            </div>`;
          }).join("") || `<div style="text-align:center;color:var(--muted);padding:28px">${en ? "No team notes yet." : "暂无内部批注 —— 在逐题审阅右侧可直接投票与留言"}</div>`}
        </div>`;
    }
    root.innerHTML = `
      <div class="drw-backdrop" onclick="window.VLECollab.closeFeed()"></div>
      <aside class="drw-panel" onclick="event.stopPropagation()">
        <div class="drw-top">
          <b style="font-size:14.5px">${en ? `Recent Team Notes (${COLLAB.comments.length})` : `全队最新批注 (${COLLAB.comments.length})`}</b>
          <button type="button" class="btn" onclick="window.VLECollab.closeFeed()">关闭</button>
        </div>
        <div class="drw-scroll">${bodyHtml}</div>
      </aside>`;
  }

  // ==================== SECTION: 12-DOMAIN PANORAMA ====================
  function renderDomainsView() {
    const el = document.getElementById("view-domains");
    if (!el) return;
    const en = isEn();
    const allItems = buildUnifiedItems().filter(x => x.prClass === "new" || x.prClass === "v01");

    const byDom = {};
    DOMAINS.forEach(d => {
      byDom[d.key] = { v01: 0, v02_strong: 0, v02_bl: 0, open_1_2: 0, open_0_2: 0, waiting_author: 0, cap1: 0, cap2: 0, cap3: 0, vid: 0, av: 0, img: 0 };
    });

    allItems.forEach(it => {
      const st = byDom[it.domainKey];
      if (!st) return;
      if (it.pool === "v01") st.v01++;
      else if (it.pool === "v02_strong") st.v02_strong++;
      else if (it.pool === "v02_bl") st.v02_bl++;
      else if (it.pool === "open_1_2") st.open_1_2++;
      else if (it.pool === "open_0_2") st.open_0_2++;
      else if (it.pool === "waiting_author") st.waiting_author++;

      if (it.pool !== "v01_retired" && it.pool !== "waiting_author" && it.pool !== "draft") {
        if (/^I\./i.test(it.capability)) st.cap1++;
        else if (/^II\./i.test(it.capability)) st.cap2++;
        else if (/^III\./i.test(it.capability)) st.cap3++;
        if (it.modality === "silent_video") st.vid++;
        else if (it.modality === "audio_visual") st.av++;
        else if (it.modality === "multi_image" || it.modality === "single_image") st.img++;
      }
    });

    const cardsHtml = DOMAINS.map(d => {
      const s = byDom[d.key];
      const v02Tot = s.v02_strong + s.v02_bl;
      const revTot = s.open_1_2 + s.open_0_2;
      const totActive = s.v01 + v02Tot + revTot;
      const mx = Math.max(1, totActive + s.waiting_author);
      const act = VF.domSelected === d.key ? "active" : "";
      return `<div class="dom-card ${act}" onclick="window.VLECollab.toggleDom('${d.key}')">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
          <div><span style="font-family:var(--mono);font-weight:600;color:var(--muted)">${d.code}</span> <b>${en ? d.en : d.zh}</b></div>
          <button type="button" class="cbtn" onclick="event.stopPropagation();window.VLECollab.playDomain('${d.key}')" title="${en ? "Inspect this domain" : "逐题查看该学科"}">${en ? "Inspect" : "查看"}</button>
        </div>
        <div style="display:flex;gap:10px;margin:7px 0 6px;font-size:12.5px;flex-wrap:wrap;color:var(--ink2)">
          <span>v0.1 <b>${s.v01}</b></span>
          <span>v0.2 <b>${v02Tot}</b> <span style="font-size:11.5px;color:var(--muted)">(${s.v02_strong}S+${s.v02_bl}B)</span></span>
          <span>${en ? "Rev" : "在审"} <b>${revTot}</b>${s.open_1_2 ? ` <span style="color:var(--muted)">(1/2:${s.open_1_2})</span>` : ""}</span>
        </div>
        <div class="wl-track" style="height:6px;margin-bottom:6px">
          ${s.v01 ? `<div class="wl-seg" style="width:${(s.v01/mx*100).toFixed(1)}%;background:#8b8698"></div>` : ""}
          ${s.v02_strong ? `<div class="wl-seg" style="width:${(s.v02_strong/mx*100).toFixed(1)}%;background:#4a8a6f"></div>` : ""}
          ${s.v02_bl ? `<div class="wl-seg" style="width:${(s.v02_bl/mx*100).toFixed(1)}%;background:#c79c52"></div>` : ""}
          ${revTot ? `<div class="wl-seg" style="width:${(revTot/mx*100).toFixed(1)}%;background:#5b7aa3"></div>` : ""}
          ${s.waiting_author ? `<div class="wl-seg" style="width:${(s.waiting_author/mx*100).toFixed(1)}%;background:#d8d5ce"></div>` : ""}
        </div>
        <div style="font-size:11.5px;color:var(--muted);display:flex;justify-content:space-between">
          <span>I:${s.cap1} · II:${s.cap2} · III:${s.cap3}</span>
          <span>${en ? "Vid" : "视"}:${s.vid} · AV:${s.av} · ${en ? "Img" : "图"}:${s.img}</span>
        </div>
      </div>`;
    }).join("");

    const filtered = allItems.filter(it => {
      if (it.pool === "draft") return false;
      if (VF.domSelected && it.domainKey !== VF.domSelected) return false;
      if (VF.domReviewer && !matchesReviewer(it, VF.domReviewer)) return false;
      if (VF.domStage === "v01" && it.pool !== "v01") return false;
      if (VF.domStage === "v02" && it.pool !== "v02_strong" && it.pool !== "v02_bl") return false;
      if (VF.domStage === "rev_1_2" && it.pool !== "open_1_2") return false;
      if (VF.domStage === "rev" && it.pool !== "open_1_2" && it.pool !== "open_0_2") return false;
      if (VF.domStage === "author" && it.pool !== "waiting_author") return false;
      if (VF.domCap && !String(it.capability || "").startsWith(VF.domCap)) return false;
      if (VF.domMod && it.modality !== VF.domMod) return false;
      if (VF.domAi && it.aiTier !== VF.domAi) return false;
      if (!matchesTalkFilter(it.key, VF.domTalk)) return false;
      if (VF.domQ) {
        const hay = `${it.key} ${it.taskId} ${it.title} ${it.author} ${it.sourcePlatform}`.toLowerCase();
        if (!hay.includes(VF.domQ.toLowerCase())) return false;
      }
      return true;
    }).sort((a, b) => (a.poolOrder - b.poolOrder) || ((b.prNumber || 0) - (a.prNumber || 0)) || a.title.localeCompare(b.title));

    const poolTag = it => {
      if (it.pool === "v02_strong") return `<span class="tag tg-em">${it.poolSub === "branch" ? t("v0.2分支·Strong", "Branch·Strong") : t("v0.2候选池·Strong", "Open Pool·Strong")}</span>`;
      if (it.pool === "v02_bl") return `<span class="tag tg-oc">${it.poolSub === "branch" ? t("v0.2分支·BL", "Branch·BL") : t("v0.2候选池·BL", "Open Pool·BL")}</span>`;
      if (it.pool === "open_1_2") return `<span class="tag tg-co">${t("在审 1/2", "In Review 1/2")}</span>`;
      if (it.pool === "open_0_2") return `<span class="tag tg-gr">${t("在审 0/2", "In Review 0/2")}</span>`;
      if (it.pool === "waiting_author") return `<span class="tag tg-vm">${t("待作者改", "Wait Author")}</span>`;
      if (it.pool === "v01") return `<span class="tag tg-pu">v0.1</span>`;
      return `<span class="tag tg-gr">${t("v0.1已淘汰", "v0.1 Retired")}</span>`;
    };

    // Aggregate statistical chart datasets across all dimensions (12 Domains, Capability, Modality, AI Tier, v0.1 Audit)
    const capAgg = {
      "I.":   { lbl: en ? "I. Micro-Perception" : "I. 微观感知", v01: 0, v02: 0, rev: 0 },
      "II.":  { lbl: en ? "II. Hyper-Capacity"  : "II. 超大容量", v01: 0, v02: 0, rev: 0 },
      "III.": { lbl: en ? "III. Super-Decoding" : "III. 超级解码", v01: 0, v02: 0, rev: 0 },
      "other":{ lbl: en ? "Unspecified"         : "未标注",        v01: 0, v02: 0, rev: 0 },
    };
    const modAgg = {
      silent_video: { lbl: en ? "Silent Video" : "静音视频", v01: 0, v02: 0, rev: 0 },
      audio_visual: { lbl: en ? "Audio-Visual" : "音视频",   v01: 0, v02: 0, rev: 0 },
      multi_image:  { lbl: en ? "Multi-Image"  : "多图",     v01: 0, v02: 0, rev: 0 },
      single_image: { lbl: en ? "Single-Image" : "单图",     v01: 0, v02: 0, rev: 0 },
      other:        { lbl: en ? "Unspecified"  : "未标注",   v01: 0, v02: 0, rev: 0 },
    };
    const aiAgg = {
      "strong-accept": { lbl: "ai:strong-accept", v: 0, c: "#4a8a6f" },
      "borderline":    { lbl: "ai:borderline",    v: 0, c: "#c79c52" },
      "needs-fix":     { lbl: "ai:needs-fix",     v: 0, c: "#b5695d" },
      "none":          { lbl: en ? "Not Screened" : "未预筛/队列中", v: 0, c: "#cbd0d6" },
    };
    const v01RiskAgg = {
      clean:          { lbl: en ? "Baseline Clean"    : "基线未触红线", v: 0, c: "#4a8a6f" },
      tier1:          { lbl: en ? "Tier1 CV/Shortcut" : "Tier1 经典CV/捷径", v: 0, c: "#a84a3e" },
      static_wrapper: { lbl: en ? "Static Wrapper"    : "静图分类套壳", v: 0, c: "#c79c52" },
      tier2_watch:    { lbl: en ? "Tier2 Watch"       : "Tier2 边界观察", v: 0, c: "#5b7aa3" },
      retired:        { lbl: en ? "Retired in v0.2"   : "已在 v0.2 下线", v: 0, c: "#9c9890" },
    };

    allItems.forEach(it => {
      if (it.pool === "draft") return;
      const bucket = it.pool === "v01" ? "v01"
        : ((it.pool === "v02_strong" || it.pool === "v02_bl") ? "v02"
        : ((it.pool === "open_1_2" || it.pool === "open_0_2") ? "rev" : ""));
      if (bucket) {
        const ck = /^I\./i.test(it.capability) ? "I." : (/^II\./i.test(it.capability) ? "II." : (/^III\./i.test(it.capability) ? "III." : "other"));
        capAgg[ck][bucket]++;
        const mk = modAgg[it.modality] ? it.modality : "other";
        modAgg[mk][bucket]++;
      }
      if (it.kind === "open_pr" && it.prClass === "new") {
        if (aiAgg[it.aiTier]) aiAgg[it.aiTier].v++;
        else aiAgg.none.v++;
      }
      if (it.kind === "v01_task") {
        if (it.riskTier === "tier1_cv" || it.riskTier === "tier1_shortcut") v01RiskAgg.tier1.v++;
        else if (it.riskTier === "static_wrapper") v01RiskAgg.static_wrapper.v++;
        else if (it.riskTier === "tier2_watch") v01RiskAgg.tier2_watch.v++;
        else if (it.riskTier === "retired" || it.pool === "v01_retired") v01RiskAgg.retired.v++;
        else v01RiskAgg.clean.v++;
      }
    });

    // Helper: clean minimalist horizontal stacked bar chart
    const renderStackedBars = (rows, series, onClickExpr) => {
      const mx = Math.max(1, ...rows.map(r => series.reduce((acc, s) => acc + (r[s.k] || 0), 0)));
      return `<div class="ch-list">${rows.map(r => {
        const tot = series.reduce((acc, s) => acc + (r[s.k] || 0), 0);
        const segs = series.map(s => {
          const val = r[s.k] || 0;
          if (!val) return "";
          const w = (val / mx) * 100;
          return `<div class="ch-seg" style="width:${w.toFixed(1)}%;background:${s.c}" title="${escHtml(s.lbl + ': ' + val)}">${w >= 11 ? val : ""}</div>`;
        }).join("");
        const clk = onClickExpr && r._key ? ` onclick="${onClickExpr}('${r._key}')"` : "";
        const actCls = r._active ? " active" : "";
        return `<div class="ch-row${actCls}"${clk}>
          <div class="ch-lbl" title="${escHtml(r.lbl)}">${r.code ? `<span class="ch-code">${r.code}</span> ` : ""}${escHtml(r.lbl)}</div>
          <div class="ch-track">${segs}</div>
          <div class="ch-val">${tot}${r.sub ? `<span class="ch-sub">${escHtml(r.sub)}</span>` : ""}</div>
        </div>`;
      }).join("")}</div>`;
    };

    const domRows = DOMAINS.map(d => {
      const s = byDom[d.key];
      const v02 = s.v02_strong + s.v02_bl;
      const rev = s.open_1_2 + s.open_0_2;
      return {
        _key: d.key,
        _active: VF.domSelected === d.key,
        code: d.code,
        lbl: en ? d.en : d.zh,
        v01: s.v01,
        v02_s: s.v02_strong,
        v02_b: s.v02_bl,
        rev,
        aut: s.waiting_author,
        sub: v02 ? ` (v0.2:${v02})` : "",
      };
    });

    const domChartHtml = renderStackedBars(domRows, [
      { k: "v01",   lbl: "v0.1",           c: "#8b8698" },
      { k: "v02_s", lbl: "v0.2 Strong",    c: "#4a8a6f" },
      { k: "v02_b", lbl: "v0.2 Borderline",c: "#c79c52" },
      { k: "rev",   lbl: en ? "In Review" : "在审", c: "#5b7aa3" },
      { k: "aut",   lbl: en ? "Wait Author" : "待改", c: "#d9d6cf" },
    ], "window.VLECollab.toggleDom");

    const capChartHtml = renderStackedBars(
      Object.values(capAgg).filter(x => x.v01 + x.v02 + x.rev > 0),
      [
        { k: "v01", lbl: "v0.1", c: "#8b8698" },
        { k: "v02", lbl: "v0.2 池", c: "#4a8a6f" },
        { k: "rev", lbl: en ? "In Review" : "在审", c: "#5b7aa3" },
      ]
    );

    const modChartHtml = renderStackedBars(
      Object.values(modAgg).filter(x => x.v01 + x.v02 + x.rev > 0),
      [
        { k: "v01", lbl: "v0.1", c: "#8b8698" },
        { k: "v02", lbl: "v0.2 池", c: "#4a8a6f" },
        { k: "rev", lbl: en ? "In Review" : "在审", c: "#5b7aa3" },
      ]
    );

    const renderSingleBars = (objList) => {
      const mx = Math.max(1, ...objList.map(x => x.v));
      const sum = Math.max(1, objList.reduce((a, x) => a + x.v, 0));
      return `<div class="ch-list">${objList.map(x => {
        const w = x.v ? Math.max(3, (x.v / mx) * 100) : 0;
        const pct = Math.round((x.v / sum) * 100);
        return `<div class="ch-row">
          <div class="ch-lbl">${escHtml(x.lbl)}</div>
          <div class="ch-track"><div class="ch-seg" style="width:${w.toFixed(1)}%;background:${x.c}">${w >= 14 ? x.v : ""}</div></div>
          <div class="ch-val">${x.v}<span class="ch-sub"> ${pct}%</span></div>
        </div>`;
      }).join("")}</div>`;
    };

    el.innerHTML = `
      <section class="section">
        <div class="sec-hd">
          <h2 class="sec-title">${en ? "12-Domain & Multi-Dimension Statistical Charts" : "12 学科与多维度统计分布图"}</h2>
          <div class="wl-legend">
            <span class="wl-lg"><span class="wl-dot" style="background:#8b8698"></span>v0.1</span>
            <span class="wl-lg"><span class="wl-dot" style="background:#4a8a6f"></span>v0.2 Strong</span>
            <span class="wl-lg"><span class="wl-dot" style="background:#c79c52"></span>v0.2 Borderline</span>
            <span class="wl-lg"><span class="wl-dot" style="background:#5b7aa3"></span>${en ? "In Review" : "在审"}</span>
            <span class="wl-lg"><span class="wl-dot" style="background:#d9d6cf"></span>${en ? "Wait Author" : "待作者改"}</span>
          </div>
        </div>

        <div class="ch-grid-main">
          <div class="ch-card">
            <div class="ch-hd">
              <span>${en ? "12 Domains Breakdown (Click any bar to filter)" : "12 学科题量与状态分布（点击任意学科条可筛选明细）"}</span>
              ${VF.domSelected ? `<button type="button" class="link-del" style="color:var(--ink)" onclick="window.VLECollab.toggleDom('')">${en ? "Clear filter" : "清除学科筛选"}</button>` : ""}
            </div>
            ${domChartHtml}
          </div>

          <div style="display:flex;flex-direction:column;gap:12px">
            <div class="ch-card">
              <div class="ch-hd"><span>${en ? "Capability Dimension (v0.1 / v0.2 / In Review)" : "能力维度分布（v0.1 / v0.2 池 / 在审）"}</span></div>
              ${capChartHtml}
            </div>
            <div class="ch-card">
              <div class="ch-hd"><span>${en ? "Modality Distribution (v0.1 / v0.2 / In Review)" : "模态结构分布（v0.1 / v0.2 池 / 在审）"}</span></div>
              ${modChartHtml}
            </div>
          </div>
        </div>

        <div class="ch-grid-two" style="margin-top:12px">
          <div class="ch-card">
            <div class="ch-hd"><span>${en ? "Open New-Task AI Pre-Screen Tiers" : "在审/待改新题 AI 预筛分层统计"}</span></div>
            ${renderSingleBars(Object.values(aiAgg))}
          </div>
          <div class="ch-card">
            <div class="ch-hd"><span>${en ? "v0.1 122-Task New-Principle Audit Breakdown" : "v0.1 122 题新原则体检分布"}</span></div>
            ${renderSingleBars(Object.values(v01RiskAgg))}
          </div>
        </div>
      </section>

      <section class="section">
        <div class="sec-hd">
          <h2 class="sec-title">${VF.domSelected ? `${DOM_MAP[VF.domSelected].code} ${en ? DOM_MAP[VF.domSelected].en : DOM_MAP[VF.domSelected].zh} · ` : ""}${en ? `Multi-Dimension Explorer (${filtered.length})` : `多维交叉检索明细（共 ${filtered.length} 项）`}</h2>
          ${VF.domSelected ? `<button class="btn" onclick="window.VLECollab.toggleDom('')">${en ? "Show All 12 Domains" : "显示全部 12 学科"}</button>` : ""}
        </div>
        <div class="toolbar">
          ${[
            ["all", en ? "All Pools" : "全部阶段"],
            ["v02", en ? "v0.2 Pool" : "v0.2 候选池"],
            ["rev_1_2", en ? "1/2 Approved" : "只差1票 (1/2)"],
            ["rev", en ? "In Review" : "全部在审"],
            ["author", en ? "Wait Author" : "待作者改"],
            ["v01", "v0.1 (122)"],
          ].map(([k, lbl]) => `<button class="fchip ${VF.domStage === k ? "active" : ""}" onclick="window.VLECollab.setVF('domStage','${k}')">${lbl}</button>`).join("")}
          <select onchange="window.VLECollab.setVF('domReviewer',this.value)">
            <option value="">${en ? "All Assignees" : "全部指派人"}</option>
            ${TEAM_ROSTER.map(u => `<option value="${escHtml(u)}" ${VF.domReviewer.toLowerCase() === u.toLowerCase() ? "selected" : ""}>@${escHtml(u)}</option>`).join("")}
            <option value="__unassigned__" ${VF.domReviewer === "__unassigned__" ? "selected" : ""}>${en ? "Unassigned" : "未指派"}</option>
          </select>
          <select onchange="window.VLECollab.setVF('domCap',this.value)">
            <option value="">${en ? "All Capabilities" : "全部能力维度"}</option>
            <option value="I." ${VF.domCap === "I." ? "selected" : ""}>I. Micro-Perception</option>
            <option value="II." ${VF.domCap === "II." ? "selected" : ""}>II. Hyper-Capacity</option>
            <option value="III." ${VF.domCap === "III." ? "selected" : ""}>III. Super-Decoding</option>
          </select>
          <select onchange="window.VLECollab.setVF('domMod',this.value)">
            <option value="">${en ? "All Modalities" : "全部模态"}</option>
            <option value="silent_video" ${VF.domMod === "silent_video" ? "selected" : ""}>${en ? "Silent Video" : "静音视频"}</option>
            <option value="audio_visual" ${VF.domMod === "audio_visual" ? "selected" : ""}>${en ? "Audio-Visual" : "音视频"}</option>
            <option value="multi_image" ${VF.domMod === "multi_image" ? "selected" : ""}>${en ? "Multi-Image" : "多图"}</option>
            <option value="single_image" ${VF.domMod === "single_image" ? "selected" : ""}>${en ? "Single-Image" : "单图"}</option>
          </select>
          <select onchange="window.VLECollab.setVF('domAi',this.value)">
            <option value="">${en ? "All AI Tiers" : "全部 AI 预筛"}</option>
            <option value="strong-accept" ${VF.domAi === "strong-accept" ? "selected" : ""}>ai:strong-accept</option>
            <option value="borderline" ${VF.domAi === "borderline" ? "selected" : ""}>ai:borderline</option>
            <option value="needs-fix" ${VF.domAi === "needs-fix" ? "selected" : ""}>ai:needs-fix</option>
          </select>
          <select onchange="window.VLECollab.setVF('domTalk',this.value)">
            <option value="">${en ? "Team Notes/Votes" : "团队批注/表决"}</option>
            <option value="commented" ${VF.domTalk === "commented" ? "selected" : ""}>${en ? "Has Team Notes" : "已有内部批注"}</option>
            <option value="conflict" ${VF.domTalk === "conflict" ? "selected" : ""}>${en ? "Split Votes" : "团队有分歧"}</option>
            <option value="keep" ${VF.domTalk === "keep" ? "selected" : ""}>${en ? "Keep" : "保留"}</option>
            <option value="drop" ${VF.domTalk === "drop" ? "selected" : ""}>${en ? "Drop" : "淘汰"}</option>
          </select>
          <input type="text" value="${escHtml(VF.domQ)}" placeholder="${en ? "Search task ID / title / author / source..." : "搜 task_id / 标题 / 作者 / 数据源..."}" oninput="window.VLECollab.setVFSearch('domQ',this.value)" style="min-width:200px" />
        </div>
        <div class="tbl-wrap" style="max-height:460px">
          <table>
            <thead>
              <tr>
                <th>${en ? "Stage / Pool" : "池子 / 阶段"}</th>
                <th>${en ? "Domain" : "学科"}</th>
                <th>${en ? "Cap / Modality" : "能力与模态"}</th>
                <th>${en ? "Task / PR" : "题目 / PR"}</th>
                <th>${en ? "Author / Source" : "作者 / 来源"}</th>
                <th>${en ? "Inspect" : "审阅"}</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.slice(0, 260).map(it => {
                const subInfo = `${domBadge(it.domainKey)} ${modBadge(it.modality)}`;
                const extraWarn = it.riskTier && RISK_LABELS[it.riskTier]
                  ? ` <span class="tag ${RISK_LABELS[it.riskTier].cls}" title="${escHtml(it.riskNote)}">${en ? RISK_LABELS[it.riskTier].en : RISK_LABELS[it.riskTier].zh}</span>`
                  : (it.watchNote ? ` <span class="tag tg-oc" title="${escHtml(it.watchNote)}">${t("终选观察", "Watch")}</span>` : "");
                return `<tr>
                  <td>${poolTag(it)} ${aiBadge(it.aiTier)}</td>
                  <td>${domBadge(it.domainKey)}</td>
                  <td><div style="font-size:12px;font-weight:600">${escHtml(capShort(it.capability))}</div><div style="margin-top:2px">${modBadge(it.modality)}</div></td>
                  <td>
                    <a class="tlink" target="_blank" rel="noopener" href="${escHtml(it.url)}">${escHtml(it.title)}</a>${extraWarn}
                    ${it.taskId && it.title !== it.taskId ? `<div style="font-family:var(--mono);font-size:11.5px;color:var(--muted)">${escHtml(it.taskId)}</div>` : ""}
                  </td>
                  <td>
                    ${it.author ? ghUserLink(it.author) : "—"}
                    ${(it.assignedTo && it.assignedTo.length) ? `<div style="font-size:11.5px;color:var(--ink2)">${en ? "Rev:" : "指派:"} ${it.assignedTo.map(u => ghUserLink(u, true)).join(", ")}</div>` : ""}
                    ${it.sourcePlatform ? `<div style="font-size:11.5px;color:var(--muted)">${escHtml(it.sourcePlatform)}</div>` : ""}
                  </td>
                  <td>${collabCellHtml(it.key, it.title, it.url, subInfo)}</td>
                </tr>`;
              }).join("") || `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:20px">${t("无匹配条目", "No matching items")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>`;
  }

  // ==================== SECTION: UNIFIED v0.2 CANDIDATE POOL ====================
  function getV02Candidates() {
    return buildUnifiedItems().filter(x => x.pool === "v02_strong" || x.pool === "v02_bl");
  }

  function renderV02View() {
    const el = document.getElementById("view-v02");
    if (!el) return;
    const en = isEn();
    const list = getV02Candidates();
    const navBadge = document.getElementById("navV02Cnt");
    if (navBadge) navBadge.textContent = String(list.length);

    const openCnt = list.filter(x => x.poolSub === "open_pr").length;
    const branchCnt = list.filter(x => x.poolSub === "branch").length;
    const strongCnt = list.filter(x => x.pool === "v02_strong").length;
    const blCnt = list.filter(x => x.pool === "v02_bl").length;
    const votedCnt = list.filter(x => COLLAB.votesByTarget.has(x.key) || (COLLAB.byTarget.get(x.key) || []).length > 0).length;

    const filtered = list.filter(x => {
      const tier = x.pool === "v02_bl" ? "borderline" : "strong";
      const src = x.poolSub === "open_pr" ? "open_pool" : "branch";
      if (VF.v02Tier !== "all" && tier !== VF.v02Tier) return false;
      if (VF.v02Src !== "all" && src !== VF.v02Src) return false;
      if (VF.v02Dom && x.domainKey !== VF.v02Dom) return false;
      if (VF.v02Mod && x.modality !== VF.v02Mod) return false;
      if (!matchesTalkFilter(x.key, VF.v02Talk)) return false;
      if (VF.v02Q && !`${x.key} ${x.taskId} ${x.title} ${x.author} ${x.sourcePlatform}`.toLowerCase().includes(VF.v02Q.toLowerCase())) return false;
      return true;
    });

    el.innerHTML = `
      <section class="section">
        <div class="sec-hd">
          <h2 class="sec-title">${en ? `v0.2 Unified Candidate Pool (${list.length})` : `v0.2 候选总池（共 ${list.length} 道 · Open 池 ${openCnt} + 暂存分支 ${branchCnt}）`}</h2>
          <button type="button" class="btn btn-dark" onclick="window.VLECollab.setPlaylist('v02', true)">${en ? "Inspect All v0.2" : "逐题查看全部 v0.2 候选"}</button>
        </div>
        <div class="stats-kpi-row" style="margin-bottom:12px">
          <div class="stats-kpi"><div class="sk-k">${en ? "Total v0.2 Candidates" : "v0.2 候选总池"}</div><div class="sk-v">${list.length}</div><div class="sk-s">${en ? `${openCnt} Open Pool + ${branchCnt} Branch` : `Open 池 ${openCnt} + 暂存分支 ${branchCnt}`}</div></div>
          <div class="stats-kpi"><div class="sk-k">Strong Accept</div><div class="sk-v" style="color:var(--em)">${strongCnt}</div><div class="sk-s">${en ? "Primary release candidates" : "优先收录候选"}</div></div>
          <div class="stats-kpi"><div class="sk-k">Borderline</div><div class="sk-v" style="color:var(--oc)">${blCnt}</div><div class="sk-s">${en ? "Comparative selection pool" : "发版前横向择优备选"}</div></div>
          <div class="stats-kpi"><div class="sk-k">${en ? "Team Discussed / Voted" : "已有内部表决/批注"}</div><div class="sk-v" style="color:var(--co)">${votedCnt} / ${list.length}</div><div class="sk-s">${en ? "Click Open to review & vote" : "点右侧查看即可边看边投票"}</div></div>
        </div>
        <div class="toolbar">
          ${[
            ["all", en ? `All (${list.length})` : `全部候选 (${list.length})`],
            ["strong", `Strong (${strongCnt})`],
            ["borderline", `Borderline (${blCnt})`],
          ].map(([k, lbl]) => `<button class="fchip ${VF.v02Tier === k ? "active" : ""}" onclick="window.VLECollab.setVF('v02Tier','${k}')">${lbl}</button>`).join("")}
          <select onchange="window.VLECollab.setVF('v02Src',this.value)">
            <option value="all">${en ? "All Locations" : "全部位置"}</option>
            <option value="open_pool" ${VF.v02Src === "open_pool" ? "selected" : ""}>${en ? "Open v0.2-candidate PRs" : "Open v0.2-candidate 池"}</option>
            <option value="branch" ${VF.v02Src === "branch" ? "selected" : ""}>${en ? "v0.2-candidates Branch (14)" : "v0.2-candidates 分支 (14)"}</option>
          </select>
          <select onchange="window.VLECollab.setVF('v02Dom',this.value)">
            <option value="">${en ? "All 12 Domains" : "全部 12 学科"}</option>
            ${DOMAINS.map(d => `<option value="${d.key}" ${VF.v02Dom === d.key ? "selected" : ""}>${d.code} ${en ? d.en : d.zh}</option>`).join("")}
          </select>
          <select onchange="window.VLECollab.setVF('v02Talk',this.value)">
            <option value="">${en ? "All Votes" : "全部内部表决"}</option>
            <option value="commented" ${VF.v02Talk === "commented" ? "selected" : ""}>${en ? "Discussed" : "有讨论"}</option>
            <option value="conflict" ${VF.v02Talk === "conflict" ? "selected" : ""}>${en ? "Split Votes" : "有分歧"}</option>
            <option value="drop" ${VF.v02Talk === "drop" ? "selected" : ""}>${en ? "Drop" : "淘汰"}</option>
          </select>
          <input type="text" value="${escHtml(VF.v02Q)}" placeholder="${en ? "Search candidate task / author..." : "搜候选题目 / 作者..."}" oninput="window.VLECollab.setVFSearch('v02Q',this.value)" />
        </div>
        <div class="tbl-wrap" style="max-height:480px">
          <table>
            <thead>
              <tr>
                <th>PR / ID</th>
                <th>${en ? "Pool & Tier" : "池位与档位"}</th>
                <th>${en ? "Domain & Modality" : "学科与模态"}</th>
                <th>${en ? "Task & Watch Notes" : "题目与终选提示"}</th>
                <th>${en ? "Author" : "作者"}</th>
                <th>${en ? "Inspect" : "审阅"}</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(x => {
                const isBl = x.pool === "v02_bl";
                const tierTag = isBl ? `<span class="tag tg-oc">Borderline</span>` : `<span class="tag tg-em">Strong</span>`;
                const locTag = x.poolSub === "open_pr"
                  ? `<span class="tag tg-co">${en ? "Open Pool" : "Open 候选池"}</span>`
                  : `<span class="tag tg-gr">${en ? "Branch" : "暂存分支"}</span>`;
                return `<tr>
                  <td style="font-family:var(--mono);font-weight:700">${x.prNumber ? `<a class="tlink" target="_blank" rel="noopener" href="${escHtml(x.url)}">#${x.prNumber}</a>` : "—"}</td>
                  <td>${locTag} ${tierTag}</td>
                  <td>${domBadge(x.domainKey)} <div style="margin-top:3px">${modBadge(x.modality)}</div></td>
                  <td>
                    <a class="tlink" target="_blank" rel="noopener" href="${escHtml(x.treeUrl || x.url)}">${escHtml(x.taskId || x.title)}</a>
                    ${x.title && x.title !== x.taskId ? `<div style="font-size:12px;color:var(--ink2)">${escHtml(x.title)}</div>` : ""}
                    <div style="font-size:11.5px;color:var(--muted)">${escHtml(capShort(x.capability))}${x.sourcePlatform ? ` · ${escHtml(x.sourcePlatform)}` : ""}</div>
                    ${x.watchNote ? `<div style="margin-top:4px"><span class="tag tg-oc">${escHtml(x.watchNote)}</span></div>` : ""}
                  </td>
                  <td>${x.author ? ghUserLink(x.author) : "—"}</td>
                  <td>${collabCellHtml(x.key, x.taskId || x.title, x.url, `${domBadge(x.domainKey)} ${tierTag}`)}</td>
                </tr>`;
              }).join("") || `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:20px">${t("无匹配候选题", "No matching candidates")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>`;
  }

  // ==================== SECTION: v0.1 122-TASK AUDIT ====================
  function renderV01View() {
    const el = document.getElementById("view-v01");
    if (!el) return;
    const en = isEn();
    const tasks = STATE.v01_tasks || [];
    const navBadge = document.getElementById("navV01Cnt");
    if (navBadge) navBadge.textContent = String(tasks.length || 122);

    const t1Cnt = tasks.filter(t => t.riskTier === "tier1_cv" || t.riskTier === "tier1_shortcut").length;
    const wrapCnt = tasks.filter(t => t.riskTier === "static_wrapper").length;
    const targetedCnt = tasks.filter(t => (t.targeted_issues || []).length > 0).length;
    const fixedCnt = tasks.filter(t => (t.merged_fix_prs || []).length > 0).length;
    const discussedCnt = tasks.filter(t => {
      const k = `TASK:${t.task_id}`;
      return (COLLAB.byTarget.get(k) || []).length > 0 || COLLAB.votesByTarget.has(k) || ["Keep", "Revise", "Drop"].includes(t.status);
    }).length;

    const filtered = tasks.filter(t => {
      const k = `TASK:${t.task_id}`;
      if (VF.v01Dom && (t.domainKey || inferDomKey(t.task_id)) !== VF.v01Dom) return false;
      if (VF.v01Mod && t.modality !== VF.v01Mod) return false;
      if (VF.v01Risk === "tier1" && t.riskTier !== "tier1_cv" && t.riskTier !== "tier1_shortcut") return false;
      if (VF.v01Risk === "wrapper" && t.riskTier !== "static_wrapper") return false;
      if (VF.v01Risk === "tier2" && t.riskTier !== "tier2_watch") return false;
      if (VF.v01Risk === "issues" && !(t.targeted_issues || []).length) return false;
      if (VF.v01Risk === "fixed" && !(t.merged_fix_prs || []).length) return false;
      if (VF.v01Risk === "retired" && t.activeInV02 !== false && t.riskTier !== "retired") return false;
      if (!matchesTalkFilter(k, VF.v01Vote)) return false;
      if (VF.v01Q && !`${t.task_id} ${t.domain} ${t.sourcePlatform || ""} ${t.riskNote || ""} ${t.auditor || ""}`.toLowerCase().includes(VF.v01Q.toLowerCase())) return false;
      return true;
    });

    el.innerHTML = `
      <section class="section">
        <div class="sec-hd">
          <h2 class="sec-title">${en ? `v0.1 122-Task Audit & Retirement Board` : `v0.1 122 题存量体检与去留表决`}</h2>
          <button type="button" class="btn btn-dark" onclick="window.VLECollab.setPlaylist('v01_risk', true)">${en ? "Inspect Unresolved Risk" : "逐题核查 v0.1 未解高危"}</button>
        </div>
        <div class="stats-kpi-row" style="margin-bottom:12px">
          <div class="stats-kpi"><div class="sk-k">${en ? "Frozen v0.1 Corpus" : "v0.1 冻结总题数"}</div><div class="sk-v">${tasks.length}</div><div class="sk-s">${en ? `${fixedCnt} already received merged fixes in v0.2` : `其中 ${fixedCnt} 题已在 v0.2 合入修复`}</div></div>
          <div class="stats-kpi"><div class="sk-k">${en ? "Tier 1 CV / Shortcut Hits" : "Tier 1 未修硬伤"}</div><div class="sk-v" style="color:var(--vm)">${t1Cnt}</div><div class="sk-s">${en ? "Verified CV / shortcut / open defect" : "实证通用CV、捷径或未关具体缺陷"}</div></div>
          <div class="stats-kpi"><div class="sk-k">${en ? "Static Classification Wrappers" : "独立静图分类套壳"}</div><div class="sk-v" style="color:var(--oc)">${wrapCnt}</div><div class="sk-s">${en ? "Flagged under §2.1 #5 rule" : "撞本轮 §2.1 #5 独立静图套壳原则"}</div></div>
          <div class="stats-kpi"><div class="sk-k">${en ? "Targeted Open Issues / Voted" : "未关专项 Issue / 已表决"}</div><div class="sk-v" style="color:var(--co)">${targetedCnt} / ${discussedCnt}</div><div class="sk-s">${en ? "Excludes closed & umbrella issues" : "已剔除已关 Issue 与泛扫汇总贴"}</div></div>
        </div>
        <div class="toolbar">
          ${[
            ["all", en ? `All (${tasks.length})` : `全部 (${tasks.length})`],
            ["tier1", en ? `Tier 1 (${t1Cnt})` : `Tier1 硬伤 (${t1Cnt})`],
            ["wrapper", en ? `Static Wrapper (${wrapCnt})` : `静图套壳 (${wrapCnt})`],
            ["issues", en ? `Open Targeted Issues (${targetedCnt})` : `未关专项 Issue (${targetedCnt})`],
            ["tier2", en ? "Tier 2 Watch" : "Tier2 观察"],
            ["fixed", en ? `v0.2 Fixed (${fixedCnt})` : `v0.2 已修 (${fixedCnt})`],
            ["retired", en ? "Retired" : "已下线"],
          ].map(([k, lbl]) => `<button class="fchip ${VF.v01Risk === k ? "active" : ""}" onclick="window.VLECollab.setVF('v01Risk','${k}')">${lbl}</button>`).join("")}
          <select onchange="window.VLECollab.setVF('v01Dom',this.value)">
            <option value="">${en ? "All 12 Domains" : "全部 12 学科"}</option>
            ${DOMAINS.map(d => `<option value="${d.key}" ${VF.v01Dom === d.key ? "selected" : ""}>${d.code} ${en ? d.en : d.zh}</option>`).join("")}
          </select>
          <select onchange="window.VLECollab.setVF('v01Mod',this.value)">
            <option value="">${en ? "All Modalities" : "全部模态"}</option>
            <option value="silent_video" ${VF.v01Mod === "silent_video" ? "selected" : ""}>${en ? "Silent Video" : "静音视频"}</option>
            <option value="audio_visual" ${VF.v01Mod === "audio_visual" ? "selected" : ""}>${en ? "Audio-Visual" : "音视频"}</option>
            <option value="multi_image" ${VF.v01Mod === "multi_image" ? "selected" : ""}>${en ? "Multi-Image" : "多图"}</option>
          </select>
          <select onchange="window.VLECollab.setVF('v01Vote',this.value)">
            <option value="">${en ? "Team Votes" : "内部表决筛选"}</option>
            <option value="commented" ${VF.v01Vote === "commented" ? "selected" : ""}>${en ? "Has Notes/Votes" : "已有内部讨论"}</option>
            <option value="conflict" ${VF.v01Vote === "conflict" ? "selected" : ""}>${en ? "Split Votes" : "意见有分歧"}</option>
            <option value="keep" ${VF.v01Vote === "keep" ? "selected" : ""}>${en ? "Keep" : "保留"}</option>
            <option value="revise" ${VF.v01Vote === "revise" ? "selected" : ""}>${en ? "Revise" : "需整改"}</option>
            <option value="drop" ${VF.v01Vote === "drop" ? "selected" : ""}>${en ? "Drop" : "淘汰"}</option>
          </select>
          <input type="text" value="${escHtml(VF.v01Q)}" placeholder="${en ? "Search task_id / risk / source..." : "搜题目 ID / 风险原因 / 数据源..."}" oninput="window.VLECollab.setVFSearch('v01Q',this.value)" />
        </div>
        <div class="tbl-wrap" style="max-height:480px">
          <table>
            <thead>
              <tr>
                <th>Task ID</th>
                <th>${en ? "Domain & Modality" : "学科与模态"}</th>
                <th>${en ? "Audit Risk & Principle Check" : "本轮新原则体检扫描结论"}</th>
                <th>${en ? "Issues / Fix PRs" : "关联 Issue / 修复 PR"}</th>
                <th>${en ? "Inspect" : "审阅"}</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(t => {
                const dk = t.domainKey || inferDomKey(t.task_id);
                const rl = t.riskTier && RISK_LABELS[t.riskTier];
                const tIss = new Set(t.targeted_issues || []);
                const issLinks = (t.linked_issues || []).map(n => {
                  const cl = String(n).replace("#", "");
                  const isTargeted = tIss.has(cl);
                  return `<a class="tag ${isTargeted ? "tg-vm" : "tg-gr"}" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/issues/${cl}">#${cl}</a>`;
                }).join(" ");
                const fixLinks = (t.open_fix_prs || []).map(n => `<a class="tag tg-oc" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/pull/${n}">Fix#${n}</a>`).join(" ");
                const mergedFixLinks = (t.merged_fix_prs || []).map(n => `<a class="tag tg-em" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/pull/${n}">${en ? `Fixed#${n}` : `已修#${n}`}</a>`).join(" ");
                const url = `https://github.com/${REPO}/tree/main/tasks/${t.task_id}`;
                return `<tr>
                  <td>
                    <a class="tlink" target="_blank" rel="noopener" href="${url}" style="font-family:var(--mono);font-size:12.5px">${escHtml(t.task_id)}</a>
                    <div style="font-size:11.5px;color:var(--muted)">${escHtml(capShort(t.capability))}${t.sourcePlatform ? ` · ${escHtml(t.sourcePlatform)}` : ""}</div>
                  </td>
                  <td>${domBadge(dk)} <div style="margin-top:3px">${modBadge(t.modality)}</div></td>
                  <td>
                    ${rl ? `<span class="tag ${rl.cls}">${en ? rl.en : rl.zh}</span>` : `<span class="tag tg-em">${en ? "Clean in baseline scan" : "基线扫描未触发红线"}</span>`}
                    ${t.riskNote ? `<div style="font-size:12px;color:var(--ink2);margin-top:3px">${escHtml(t.riskNote)}</div>` : ""}
                  </td>
                  <td>${mergedFixLinks || fixLinks || issLinks ? `${mergedFixLinks} ${fixLinks} ${issLinks}` : "—"}</td>
                  <td>${collabCellHtml(`TASK:${t.task_id}`, t.task_id, url, escHtml(t.riskNote || `${t.domain} · ${t.modality}`))}</td>
                </tr>`;
              }).join("") || `<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:20px">${t("无匹配任务", "No matching tasks")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>`;
  }

  // ==================== CUSTOM HANDLE & NAVIGATION HELPERS ====================
  function syncCustomChip() {
    const btn = document.getElementById("customUserBtn");
    if (!btn) return;
    const h = (localStorage.getItem("vle_custom_handle") || "").replace(/^@+/, "").trim();
    if (h) {
      btn.textContent = `@${h} ✎`;
      btn.classList.toggle("active", CURRENT_USER === h);
    } else {
      btn.textContent = isEn() ? "+ Other Member" : "+ 其他成员署名";
      btn.classList.remove("active");
    }
  }

  function promptCustomUser() {
    const prev = (localStorage.getItem("vle_custom_handle") || "").replace(/^@+/, "").trim();
    const val = prompt(
      t("输入你的 GitHub 用户名（用于内部评论与投票署名，全团队所有成员均可发言）：", "Enter your GitHub handle for internal comments & votes:"),
      prev
    );
    if (val === null) return;
    const clean = val.replace(/^@+/, "").trim();
    if (clean) {
      localStorage.setItem("vle_custom_handle", clean);
      CURRENT_USER = clean;
      localStorage.setItem("vle_whoami", clean);
    } else {
      localStorage.removeItem("vle_custom_handle");
      CURRENT_USER = "all";
      localStorage.setItem("vle_whoami", "all");
    }
    syncCustomChip();
    renderAll();
  }

  function openTarget(targetKey, noScroll) {
    if (!targetKey) return;
    // If we are on the lightweight homepage (no #stageRoot), jump cleanly to dedicated review.html#<targetKey>
    if (!document.getElementById("stageRoot")) {
      window.open(`./review.html#${encodeURIComponent(targetKey)}`, "_blank", "noopener");
      return;
    }
    STAGE.activeKey = targetKey;
    STAGE.assetIdx = 0;
    STAGE.baseTaskIdx = 0;
    const itTarget = findItemByKey(targetKey);
    STAGE.docTab = (itTarget && itTarget.kind === "issue") ? "prbody" : "instruction";
    STAGE.aiExpanded = false;
    STAGE.loadedData = null;

    // Ensure target is in current playlist or switch playlist to match
    const curList = getPlaylistItems();
    if (!curList.some(x => x.key === targetKey)) {
      const it = itTarget;
      if (it) {
        STAGE.domain = "";
        STAGE.reviewer = "";
        if (it.pool === "v02_strong" || it.pool === "v02_bl") STAGE.playlist = "v02";
        else if (it.pool === "open_1_2" || it.pool === "open_0_2") STAGE.playlist = "in_review";
        else if (it.isFix || (it.kind === "issue" && (it.labels || []).includes("task-fix"))) STAGE.playlist = "fix";
        else if (it.prClass === "new" && it.kind === "open_pr") STAGE.playlist = "all_new";
        else if (it.kind === "v01_task") STAGE.playlist = "v01_all";
        else if (it.pool === "design" || it.kind === "issue") STAGE.playlist = "design";
      }
    }
    try { window.history.replaceState({}, "", `#${encodeURIComponent(targetKey)}`); } catch (_) {}
    renderStage();
    loadStageContent(true);
    if (!noScroll && !STAGE.fullscreen) {
      const sec = document.getElementById("sec-stage");
      if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function stepStage(delta) {
    const list = getPlaylistItems();
    if (!list.length) return;
    const idx = list.findIndex(x => x.key === STAGE.activeKey);
    const nextIdx = idx < 0 ? 0 : (idx + delta + list.length) % list.length;
    openTarget(list[nextIdx].key, true);
  }

  function refreshAllCollabUI() {
    updateFeedHeaderBtn();
    const hasStage = Boolean(document.getElementById("stageRoot"));
    if (hasStage) {
      if ((document.getElementById("stComposerRoot") || document.getElementById("stNotesPane")) && STAGE.activeKey) {
        renderStageCommentsOnly();
      } else {
        renderStage();
      }
      renderDomainsView();
      renderV02View();
      renderV01View();
    }
    renderFeedDrawer();
    if (typeof renderFix === "function") renderFix();
    if (typeof renderNew === "function") renderNew();
    if (typeof renderAudit === "function") renderAudit();
  }

  // Keyboard shortcuts only active on the dedicated Big-Stage review page
  document.addEventListener("keydown", e => {
    if (!document.getElementById("stageRoot")) {
      if (e.key === "Escape" && COLLAB.feedOpen) { COLLAB.feedOpen = false; renderFeedDrawer(); }
      return;
    }
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "Escape") {
      if (STAGE.fullscreen) {
        STAGE.fullscreen = false;
        renderStage();
      } else if (COLLAB.feedOpen) {
        COLLAB.feedOpen = false;
        renderFeedDrawer();
      }
    } else if (e.key === "ArrowLeft") {
      stepStage(-1);
    } else if (e.key === "ArrowRight") {
      stepStage(1);
    }
  });

  // ==================== PUBLIC HOOKS ====================
  window.VLECollab = {
    DOMAINS,
    DOM_MAP,
    collabCellHtml,
    domBadge,
    modBadge,
    capShort,
    aiBadge,
    authorStaleTag,
    inferDomKey,
    matchesTalkFilter,
    getV02Candidates,
    openTarget,
    stepStage,
    setPlaylist: (pl, scrollTo) => {
      STAGE.playlist = pl;
      if (["v02", "v01_risk", "v01_all", "commented"].includes(pl)) STAGE.reviewer = "";
      const list = getPlaylistItems();
      STAGE.activeKey = list.length ? list[0].key : "";
      STAGE.assetIdx = 0;
      STAGE.docTab = "instruction";
      STAGE.loadedData = null;
      renderStage();
      if (STAGE.activeKey) loadStageContent(true);
      if (scrollTo && !STAGE.fullscreen) {
        const sec = document.getElementById("sec-stage");
        if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    setStageDomain: dk => {
      STAGE.domain = dk;
      const list = getPlaylistItems();
      if (list.length && !list.some(x => x.key === STAGE.activeKey)) {
        STAGE.activeKey = list[0].key;
        STAGE.assetIdx = 0;
        STAGE.loadedData = null;
      }
      renderStage();
      if (STAGE.activeKey) loadStageContent(false);
    },
    setStageReviewer: rev => {
      STAGE.reviewer = rev;
      VF.domReviewer = rev;
      // Switch to "assigned" playlist if current playlist has no items for this reviewer (e.g. v0.2/v0.1)
      let list = getPlaylistItems();
      if (rev && !list.length) {
        STAGE.playlist = "assigned";
        list = getPlaylistItems();
      }
      STAGE.activeKey = list.length ? list[0].key : "";
      STAGE.assetIdx = 0;
      STAGE.loadedData = null;
      try {
        const u = new URL(window.location.href);
        if (rev) u.searchParams.set("reviewer", rev);
        else u.searchParams.delete("reviewer");
        window.history.replaceState({}, "", u.toString());
      } catch (_) {}
      renderStage();
      renderDomainsView();
      if (STAGE.activeKey) loadStageContent(true);
    },
    playDomain: dk => {
      STAGE.domain = dk;
      STAGE.playlist = "all_new";
      let list = getPlaylistItems();
      if (!list.length) {
        STAGE.playlist = "v02";
        list = getPlaylistItems();
      }
      if (!list.length) {
        STAGE.playlist = "v01_all";
        list = getPlaylistItems();
      }
      STAGE.activeKey = list.length ? list[0].key : "";
      STAGE.assetIdx = 0;
      STAGE.loadedData = null;
      renderStage();
      if (STAGE.activeKey) loadStageContent(true);
      const sec = document.getElementById("sec-stage");
      if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    setStageAsset: idx => {
      STAGE.assetIdx = idx;
      renderStage();
    },
    setBaseTask: idx => {
      STAGE.baseTaskIdx = idx;
      STAGE.assetIdx = 0;
      STAGE.loadedData = null;
      loadStageContent(true);
    },
    setStageDocTab: tab => {
      STAGE.docTab = tab;
      renderStageDocPaneOnly();
    },
    setRightTab: tab => {
      STAGE.rightTab = tab;
      const item = findItemByKey(STAGE.activeKey);
      const pane = document.getElementById("stRightPaneRoot");
      if (!item || !pane) { renderStage(); return; }
      const det = getDetailRecord(item);
      const en = isEn();
      document.querySelectorAll(".st-right .utab").forEach((btn, idx) => {
        const k = ["notes", "ai", "reviews"][idx];
        btn.classList.toggle("active", k === tab);
      });
      if (tab === "notes") {
        pane.innerHTML = `<div id="stNotesPane">${renderStageCommentsHtml(item)}</div>`;
      } else if (tab === "ai") {
        const aiC = det.aiComment;
        pane.innerHTML = aiC && aiC.body
          ? `<div class="st-md">${renderSimpleMd(aiC.body)}</div><div style="margin-top:8px;font-size:11.5px;color:var(--muted)">${fmtTimeShort(aiC.updatedAt)}</div>`
          : (item.aiTier
            ? `<div class="st-empty">${t(`该 PR 已标注 ai:${item.aiTier}（早期离线批跑仅贴标签，未发布公开评论正文）`, `Labeled ai:${item.aiTier} via offline batch run (no public comment body posted).`)}</div>`
            : `<div class="st-empty">${t("该条目暂无 AI 预筛报告", "No AI pre-screen comment on this item.")}</div>`);
      } else {
        if (item.kind === "v01_task") {
          const rl = item.riskTier && RISK_LABELS[item.riskTier];
          const issLinks = (item.linkedIssues || []).map(n => {
            const cl = String(n).replace("#", "");
            return `<a class="tag tg-vm" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/issues/${cl}">Issue #${cl} ↗</a>`;
          }).join(" ");
          const fixLinks = (item.openFixPrs || []).map(n => `<a class="tag tg-em" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/pull/${n}">Fix PR #${n} ↗</a>`).join(" ");
          pane.innerHTML = `<div style="display:flex;flex-direction:column;gap:8px;font-size:13px">
            <div>${rl ? `<span class="tag ${rl.cls}">${en ? rl.en : rl.zh}</span>` : `<span class="tag tg-em">${en ? "Baseline Clean" : "基线未触红线"}</span>`}</div>
            ${item.riskNote ? `<div style="color:var(--ink)">${escHtml(item.riskNote)}</div>` : ""}
            ${(issLinks || fixLinks) ? `<div style="display:flex;gap:6px;flex-wrap:wrap">${issLinks} ${fixLinks}</div>` : `<div style="color:var(--muted);font-size:12.5px">${t("无关联社区质疑 Issue 或待审 Fix PR", "No linked issues or fix PRs.")}</div>`}
          </div>`;
        } else {
          const hRevs = det.reviews || [];
          const hCmts = det.comments || [];
          const revBlocks = hRevs.map(r => {
            const stCls = r.state === "APPROVED" ? "tg-em" : (r.state === "CHANGES_REQUESTED" ? "tg-vm" : "tg-gr");
            const stLbl = r.state === "APPROVED" ? "Approve" : (r.state === "CHANGES_REQUESTED" ? "Changes" : "Comment");
            return `<div class="st-cmt-item"><div class="st-cmt-hd"><span>${ghUserLink(r.author, true)} <span class="tag ${stCls}">${stLbl}</span> ${r.tier ? `<span class="tag tg-gr">${escHtml(r.tier)}</span>` : ""}</span><span style="color:var(--muted);font-size:11.5px">${fmtTimeShort(r.submittedAt)}</span></div>${r.body ? `<div class="st-md" style="font-size:13px">${renderSimpleMd(r.body)}</div>` : ""}</div>`;
          });
          const cmtBlocks = hCmts.map(c => `<div class="st-cmt-item"><div class="st-cmt-hd"><span>${ghUserLink(c.author, true)} <span style="color:var(--muted)">${t("PR 留言", "Comment")}</span></span><span style="color:var(--muted);font-size:11.5px">${fmtTimeShort(c.createdAt)}</span></div><div class="st-md" style="font-size:13px">${renderSimpleMd(c.body)}</div></div>`);
          const allBlocks = [...revBlocks, ...cmtBlocks];
          pane.innerHTML = allBlocks.length ? allBlocks.join("") : `<div class="st-empty">${t("暂无审稿意见或 PR 讨论", "No reviews or PR comments yet.")}</div>`;
        }
      }
    },
    previewFile: async path => {
      if (!STAGE.loadedData) return;
      STAGE.customFilePath = path;
      STAGE.docTab = "file";
      const ent = (STAGE.loadedData.fileMap && STAGE.loadedData.fileMap.get(path)) || null;
      const fRepo = (ent && ent.repo) || STAGE.loadedData.prRepo || STAGE.loadedData.repo;
      const fRef = (ent && ent.ref) || STAGE.loadedData.prRef || STAGE.loadedData.ref;
      STAGE.loadedData.docs.custom = { path, repo: fRepo, ref: fRef, modified: Boolean(ent && ent.modified), baseRepo: ent && ent.baseRepo, baseRef: ent && ent.baseRef, text: t("正在读取文件...", "Loading file...") };
      renderStageDocPaneOnly();
      const r = await fetchTextFile(fRepo, fRef, path);
      if (STAGE.loadedData) {
        STAGE.loadedData.docs.custom = { path, repo: fRepo, ref: fRef, modified: Boolean(ent && ent.modified), baseRepo: ent && ent.baseRepo, baseRef: ent && ent.baseRef, text: r.ok ? r.text : t("无法读取该文件（可能为二进制文件）", "Could not read file (binary or unavailable).") };
        renderStageDocPaneOnly();
      }
    },
    toggleAiExpand: () => {
      STAGE.aiExpanded = !STAGE.aiExpanded;
      renderStage();
    },
    toggleFullscreen: () => {
      STAGE.fullscreen = !STAGE.fullscreen;
      renderStage();
    },
    videoFallback: loadVideoBlobFallback,
    openFeed: () => {
      COLLAB.feedOpen = true;
      renderFeedDrawer();
    },
    closeFeed: () => {
      COLLAB.feedOpen = false;
      renderFeedDrawer();
    },
    setFeedFilter: f => {
      VF.feedFilter = f;
      renderFeedDrawer();
    },
    setVote: v => {
      COLLAB.selectedVote = v;
      renderStageCommentsOnly();
    },
    submitComment,
    deleteComment: deleteOwnComment,
    submitPasscode: submitPasscodeUnlock,
    promptCustomUser,
    refreshNow: () => fetchComments(true),
    toggleDom: dk => {
      VF.domSelected = VF.domSelected === dk ? "" : dk;
      renderDomainsView();
    },
    setVF: (k, v) => {
      VF[k] = v;
      if (k.startsWith("dom")) renderDomainsView();
      else if (k.startsWith("v02")) renderV02View();
      else if (k.startsWith("v01")) renderV01View();
    },
    setVFSearch: (k, v) => {
      VF[k] = v;
      const activePh = document.activeElement && document.activeElement.placeholder;
      if (k.startsWith("dom")) renderDomainsView();
      else if (k.startsWith("v02")) renderV02View();
      else if (k.startsWith("v01")) renderV01View();
      if (activePh) {
        const inp = [...document.querySelectorAll("input[type='text']")].find(x => x.placeholder === activePh);
        if (inp) {
          inp.focus();
          const len = inp.value.length;
          inp.setSelectionRange(len, len);
        }
      }
    },
    onRenderAll: () => {
      syncCustomChip();
      updateFeedHeaderBtn();
      if (!document.getElementById("stageRoot")) return;
      const prevKey = STAGE.activeKey;
      ensureActiveStageItem();
      if (!STAGE.loadedData || STAGE.loadedData.key !== STAGE.activeKey) {
        renderStage();
        if (STAGE.activeKey) loadStageContent(false);
      } else if (prevKey !== STAGE.activeKey) {
        renderStage();
      } else {
        renderStageCommentsOnly();
      }
      renderDomainsView();
      renderV02View();
      renderV01View();
    },
    getToken: () => COLLAB.token || "",
    isUnlocked: () => Boolean(COLLAB.unlocked && COLLAB.token),
    init: async () => {
      syncCustomChip();
      updateFeedHeaderBtn();
      const tasks = [tryAutoUnlock()];
      // Only download details.json on the dedicated review page — keep homepage ultra-light!
      if (document.getElementById("stageRoot")) tasks.push(loadDetailsJson());
      await Promise.all(tasks);
      refreshAllCollabUI();
      // If homepage fell back to snapshot due to anon rate-limit, upgrade once with unlocked team token
      if (COLLAB.unlocked && COLLAB.token && typeof window.liveSync === "function" && window.__vleSyncUsedSnapshotFallback) {
        window.liveSync();
      }
    },
  };
})();
