/* VLE Internal Multi-Domain Explorer, Unified v0.2/v0.1 Pools & Realtime Encrypted Team Comments */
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
    keep:       { icon: "✅", zh: "保留/强推", en: "Keep / Strong", cls: "tg-em" },
    borderline: { icon: "⚠️", zh: "Borderline", en: "Borderline", cls: "tg-oc" },
    revise:     { icon: "🔧", zh: "需整改", en: "Needs Fix", cls: "tg-co" },
    drop:       { icon: "❌", zh: "建议淘汰", en: "Drop / Reject", cls: "tg-vm" },
    note:       { icon: "💬", zh: "纯讨论", en: "Comment", cls: "tg-gr" },
  };

  const RISK_LABELS = {
    tier1_cv:       { cls: "tg-vm", zh: "🔴 Tier1 经典CV满分", en: "🔴 Tier1 Classical CV=1.0" },
    tier1_shortcut: { cls: "tg-vm", zh: "🔴 Tier1 非视觉/音频捷径", en: "🔴 Tier1 Non-Visual Shortcut" },
    static_wrapper: { cls: "tg-oc", zh: "🟠 独立静图分类套壳", en: "🟠 Static Wrapper (§2.1#5)" },
    tier2_watch:    { cls: "tg-co", zh: "🔵 Tier2 边界观察", en: "🔵 Tier2 Watch" },
    retired:        { cls: "tg-gr", zh: "⚫ 已下线", en: "⚫ Retired in v0.2" },
  };

  // Realtime encrypted collab state
  const COLLAB = {
    vault: null,
    token: "",
    unlocked: false,
    unlockErr: "",
    etag: "",
    comments: [],           // parsed comment objects sorted chronological
    byTarget: new Map(),    // targetKey -> [comment]
    votesByTarget: new Map(), // targetKey -> { keep: [u], borderline: [u], revise: [u], drop: [u] }
    drawerOpen: false,
    drawerMode: "item",     // "item" | "feed" | "unlock"
    activeTarget: null,     // { key, title, url, sub }
    selectedVote: "note",
    posting: false,
    pollTimer: null,
    lastSyncAt: "",
  };

  // View filter state
  const VF = {
    domSelected: "",
    domStage: "all",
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

  // Meta registry so drawer always knows title/url/sub for any targetKey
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
    if (!d) return `<span class="tag tg-gr">—</span>`;
    return `<span class="tag tg-gr" style="font-family:var(--mono)" title="${escHtml(d.code + ' ' + (isEn() ? d.en : d.zh))}">${d.code}·${isEn() ? d.key : d.zh}</span>`;
  }

  function modBadge(mod) {
    const m = String(mod || "").trim();
    if (!m) return `<span style="color:var(--muted)">—</span>`;
    const map = {
      silent_video: ["tg-co", isEn() ? "Silent Video" : "静音视频"],
      audio_visual: ["tg-pu", isEn() ? "Audio-Visual" : "音视频"],
      multi_image:  ["tg-oc", isEn() ? "Multi-Image" : "多图"],
      single_image: ["tg-gr", isEn() ? "Single-Image" : "单图"],
    };
    const [cls, txt] = map[m] || ["tg-gr", m];
    return `<span class="tag ${cls}">${escHtml(txt)}</span>`;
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

  // ==================== WEBCRYPTO VAULT & GITHUB SYNC ====================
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
    COLLAB.pollTimer = setInterval(() => {
      if (COLLAB.unlocked && !document.hidden) fetchComments(false);
    }, 20000);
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
    const latestVotePerUser = new Map(); // target -> Map(userLow -> {user, vote})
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
    if (!COLLAB.unlocked || !COLLAB.token || !COLLAB.vault) return;
    const { repo, issue } = COLLAB.vault;
    const hdrs = {
      Authorization: "Bearer " + COLLAB.token,
      Accept: "application/vnd.github+json",
    };
    try {
      // Page 1 conditional ETag check when single-page; fetch up to 10 pages if >100 comments
      const all = [];
      for (let page = 1; page <= 10; page++) {
        const reqHdrs = (page === 1 && !force && COLLAB.etag) ? { ...hdrs, "If-None-Match": COLLAB.etag } : hdrs;
        const r = await fetch(`https://api.github.com/repos/${repo}/issues/${issue}/comments?per_page=100&page=${page}`, {
          headers: reqHdrs,
          cache: "no-store",
        });
        if (r.status === 304 && page === 1) {
          COLLAB.lastSyncAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
          updateFeedHeaderBtn();
          return;
        }
        if (!r.ok) throw new Error("HTTP " + r.status);
        if (page === 1) {
          const et = r.headers.get("ETag") || "";
          // Only cache page-1 ETag when everything fits in page 1
          COLLAB._tmpEtag = et;
        }
        const batch = await r.json();
        if (!Array.isArray(batch)) break;
        all.push(...batch);
        if (batch.length < 100) {
          if (page === 1 && COLLAB._tmpEtag) COLLAB.etag = COLLAB._tmpEtag;
          else COLLAB.etag = "";
          break;
        }
      }
      parseRawComments(all);
      COLLAB.lastSyncAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      updateFeedHeaderBtn();
      renderAll();
      if (COLLAB.drawerOpen) renderDrawer();
    } catch (err) {
      console.warn("Collab sync warning:", err);
    }
  }

  function effectiveAuthorHandle() {
    const custom = (localStorage.getItem("vle_custom_handle") || "").replace(/^@+/, "").trim();
    if (CURRENT_USER && CURRENT_USER !== "all") return CURRENT_USER;
    if (custom) return custom;
    return "";
  }

  async function submitComment() {
    if (COLLAB.posting) return;
    if (!COLLAB.unlocked) {
      COLLAB.drawerMode = "unlock";
      renderDrawer();
      return;
    }
    let author = effectiveAuthorHandle();
    const handleInput = document.getElementById("drwAuthorInput");
    if (handleInput && handleInput.value.trim()) {
      author = handleInput.value.replace(/^@+/, "").trim();
      localStorage.setItem("vle_custom_handle", author);
      syncCustomChip();
    }
    if (!author) {
      alert(t("请先在上方填写或选择你的名字（GitHub 用户名）再发内部批注", "Please enter or select your handle first"));
      if (handleInput) handleInput.focus();
      return;
    }
    const ta = document.getElementById("drwCommentText");
    const text = ta ? ta.value.trim() : "";
    const vote = COLLAB.selectedVote || "note";
    if (!text && vote === "note") {
      if (ta) ta.focus();
      return;
    }
    const info = COLLAB.activeTarget || {};
    if (!info.key) return;

    COLLAB.posting = true;
    renderDrawer();
    const payloadObj = {
      v: 1,
      target: info.key,
      targetTitle: info.title || info.key,
      targetUrl: info.url || "",
      author,
      vote,
      text,
      ts: new Date().toISOString(),
    };
    try {
      const { repo, issue } = COLLAB.vault;
      const r = await fetch(`https://api.github.com/repos/${repo}/issues/${issue}/comments`, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + COLLAB.token,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ body: JSON.stringify(payloadObj) }),
      });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const created = await r.json();
      COLLAB.etag = "";
      parseRawComments([
        ...COLLAB.comments.map(c => ({ id: c.id, created_at: c.ts, body: JSON.stringify({ v: 1, target: c.target, targetTitle: c.targetTitle, targetUrl: c.targetUrl, author: c.author, vote: c.vote, text: c.text, ts: c.ts }) })),
        created,
      ]);
      COLLAB.selectedVote = "note";
      COLLAB.posting = false;
      updateFeedHeaderBtn();
      renderAll();
      renderDrawer();
    } catch (e) {
      COLLAB.posting = false;
      alert(t("发送失败：", "Failed to post: ") + e.message);
      renderDrawer();
    }
  }

  async function deleteOwnComment(commentId) {
    if (!COLLAB.unlocked || !commentId) return;
    if (!confirm(t("确定删除这条内部批注吗？", "Delete this internal comment?"))) return;
    try {
      const { repo } = COLLAB.vault;
      const r = await fetch(`https://api.github.com/repos/${repo}/issues/comments/${commentId}`, {
        method: "DELETE",
        headers: {
          Authorization: "Bearer " + COLLAB.token,
          Accept: "application/vnd.github+json",
        },
      });
      if (!r.ok && r.status !== 204) throw new Error("HTTP " + r.status);
      COLLAB.etag = "";
      const rest = COLLAB.comments.filter(c => c.id !== commentId);
      parseRawComments(rest.map(c => ({
        id: c.id,
        created_at: c.ts,
        body: JSON.stringify({ v: 1, target: c.target, targetTitle: c.targetTitle, targetUrl: c.targetUrl, author: c.author, vote: c.vote, text: c.text, ts: c.ts }),
      })));
      updateFeedHeaderBtn();
      renderAll();
      renderDrawer();
    } catch (e) {
      alert(t("删除失败：", "Delete failed: ") + e.message);
    }
  }

  async function submitPasscodeUnlock() {
    const inp = document.getElementById("drwPassInput");
    const pw = inp ? inp.value.trim() : "";
    if (!pw) return;
    try {
      const tok = await decryptVaultWithPasscode(pw);
      COLLAB.token = tok;
      COLLAB.unlocked = true;
      COLLAB.unlockErr = "";
      localStorage.setItem("vle_internal_passcode", pw);
      await fetchComments(true);
      startPolling();
      COLLAB.drawerMode = COLLAB.activeTarget ? "item" : "feed";
      updateFeedHeaderBtn();
      renderAll();
      renderDrawer();
    } catch (_) {
      COLLAB.unlockErr = t("口令不正确，请核对群内团队口令重试", "Incorrect team passcode — please try again");
      renderDrawer();
    }
  }

  // ==================== INLINE COMMENT/VOTE CELL BUILDER ====================
  function collabCellHtml(targetKey, title, url, sub) {
    regTarget(targetKey, { title: title || targetKey, url: url || "", sub: sub || "" });
    const list = COLLAB.byTarget.get(targetKey) || [];
    const votes = COLLAB.votesByTarget.get(targetKey) || null;
    const pills = [];
    if (votes) {
      for (const k of ["keep", "borderline", "revise", "drop"]) {
        const arr = votes[k] || [];
        if (arr.length) {
          const vm = VOTE_META[k];
          pills.push(`<span class="tag ${vm.cls}" title="${escHtml(arr.map(u => '@' + u).join(', '))}">${vm.icon}${arr.length}</span>`);
        }
      }
    }
    const cnt = list.length;
    const last = cnt ? list[cnt - 1] : null;
    const tip = last ? `@${last.author}: ${last.text || VOTE_META[last.vote].zh}` : t("点击添加内部私密批注/投票", "Click to add internal note or vote");
    const btnCls = cnt ? "cbtn has" : "cbtn";
    const safeKey = escHtml(targetKey).replace(/'/g, "\\'");
    return `<div class="collab-cell" onclick="event.stopPropagation();window.VLECollab.openTarget('${safeKey}')" title="${escHtml(tip)}">
      ${pills.join("")}
      <button type="button" class="${btnCls}">💬 ${cnt || t("批注", "Note")}</button>
    </div>`;
  }

  function hasConflictVote(targetKey) {
    const v = COLLAB.votesByTarget.get(targetKey);
    if (!v) return false;
    const pos = (v.keep || []).length + (v.borderline || []).length;
    const neg = (v.drop || []).length + (v.revise || []).length;
    return pos > 0 && neg > 0;
  }

  function matchesTalkFilter(targetKey, f) {
    if (!f) return true;
    const list = COLLAB.byTarget.get(targetKey) || [];
    const v = COLLAB.votesByTarget.get(targetKey);
    if (f === "commented") return list.length > 0;
    if (f === "conflict") return hasConflictVote(targetKey);
    if (f === "keep") return Boolean(v && v.keep && v.keep.length);
    if (f === "borderline") return Boolean(v && v.borderline && v.borderline.length);
    if (f === "revise") return Boolean(v && v.revise && v.revise.length);
    if (f === "drop") return Boolean(v && v.drop && v.drop.length);
    return true;
  }

  // ==================== RIGHT-SIDE DRAWER & TEAM FEED ====================
  function openTarget(targetKey) {
    const info = TARGET_REGISTRY.get(targetKey) || { key: targetKey, title: targetKey, url: "", sub: "" };
    COLLAB.activeTarget = info;
    COLLAB.drawerOpen = true;
    COLLAB.drawerMode = COLLAB.unlocked ? "item" : "unlock";
    renderDrawer();
  }

  function openFeed() {
    COLLAB.drawerOpen = true;
    COLLAB.drawerMode = COLLAB.unlocked ? "feed" : "unlock";
    renderDrawer();
  }

  function closeDrawer() {
    COLLAB.drawerOpen = false;
    renderDrawer();
  }

  function setVote(v) {
    COLLAB.selectedVote = v;
    renderDrawer();
  }

  function updateFeedHeaderBtn() {
    const btn = document.getElementById("teamFeedBtn");
    if (!btn) return;
    const en = isEn();
    if (!COLLAB.unlocked) {
      btn.innerHTML = `🔒 ${en ? "Internal Notes" : "内部批注"}`;
      btn.classList.remove("btn-dark");
    } else {
      const n = COLLAB.comments.length;
      btn.innerHTML = `💬 ${en ? `Team Notes (${n})` : `团队批注 (${n})`}`;
    }
  }

  function fmtTimeShort(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString([], { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  function renderDrawer() {
    const root = document.getElementById("collabDrawerRoot");
    if (!root) return;
    if (!COLLAB.drawerOpen) {
      root.innerHTML = "";
      return;
    }
    const en = isEn();
    const curHandle = effectiveAuthorHandle();

    let bodyHtml = "";
    if (COLLAB.drawerMode === "unlock") {
      bodyHtml = `
        <div class="drw-box">
          <div style="font-weight:700;font-size:15px;margin-bottom:6px">🔒 ${en ? "Unlock Private Team Notes & Votes" : "输入群内口令解锁内部私密批注"}</div>
          <div style="color:var(--ink2);font-size:13px;margin-bottom:12px">
            ${en
              ? "All comments & votes are stored in a dedicated private repo (invisible to public PR authors). Enter the team passcode once — no personal GitHub token needed."
              : "所有讨论与去留表决均加密存入内部专属私有库（外部投稿作者完全不可见）。只需输入一次团队口令，无需配置个人 GitHub Token。"}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input id="drwPassInput" type="password" placeholder="${en ? "Enter team passcode..." : "输入团队内部口令..."}" style="flex:1;min-width:180px;padding:8px 11px;font-size:13.5px" onkeydown="if(event.key==='Enter')window.VLECollab.submitPasscode()" />
            <button class="btn btn-dark" onclick="window.VLECollab.submitPasscode()">${en ? "Unlock" : "解锁进入"}</button>
          </div>
          ${COLLAB.unlockErr ? `<div style="color:var(--vm);font-weight:600;margin-top:8px">${escHtml(COLLAB.unlockErr)}</div>` : ""}
        </div>`;
    } else if (COLLAB.drawerMode === "feed") {
      const all = [...COLLAB.comments].reverse();
      const filtered = all.filter(c => {
        if (VF.feedFilter === "conflict") return hasConflictVote(c.target);
        if (VF.feedFilter !== "all") return c.vote === VF.feedFilter;
        return true;
      });
      bodyHtml = `
        <div class="toolbar" style="margin-bottom:12px">
          ${[
            ["all", en ? "All" : "全部动态"],
            ["conflict", en ? "⚡ Split Votes" : "⚡ 团队有分歧"],
            ["keep", "✅ Keep"],
            ["borderline", "⚠️ BL"],
            ["revise", "🔧 Fix"],
            ["drop", "❌ Drop"],
          ].map(([k, lbl]) => `<button class="fchip ${VF.feedFilter === k ? "active" : ""}" onclick="window.VLECollab.setFeedFilter('${k}')">${lbl}</button>`).join("")}
          <button class="btn" style="margin-left:auto" onclick="window.VLECollab.refreshNow()">↻ ${en ? "Sync" : "同步"}</button>
        </div>
        <div class="drw-list">
          ${filtered.map(c => {
            const vm = VOTE_META[c.vote] || VOTE_META.note;
            const reg = TARGET_REGISTRY.get(c.target) || {};
            const title = reg.title || c.targetTitle || c.target;
            const safeKey = escHtml(c.target).replace(/'/g, "\\'");
            return `<div class="drw-cmt" style="cursor:pointer" onclick="window.VLECollab.openTarget('${safeKey}')">
              <div class="drw-cmt-hd">
                <span><b>@${escHtml(c.author)}</b> <span class="tag ${vm.cls}">${vm.icon} ${en ? vm.en : vm.zh}</span></span>
                <span style="color:var(--muted);font-size:12px">${fmtTimeShort(c.ts)}</span>
              </div>
              <div style="font-size:12.5px;font-weight:600;color:var(--co);margin:3px 0">${escHtml(c.target)} · ${escHtml(title)}</div>
              ${c.text ? `<div class="drw-cmt-txt">${escHtml(c.text)}</div>` : ""}
            </div>`;
          }).join("") || `<div style="text-align:center;color:var(--muted);padding:28px">${en ? "No internal comments yet — click 💬 on any task or PR row to start!" : "暂无内部批注 —— 点击任意题目或 PR 右侧的 💬 即可发起讨论与投票"}</div>`}
        </div>`;
    } else {
      const info = COLLAB.activeTarget || { key: "", title: "", url: "", sub: "" };
      const list = COLLAB.byTarget.get(info.key) || [];
      const votes = COLLAB.votesByTarget.get(info.key) || { keep: [], borderline: [], revise: [], drop: [] };
      const voteSummary = ["keep", "borderline", "revise", "drop"].map(k => {
        const arr = votes[k] || [];
        if (!arr.length) return "";
        const vm = VOTE_META[k];
        return `<div style="font-size:12.5px"><span class="tag ${vm.cls}">${vm.icon} ${en ? vm.en : vm.zh} (${arr.length})</span> ${arr.map(u => ghUserLink(u, true)).join(" ")}</div>`;
      }).filter(Boolean).join("");

      bodyHtml = `
        <div class="drw-box" style="margin-bottom:12px">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
            <div>
              <div style="font-family:var(--mono);font-size:12px;color:var(--muted)">${escHtml(info.key)}</div>
              <div style="font-weight:700;font-size:15px;margin-top:2px">${escHtml(info.title || info.key)}</div>
            </div>
            ${info.url ? `<a class="btn" target="_blank" rel="noopener" href="${escHtml(info.url)}">GitHub ↗</a>` : ""}
          </div>
          ${info.sub ? `<div style="font-size:12.5px;color:var(--ink2);margin-top:6px">${info.sub}</div>` : ""}
          ${voteSummary ? `<div style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--line);display:flex;flex-direction:column;gap:5px">${voteSummary}</div>` : ""}
        </div>

        <div class="drw-list" style="margin-bottom:14px">
          ${list.map(c => {
            const vm = VOTE_META[c.vote] || VOTE_META.note;
            const canDel = curHandle && curHandle.toLowerCase() === c.author.toLowerCase();
            return `<div class="drw-cmt">
              <div class="drw-cmt-hd">
                <span>${ghUserLink(c.author, true)} <span class="tag ${vm.cls}">${vm.icon} ${en ? vm.en : vm.zh}</span></span>
                <span style="display:inline-flex;align-items:center;gap:8px;color:var(--muted);font-size:12px">
                  ${fmtTimeShort(c.ts)}
                  ${canDel ? `<button type="button" class="link-del" onclick="window.VLECollab.deleteComment(${c.id})">${en ? "Delete" : "删除"}</button>` : ""}
                </span>
              </div>
              ${c.text ? `<div class="drw-cmt-txt">${escHtml(c.text)}</div>` : ""}
            </div>`;
          }).join("") || `<div style="text-align:center;color:var(--muted);padding:18px;background:var(--paper);border-radius:8px">${en ? "No notes on this item yet. Cast a vote or leave a note below." : "该项暂无内部讨论，在下方选态度或写一句批注即可"}</div>`}
        </div>

        <div class="drw-compose">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap">
            <span style="font-size:12.5px;font-weight:700">${en ? "My Handle:" : "我的署名："}</span>
            <input id="drwAuthorInput" type="text" value="${escHtml(curHandle)}" placeholder="${en ? "Your GitHub handle (e.g. joeyyhu)" : "输入你的 GitHub ID（如 joeyyhu）"}" style="flex:1;min-width:160px;padding:5px 9px;font-size:13px" />
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
            ${Object.entries(VOTE_META).map(([k, vm]) => `
              <button type="button" class="fchip ${COLLAB.selectedVote === k ? "active" : ""}" onclick="window.VLECollab.setVote('${k}')">${vm.icon} ${en ? vm.en : vm.zh}</button>
            `).join("")}
          </div>
          <textarea id="drwCommentText" rows="3" placeholder="${en ? "Internal note (invisible to external PR author; Cmd/Ctrl+Enter to post)..." : "写内部批注（仅团队可见，不会发到外部作者 PR；按 Cmd/Ctrl+Enter 发送）..."}" onkeydown="if((event.metaKey||event.ctrlKey)&&event.key==='Enter')window.VLECollab.submitComment()"></textarea>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px">
            <span style="font-size:12px;color:var(--muted)">🔒 ${en ? "Private store" : "仅内部可见"} ${COLLAB.lastSyncAt ? `· ${COLLAB.lastSyncAt}` : ""}</span>
            <button type="button" class="btn btn-dark" ${COLLAB.posting ? "disabled" : ""} onclick="window.VLECollab.submitComment()">${COLLAB.posting ? (en ? "Posting..." : "发送中...") : (en ? "Post Internal Note" : "发送内部批注")}</button>
          </div>
        </div>`;
    }

    root.innerHTML = `
      <div class="drw-backdrop" onclick="window.VLECollab.closeDrawer()"></div>
      <aside class="drw-panel" onclick="event.stopPropagation()">
        <div class="drw-top">
          <div style="display:flex;gap:8px;align-items:center">
            <button type="button" class="fchip ${COLLAB.drawerMode === "item" && COLLAB.activeTarget ? "active" : ""}" ${COLLAB.activeTarget ? `onclick="window.VLECollab.switchDrawerMode('item')"` : "disabled"}>${en ? "Current Item" : "当前条目"}</button>
            <button type="button" class="fchip ${COLLAB.drawerMode === "feed" ? "active" : ""}" onclick="window.VLECollab.switchDrawerMode('feed')">${en ? `All Team Notes (${COLLAB.comments.length})` : `全部团队动态 (${COLLAB.comments.length})`}</button>
          </div>
          <button type="button" class="btn" onclick="window.VLECollab.closeDrawer()">✕</button>
        </div>
        <div class="drw-scroll">${bodyHtml}</div>
      </aside>`;
  }

  // ==================== UNIFIED CORPUS BUILDER (ALL POOLS + 12 DOMAINS) ====================
  function buildUnifiedItems() {
    const items = [];
    const v01 = STATE.v01_tasks || [];
    const v02Branch = STATE.v02_branch_tasks || [];
    const prs = STATE.prs || [];

    v01.forEach(t => {
      const dk = t.domainKey || inferDomKey(t.task_id, "");
      items.push({
        key: `TASK:${t.task_id}`,
        pool: t.activeInV02 === false ? "v01_retired" : "v01",
        poolOrder: 4,
        taskId: t.task_id,
        title: t.task_id,
        domainKey: dk,
        capability: t.capability || "",
        modality: t.modality || "",
        sourcePlatform: t.sourcePlatform || "",
        author: t.auditor || "",
        url: `https://github.com/${REPO}/tree/main/tasks/${t.task_id}`,
        aiTier: "",
        riskTier: t.riskTier || "",
        riskNote: t.riskNote || "",
        linkedIssues: t.linked_issues || [],
        raw: t,
      });
    });

    v02Branch.forEach(b => {
      const dk = b.domainKey || inferDomKey(b.task_id, "");
      items.push({
        key: b.prNumber ? `PR#${b.prNumber}` : `TASK:${b.task_id}`,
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
        author: b.author || "",
        url: b.prUrl || b.treeUrl,
        treeUrl: b.treeUrl,
        aiTier: "",
        watchNote: b.watchNote || "",
        raw: b,
      });
    });

    prs.forEach(p => {
      if (p.draft) return;
      const c = classifyPR(p);
      if (c !== "new") return;
      const L = lbls(p), m = prMeta(p);
      const dk = p.domainKey || inferDomKey(p.taskId, p.title);
      let pool = "open_0_2";
      let poolOrder = 2;
      if (L.includes("v0.2-candidate") || L.includes("ready-to-merge") || m.cnt >= 2) {
        pool = L.includes("v0.2-borderline") ? "v02_bl" : "v02_strong";
        poolOrder = 0;
      } else if (L.includes("waiting-on-author")) {
        pool = "waiting_author";
        poolOrder = 3;
      } else if (m.cnt === 1) {
        pool = "open_1_2";
        poolOrder = 1.5;
      }
      items.push({
        key: `PR#${p.number}`,
        pool,
        poolSub: "open_pr",
        poolOrder,
        prNumber: p.number,
        taskId: p.taskId || "",
        title: p.title,
        domainKey: dk,
        capability: p.capability || "",
        modality: p.modality || "",
        sourcePlatform: p.sourcePlatform || "",
        author: p.author || "",
        url: ghItemUrl(p, "PR"),
        aiTier: p.aiTier || "",
        isBorderline: L.includes("v0.2-borderline"),
        approvals: m.cnt,
        reviewers: [...m.appr, ...m.req],
        raw: p,
      });
    });

    return items;
  }

  // ==================== VIEW 2: 12-DOMAIN EXPLORER ====================
  function renderDomainsView() {
    const el = document.getElementById("view-domains");
    if (!el) return;
    const en = isEn();
    const allItems = buildUnifiedItems();

    // Update top nav badge
    const navBadge = document.getElementById("navDomCnt");
    if (navBadge) navBadge.textContent = "12";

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

      if (it.pool !== "v01_retired" && it.pool !== "waiting_author") {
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
      const domTarget = `DOM:${d.key}`;
      const domCmts = (COLLAB.byTarget.get(domTarget) || []).length;
      regTarget(domTarget, { title: `${d.code} ${en ? d.en : d.zh}`, sub: en ? "Domain-wide curation & balance notes" : "学科整体均衡度与选题讨论" });
      return `<div class="dom-card ${act}" onclick="window.VLECollab.toggleDom('${d.key}')">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
          <div><span style="font-family:var(--mono);font-weight:700;color:var(--muted)">${d.code}</span> <b>${en ? d.en : d.zh}</b></div>
          <button type="button" class="cbtn ${domCmts ? "has" : ""}" onclick="event.stopPropagation();window.VLECollab.openTarget('${domTarget}')">💬${domCmts ? " " + domCmts : ""}</button>
        </div>
        <div style="display:flex;gap:10px;margin:7px 0 6px;font-size:12.5px;flex-wrap:wrap">
          <span>v0.1: <b>${s.v01}</b></span>
          <span style="color:var(--em)">v0.2池: <b>${v02Tot}</b> <span style="font-size:11.5px">(${s.v02_strong}S+${s.v02_bl}B)</span></span>
          <span style="color:var(--co)">${en ? "InRev" : "在审"}: <b>${revTot}</b>${s.open_1_2 ? ` <span style="color:var(--oc)">(1/2:${s.open_1_2})</span>` : ""}</span>
        </div>
        <div class="wl-track" style="height:10px;margin-bottom:6px">
          ${s.v01 ? `<div class="wl-seg" style="width:${(s.v01/mx*100).toFixed(1)}%;background:#6d28d9"></div>` : ""}
          ${s.v02_strong ? `<div class="wl-seg" style="width:${(s.v02_strong/mx*100).toFixed(1)}%;background:#0f765a"></div>` : ""}
          ${s.v02_bl ? `<div class="wl-seg" style="width:${(s.v02_bl/mx*100).toFixed(1)}%;background:#d97706"></div>` : ""}
          ${revTot ? `<div class="wl-seg" style="width:${(revTot/mx*100).toFixed(1)}%;background:#1d4ed8"></div>` : ""}
          ${s.waiting_author ? `<div class="wl-seg" style="width:${(s.waiting_author/mx*100).toFixed(1)}%;background:#cbd5e1"></div>` : ""}
        </div>
        <div style="font-size:11.5px;color:var(--muted);display:flex;justify-content:space-between">
          <span>I:${s.cap1} · II:${s.cap2} · III:${s.cap3}</span>
          <span>🎬${s.vid} · 🔊${s.av} · 🖼️${s.img}</span>
        </div>
      </div>`;
    }).join("");

    const filtered = allItems.filter(it => {
      if (VF.domSelected && it.domainKey !== VF.domSelected) return false;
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

    el.innerHTML = `
      <section class="section">
        <div class="sec-hd">
          <h2 class="sec-title">${en ? "12-Domain Panorama (v0.1 + v0.2 Candidate Pool + Live Review Queue)" : "12 学科全景矩阵（v0.1 存量 + v0.2 候选池 + 实时在审队列）"}</h2>
          <div class="wl-legend">
            <span class="wl-lg"><span class="wl-dot" style="background:#6d28d9"></span>v0.1</span>
            <span class="wl-lg"><span class="wl-dot" style="background:#0f765a"></span>v0.2 Strong</span>
            <span class="wl-lg"><span class="wl-dot" style="background:#d97706"></span>v0.2 Borderline</span>
            <span class="wl-lg"><span class="wl-dot" style="background:#1d4ed8"></span>${en ? "In Review" : "在审"}</span>
            <span class="wl-lg"><span class="wl-dot" style="background:#cbd5e1"></span>${en ? "Wait Author" : "待作者改"}</span>
          </div>
        </div>
        <div class="dom-grid">${cardsHtml}</div>
      </section>

      <section class="section">
        <div class="sec-hd">
          <h2 class="sec-title">${VF.domSelected ? `${DOM_MAP[VF.domSelected].code} ${en ? DOM_MAP[VF.domSelected].en : DOM_MAP[VF.domSelected].zh} · ` : ""}${en ? `Multi-Dimension Task Explorer (${filtered.length})` : `多维交叉检索明细（共 ${filtered.length} 项）`}</h2>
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
            <option value="conflict" ${VF.domTalk === "conflict" ? "selected" : ""}>${en ? "⚡ Split Votes" : "⚡ 团队有分歧"}</option>
            <option value="keep" ${VF.domTalk === "keep" ? "selected" : ""}>✅ Keep</option>
            <option value="drop" ${VF.domTalk === "drop" ? "selected" : ""}>❌ Drop</option>
          </select>
          <input type="text" value="${escHtml(VF.domQ)}" placeholder="${en ? "Search task ID / title / author / source..." : "搜 task_id / 标题 / 作者 / 数据源..."}" oninput="window.VLECollab.setVFSearch('domQ',this.value)" style="min-width:200px" />
        </div>
        <div class="tbl-wrap" style="max-height:560px">
          <table>
            <thead>
              <tr>
                <th>${en ? "Stage / Pool" : "池子 / 阶段"}</th>
                <th>${en ? "Domain" : "学科"}</th>
                <th>${en ? "Cap / Modality" : "能力与模态"}</th>
                <th>${en ? "Task / PR" : "题目 / PR"}</th>
                <th>${en ? "Author / Source" : "作者 / 来源"}</th>
                <th>${en ? "Team Notes" : "内部批注"}</th>
              </tr>
            </thead>
            <tbody id="domExplorerBody">
              ${filtered.slice(0, 260).map(it => {
                const subInfo = `${domBadge(it.domainKey)} ${modBadge(it.modality)} <span class="tag tg-gr">${escHtml(capShort(it.capability))}</span>`;
                const extraWarn = it.riskTier && RISK_LABELS[it.riskTier]
                  ? ` <span class="tag ${RISK_LABELS[it.riskTier].cls}" title="${escHtml(it.riskNote)}">${en ? RISK_LABELS[it.riskTier].en : RISK_LABELS[it.riskTier].zh}</span>`
                  : (it.watchNote ? ` <span class="tag tg-oc" title="${escHtml(it.watchNote)}">⚠️ ${t("终选观察", "Watch")}</span>` : "");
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

  // ==================== VIEW 3: UNIFIED v0.2 CANDIDATE POOL ====================
  function getV02Candidates() {
    const out = [];
    (STATE.prs || []).forEach(p => {
      if (p.draft || classifyPR(p) !== "new") return;
      const L = lbls(p), m = prMeta(p);
      if (!(L.includes("v0.2-candidate") || L.includes("ready-to-merge") || m.cnt >= 2)) return;
      const isBl = L.includes("v0.2-borderline");
      out.push({
        key: `PR#${p.number}`,
        origin: "open_pool",
        tier: isBl ? "borderline" : "strong",
        prNumber: p.number,
        taskId: p.taskId || "",
        title: p.title,
        domainKey: p.domainKey || inferDomKey(p.taskId, p.title),
        capability: p.capability || "",
        modality: p.modality || "",
        sourcePlatform: p.sourcePlatform || "",
        author: p.author || "",
        approvals: m.appr,
        url: ghItemUrl(p, "PR"),
        watchNote: "",
      });
    });
    (STATE.v02_branch_tasks || []).forEach(b => {
      out.push({
        key: b.prNumber ? `PR#${b.prNumber}` : `TASK:${b.task_id}`,
        origin: "branch",
        tier: b.tier === "borderline" ? "borderline" : "strong",
        prNumber: b.prNumber,
        taskId: b.task_id,
        title: b.task_id,
        domainKey: b.domainKey || inferDomKey(b.task_id, ""),
        capability: b.capability || "",
        modality: b.modality || "",
        sourcePlatform: b.sourcePlatform || "",
        author: b.author || "",
        approvals: [],
        url: b.prUrl || b.treeUrl,
        treeUrl: b.treeUrl,
        watchNote: b.watchNote || "",
      });
    });
    return out;
  }

  function renderV02View() {
    const el = document.getElementById("view-v02");
    if (!el) return;
    const en = isEn();
    const list = getV02Candidates();
    const navBadge = document.getElementById("navV02Cnt");
    if (navBadge) navBadge.textContent = String(list.length);

    const openCnt = list.filter(x => x.origin === "open_pool").length;
    const branchCnt = list.filter(x => x.origin === "branch").length;
    const strongCnt = list.filter(x => x.tier === "strong").length;
    const blCnt = list.filter(x => x.tier === "borderline").length;
    const votedCnt = list.filter(x => COLLAB.votesByTarget.has(x.key) || (COLLAB.byTarget.get(x.key) || []).length > 0).length;

    const filtered = list.filter(x => {
      if (VF.v02Tier !== "all" && x.tier !== VF.v02Tier) return false;
      if (VF.v02Src !== "all" && x.origin !== VF.v02Src) return false;
      if (VF.v02Dom && x.domainKey !== VF.v02Dom) return false;
      if (VF.v02Mod && x.modality !== VF.v02Mod) return false;
      if (!matchesTalkFilter(x.key, VF.v02Talk)) return false;
      if (VF.v02Q && !`${x.key} ${x.taskId} ${x.title} ${x.author} ${x.sourcePlatform}`.toLowerCase().includes(VF.v02Q.toLowerCase())) return false;
      return true;
    });

    el.innerHTML = `
      <div class="stats-meta-bar">
        <span><b>${en ? "New Non-Merge Candidate Policy Active:" : "新题「过审不提前 Merge」候选池机制已启用："}</b> ${en ? "2/2 approved new tasks stay Open with label <code>v0.2-candidate</code>; earlier 14 staged tasks live on branch <code>v0.2-candidates</code>. Final selection merges into <code>main</code> for v0.2.0." : "新题满 2/2 后保持 Open 并打标 <code>v0.2-candidate</code>（不提前点 Merge，避免误解）；此前已合入的 14 道暂存于 <code>v0.2-candidates</code> 分支。终选通过后一次性合入 <code>main</code> 发正式版。"}</span>
      </div>
      <div class="stats-kpi-row">
        <div class="stats-kpi"><div class="sk-k">${en ? "Total v0.2 Candidates" : "v0.2 候选总池"}</div><div class="sk-v">${list.length}</div><div class="sk-s">${en ? `${openCnt} Open Pool + ${branchCnt} Branch` : `Open 池 ${openCnt} + 暂存分支 ${branchCnt}`}</div></div>
        <div class="stats-kpi"><div class="sk-k">Strong Accept</div><div class="sk-v" style="color:var(--em)">${strongCnt}</div><div class="sk-s">${en ? "Primary release candidates" : "优先收录候选"}</div></div>
        <div class="stats-kpi"><div class="sk-k">Borderline</div><div class="sk-v" style="color:var(--oc)">${blCnt}</div><div class="sk-s">${en ? "Comparative selection pool" : "发版前横向择优备选"}</div></div>
        <div class="stats-kpi"><div class="sk-k">${en ? "Team Discussed / Voted" : "已有内部表决/批注"}</div><div class="sk-v" style="color:var(--co)">${votedCnt} / ${list.length}</div><div class="sk-s">${en ? "Click 💬 on any row to vote" : "点右侧 💬 即可投保留/淘汰票"}</div></div>
      </div>
      <section class="section">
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
            <option value="conflict" ${VF.v02Talk === "conflict" ? "selected" : ""}>${en ? "⚡ Split Votes" : "⚡ 有分歧"}</option>
            <option value="drop" ${VF.v02Talk === "drop" ? "selected" : ""}>❌ Drop</option>
          </select>
          <input type="text" value="${escHtml(VF.v02Q)}" placeholder="${en ? "Search candidate task / author..." : "搜候选题目 / 作者..."}" oninput="window.VLECollab.setVFSearch('v02Q',this.value)" />
        </div>
        <div class="tbl-wrap" style="max-height:580px">
          <table>
            <thead>
              <tr>
                <th>PR / ID</th>
                <th>${en ? "Pool & Tier" : "池位与档位"}</th>
                <th>${en ? "Domain & Modality" : "学科与模态"}</th>
                <th>${en ? "Task & Watch Notes" : "题目与终选提示"}</th>
                <th>${en ? "Author" : "作者"}</th>
                <th>${en ? "Team Vote & Notes" : "全员表决与批注"}</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(x => {
                const tierTag = x.tier === "strong" ? `<span class="tag tg-em">Strong</span>` : `<span class="tag tg-oc">Borderline</span>`;
                const locTag = x.origin === "open_pool"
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
                    ${x.watchNote ? `<div style="margin-top:4px"><span class="tag tg-oc">⚠️ ${escHtml(x.watchNote)}</span></div>` : ""}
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

  // ==================== VIEW 4: UPGRADED v0.1 122-TASK AUDIT ====================
  function renderV01View() {
    const el = document.getElementById("view-v01");
    if (!el) return;
    const en = isEn();
    const tasks = STATE.v01_tasks || [];
    const navBadge = document.getElementById("navV01Cnt");
    if (navBadge) navBadge.textContent = String(tasks.length || 122);

    const t1Cnt = tasks.filter(t => t.riskTier === "tier1_cv" || t.riskTier === "tier1_shortcut").length;
    const wrapCnt = tasks.filter(t => t.riskTier === "static_wrapper").length;
    const issCnt = tasks.filter(t => (t.linked_issues || []).length > 0).length;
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
      if (VF.v01Risk === "issues" && !(t.linked_issues || []).length) return false;
      if (VF.v01Risk === "retired" && t.activeInV02 !== false && t.riskTier !== "retired") return false;
      if (!matchesTalkFilter(k, VF.v01Vote)) return false;
      if (VF.v01Q && !`${t.task_id} ${t.domain} ${t.sourcePlatform || ""} ${t.riskNote || ""} ${t.auditor || ""}`.toLowerCase().includes(VF.v01Q.toLowerCase())) return false;
      return true;
    });

    el.innerHTML = `
      <div class="stats-kpi-row">
        <div class="stats-kpi"><div class="sk-k">${en ? "Frozen v0.1 Corpus" : "v0.1 冻结基准总题数"}</div><div class="sk-v">${tasks.length}</div><div class="sk-s">${en ? "main stays frozen; retirements apply to v0.2" : "main 保持冻结，淘汰/整改在 v0.2 生效"}</div></div>
        <div class="stats-kpi"><div class="sk-k">${en ? "Tier 1 CV / Shortcut Hits" : "Tier 1 经典CV/非视觉捷径"}</div><div class="sk-v" style="color:var(--vm)">${t1Cnt}</div><div class="sk-s">${en ? "Verified reward=1 via template/audio/packet" : "已实证通用CV或纯音频/包大小满分"}</div></div>
        <div class="stats-kpi"><div class="sk-k">${en ? "Static Classification Wrappers" : "独立静图分类/检测套壳"}</div><div class="sk-v" style="color:var(--oc)">${wrapCnt}</div><div class="sk-s">${en ? "Flagged under §2.1 #5 rule" : "撞本轮 §2.1 #5 独立静图套壳原则"}</div></div>
        <div class="stats-kpi"><div class="sk-k">${en ? "Community Flagged / Voted" : "社区点名 / 已内部表决"}</div><div class="sk-v" style="color:var(--co)">${issCnt} / ${discussedCnt}</div><div class="sk-s">${en ? "Click 💬 to vote Keep / Revise / Drop" : "无需改 CSV，点右侧 💬 直接投票批注"}</div></div>
      </div>

      <section class="section">
        <div class="toolbar">
          ${[
            ["all", en ? `All (${tasks.length})` : `全部 (${tasks.length})`],
            ["tier1", en ? `🔴 Tier 1 (${t1Cnt})` : `🔴 Tier1 硬伤 (${t1Cnt})`],
            ["wrapper", en ? `🟠 Static Wrapper (${wrapCnt})` : `🟠 静图套壳 (${wrapCnt})`],
            ["issues", en ? `Community Issues (${issCnt})` : `有社区 Issue (${issCnt})`],
            ["tier2", en ? "🔵 Tier 2 Watch" : "🔵 Tier2 观察"],
            ["retired", en ? "⚫ Retired" : "⚫ 已下线"],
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
            <option value="conflict" ${VF.v01Vote === "conflict" ? "selected" : ""}>${en ? "⚡ Split Votes" : "⚡ 意见有分歧"}</option>
            <option value="keep" ${VF.v01Vote === "keep" ? "selected" : ""}>✅ Keep</option>
            <option value="revise" ${VF.v01Vote === "revise" ? "selected" : ""}>🔧 Revise</option>
            <option value="drop" ${VF.v01Vote === "drop" ? "selected" : ""}>❌ Drop</option>
          </select>
          <input type="text" value="${escHtml(VF.v01Q)}" placeholder="${en ? "Search task_id / risk / source..." : "搜题目 ID / 风险原因 / 数据源..."}" oninput="window.VLECollab.setVFSearch('v01Q',this.value)" />
        </div>
        <div class="tbl-wrap" style="max-height:600px">
          <table>
            <thead>
              <tr>
                <th>Task ID</th>
                <th>${en ? "Domain & Modality" : "学科与模态"}</th>
                <th>${en ? "Audit Risk & Principle Check" : "本轮新原则体检扫描结论"}</th>
                <th>${en ? "Issues / Fix PRs" : "关联 Issue / 修复 PR"}</th>
                <th>${en ? "Team Vote & Notes" : "全员表决与批注"}</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(t => {
                const dk = t.domainKey || inferDomKey(t.task_id);
                const rl = t.riskTier && RISK_LABELS[t.riskTier];
                const issLinks = (t.linked_issues || []).map(n => {
                  const cl = String(n).replace("#", "");
                  return `<a class="tag tg-vm" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/issues/${cl}">#${cl}</a>`;
                }).join(" ");
                const fixLinks = (t.open_fix_prs || []).map(n => `<a class="tag tg-em" style="text-decoration:none" target="_blank" rel="noopener" href="https://github.com/${REPO}/pull/${n}">Fix#${n}</a>`).join(" ");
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
                  <td>${issLinks || fixLinks ? `${issLinks} ${fixLinks}` : "—"}</td>
                  <td>${collabCellHtml(`TASK:${t.task_id}`, t.task_id, url, escHtml(t.riskNote || `${t.domain} · ${t.modality}`))}</td>
                </tr>`;
              }).join("") || `<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:20px">${t("无匹配任务", "No matching tasks")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>`;
  }

  // ==================== CUSTOM HANDLE CHIP ====================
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
    openFeed,
    closeDrawer,
    setVote,
    submitComment,
    deleteComment: deleteOwnComment,
    submitPasscode: submitPasscodeUnlock,
    promptCustomUser,
    refreshNow: () => fetchComments(true),
    switchDrawerMode: m => {
      COLLAB.drawerMode = COLLAB.unlocked ? m : "unlock";
      renderDrawer();
    },
    setFeedFilter: f => {
      VF.feedFilter = f;
      renderDrawer();
    },
    toggleDom: dk => {
      VF.domSelected = VF.domSelected === dk ? "" : dk;
      renderDomainsView();
    },
    setVF: (k, v) => {
      VF[k] = v;
      if (CURRENT_VIEW === "domains") renderDomainsView();
      else if (CURRENT_VIEW === "v02") renderV02View();
      else if (CURRENT_VIEW === "v01") renderV01View();
    },
    setVFSearch: (k, v) => {
      VF[k] = v;
      // Avoid destroying input focus by updating in place or keeping cursor
      const activeId = document.activeElement && document.activeElement.placeholder;
      if (CURRENT_VIEW === "domains") renderDomainsView();
      else if (CURRENT_VIEW === "v02") renderV02View();
      else if (CURRENT_VIEW === "v01") renderV01View();
      if (activeId) {
        const inp = [...document.querySelectorAll("input[type='text']")].find(x => x.placeholder === activeId);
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
      // Keep top nav counts updated even before visiting tabs
      const navV02 = document.getElementById("navV02Cnt");
      if (navV02) navV02.textContent = String(getV02Candidates().length);
      const navV01 = document.getElementById("navV01Cnt");
      if (navV01) navV01.textContent = String((STATE.v01_tasks || []).length || 122);
      if (CURRENT_VIEW === "domains") renderDomainsView();
      else if (CURRENT_VIEW === "v02") renderV02View();
      else if (CURRENT_VIEW === "v01") renderV01View();
    },
    init: async () => {
      syncCustomChip();
      updateFeedHeaderBtn();
      await tryAutoUnlock();
      updateFeedHeaderBtn();
    },
  };
})();
