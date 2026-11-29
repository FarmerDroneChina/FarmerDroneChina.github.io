/* 班级网站 · 渲染与交互 */

(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const K = {
    identity: "class-site-identity",
    accounts: "class-site-accounts-v2",
    nextUid: "class-site-next-uid",
    content: "content-items",
    topics: "discuss-topics",
    polls: "poll-items",
    announce: "site-announcements",
    featured: "featured-ids",
    homework: "homework-items"
  };

  const ROLE_LABEL = { owner: "站长", admin: "管理员", user: "普通用户", guest: "游客" };
  let identity = null;
  let currentContentId = null;
  let currentTopicId = null;
  let pendingReplyTo = "";

  /* ================= 工具 ================= */
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }
  function sizeText(n) {
    if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + " MB";
    if (n >= 1024) return Math.round(n / 1024) + " KB";
    return n + " B";
  }
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function dayStr(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function today() { return dayStr(new Date()); }
  function yesterday() { return dayStr(new Date(Date.now() - 86400000)); }
  function nowText() { const d = new Date(); return pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function validName(n) { return /^[A-Za-z]+$/.test(n); }
  function simpleHash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h.toString(36); }

  /* ================= 账号 ================= */
  function loadAccounts() {
    try { return JSON.parse(localStorage.getItem(K.accounts) || "{}"); } catch (e) { return {}; }
  }
  function saveAccounts(o) {
    try { localStorage.setItem(K.accounts, JSON.stringify(o)); } catch (e) {}
  }
  function loadIdentity() {
    try {
      const s = localStorage.getItem(K.identity);
      if (!s) return null;
      const o = JSON.parse(s);
      if (!o || !o.name) return null;
      if (!o.role) { o.role = o.guest ? "guest" : "user"; o.uid = o.uid || (o.guest ? "g" : "u") + simpleHash(o.name); }
      if (!o.guest) {
        const acc = loadAccounts()[o.name];
        if (!acc) return null;
        o.role = acc.role || o.role;
        o.uid = acc.uid;
        o.avatar = acc.avatar || o.avatar;
      }
      return o;
    } catch (e) { return null; }
  }
  function saveIdentity(o) {
    identity = o;
    try {
      if (o) localStorage.setItem(K.identity, JSON.stringify(o));
      else localStorage.removeItem(K.identity);
    } catch (e) {}
  }
  function nextUid() {
    let n = Number(localStorage.getItem(K.nextUid));
    if (!isFinite(n)) n = 0;
    try { localStorage.setItem(K.nextUid, String(n + 1)); } catch (e) {}
    return n;
  }

  function createAccount(name, pass, role, empty) {
    const acc = loadAccounts();
    if (acc[name]) return { err: "昵称已被占用" };
    const a = { uid: nextUid(), name: name, pass: pass, role: role,
                avatar: empty ? "" : (SITE.defaultAvatar || "🐟"), empty: !!empty };
    acc[name] = a;
    saveAccounts(acc);
    return { acc: a };
  }

  function findByLogin(key) {
    const acc = loadAccounts();
    if (acc[key]) return acc[key];
    return Object.keys(acc).map((k) => acc[k]).find((a) => String(a.uid) === String(key)) || null;
  }

  function loginUser(key, pass) {
    const a = findByLogin(key);
    if (!a) return { err: "账号不存在" };
    if (String(a.pass) !== String(pass)) return { err: "密码错误" };
    let empty = false;
    if (a.empty) {
      empty = true;
      const acc = loadAccounts();
      acc[a.name].empty = false;
      saveAccounts(acc);
    }
    saveIdentity({ uid: a.uid, name: a.name, role: a.role, avatar: a.avatar || "" });
    return { empty: empty };
  }

  function loginGuest(name) {
    name = (name || "").trim();
    if (!name) return false;
    saveIdentity({ uid: "g" + simpleHash(name), name: name, role: "guest", avatar: "🎭" });
    return true;
  }
  function persistProfile() {
    if (!identity) return;
    if (identity.role === "guest") { saveIdentity(identity); return; }
    const acc = loadAccounts();
    const a = acc[identity.name];
    if (a) { a.role = identity.role; a.avatar = identity.avatar; saveAccounts(acc); }
    saveIdentity(identity);
  }
  function isGuest() { return !identity || identity.role === "guest"; }
  function isOwner() { return !!identity && identity.role === "owner"; }
  function isStaff() { return !!identity && (identity.role === "owner" || identity.role === "admin"); }
  function canModerateRole(role) {
    if (!isStaff()) return false;
    if (identity.role === "owner") return true;
    return role === "user" || role === "guest";
  }
  function canManageItem(item) {
    if (!identity) return false;
    if (item.authorUid && item.authorUid === identity.uid) return true;
    if (!item.authorUid && item.author === identity.name) return true;
    return canModerateRole(roleOfName(item.author));
  }
  function isMuted() {
    if (!identity || identity.role === "guest") return false;
    const acc = loadAccounts()[identity.name];
    return !!(acc && acc.muted);
  }
  function limits() {
    if (isStaff()) return { posts: Infinity, topics: Infinity, comments: Infinity, fileMB: 4, filesPerPost: 8 };
    return (identity && identity.role !== "guest") ? SITE.quotas.user : SITE.quotas.guest;
  }

  /* ================= 额度 ================= */
  function qKey(kind) { return "q:" + kind + ":" + (identity ? identity.uid : "anon") + ":" + today(); }
  function qGet(kind) { try { return Number(localStorage.getItem(qKey(kind)) || 0); } catch (e) { return 0; } }
  function qInc(kind) { try { localStorage.setItem(qKey(kind), String(qGet(kind) + 1)); } catch (e) {} }

  /* ================= 存储 ================= */
  function loadItems() { try { return JSON.parse(localStorage.getItem(K.content) || "[]"); } catch (e) { return []; } }
  function saveItems(a) { try { localStorage.setItem(K.content, JSON.stringify(a)); return true; } catch (e) { return false; } }
  function loadTopics() { try { return JSON.parse(localStorage.getItem(K.topics) || "[]"); } catch (e) { return []; } }
  function saveTopics(a) { try { localStorage.setItem(K.topics, JSON.stringify(a)); return true; } catch (e) { return false; } }
  function loadAnns() { try { return JSON.parse(localStorage.getItem(K.announce) || "[]"); } catch (e) { return []; } }
  function saveAnns(a) { try { localStorage.setItem(K.announce, JSON.stringify(a)); return true; } catch (e) { return false; } }
  function loadFeaturedIds() { try { return JSON.parse(localStorage.getItem(K.featured) || "[]"); } catch (e) { return []; } }
  function saveFeaturedIds(a) { try { localStorage.setItem(K.featured, JSON.stringify(a)); return true; } catch (e) { return false; } }

  /* ================= 通知 ================= */
  function nKey(uid) { return "notify:" + uid; }
  function loadNotifs(uid) { try { return JSON.parse(localStorage.getItem(nKey(uid)) || "[]"); } catch (e) { return []; } }
  function saveNotifs(uid, arr) { try { localStorage.setItem(nKey(uid), JSON.stringify(arr.slice(0, 40))); } catch (e) {} }

  function pushNotify(toName, payload) {
    if (!toName) return;
    const acc = loadAccounts()[toName];
    if (!acc) return;
    if (identity && acc.uid === identity.uid) return;
    const arr = loadNotifs(acc.uid);
    arr.unshift({
      id: Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      from: identity ? identity.name : "游客",
      fromRole: identity ? identity.role : "guest",
      msg: payload.msg || "",
      refType: payload.refType || "",
      refId: payload.refId || "",
      time: nowText(),
      read: false
    });
    saveNotifs(acc.uid, arr);
    renderBell();
    if (!$("notifyPanel").hidden) renderNotifyPanel();
  }

  function renderBell() {
    const bell = $("bellBtn");
    const badge = $("bellBadge");
    if (!identity || identity.role === "guest") { bell.hidden = true; badge.hidden = true; return; }
    bell.hidden = false;
    const n = loadNotifs(identity.uid).filter((x) => !x.read).length;
    badge.textContent = n > 99 ? "99+" : String(n);
    badge.hidden = n === 0;
  }

  function renderNotifyPanel() {
    const ul = $("notifyList");
    ul.innerHTML = "";
    if (!identity || identity.role === "guest") {
      ul.innerHTML = '<li class="empty-line">游客不享有消息功能，登录后可用</li>';
      return;
    }
    const arr = loadNotifs(identity.uid);
    if (!arr.length) { ul.innerHTML = '<li class="empty-line">暂无消息</li>'; return; }
    arr.forEach((n) => {
      const li = document.createElement("li");
      li.className = "notify-item" + (n.read ? " read" : "");
      li.innerHTML = `<div class="notify-meta">${nameHtml(n.from, n.fromRole)} · ${n.time}</div>
        <div class="notify-text">${highlight(n.msg || "")}</div>`;
      li.addEventListener("click", () => {
        markRead(n.id);
        closePanel();
        if (n.refType === "content") location.hash = "#content/" + n.refId;
        else if (n.refType === "discuss") location.hash = "#discuss/" + n.refId;
        else if (n.refType === "poll") location.hash = "#poll/" + n.refId;
      });
      ul.appendChild(li);
    });
  }

  function markRead(id) {
    if (!identity) return;
    const arr = loadNotifs(identity.uid);
    arr.forEach((x) => { if (x.id === id) x.read = true; });
    saveNotifs(identity.uid, arr);
    renderBell();
  }
  function markAllRead() {
    if (!identity) return;
    const arr = loadNotifs(identity.uid);
    arr.forEach((x) => { x.read = true; });
    saveNotifs(identity.uid, arr);
    renderBell(); renderNotifyPanel();
  }
  function openPanel() { $("notifyPanel").hidden = false; renderNotifyPanel(); }
  function closePanel() { $("notifyPanel").hidden = true; }

  /* ================= @ ================= */
  function isRegistered(name) { return !!loadAccounts()[name]; }
  function roleOfName(name) {
    const acc = loadAccounts()[name];
    return acc ? acc.role : "guest";
  }
  function highlight(text) {
    const esc = escapeHtml(text);
    return esc.replace(/@([A-Za-z0-9_\u4e00-\u9fa5]{1,12})/g, (m, name) =>
      '<span class="mention">@' + name + "</span>");
  }
  function extractMentions(text) {
    const out = []; const re = /@([A-Za-z0-9_\u4e00-\u9fa5]{1,12})/g; let m;
    while ((m = re.exec(text))) { if (isRegistered(m[1]) && out.indexOf(m[1]) < 0) out.push(m[1]); }
    return out;
  }

  let atTarget = null;
  function openMention(input) {
    if (!input) return;
    atTarget = input;
    const box = $("mentionList");
    box.innerHTML = "";
    const names = Object.keys(loadAccounts());
    if (!names.length) { box.innerHTML = '<p class="hint">还没有注册用户</p>'; }
    names.forEach((n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "@" + n;
      b.addEventListener("click", () => { insertMention(n); closeMention(); });
      box.appendChild(b);
    });
    $("mentionPicker").hidden = false;
  }
  function closeMention() { $("mentionPicker").hidden = true; atTarget = null; }
  function insertMention(name) {
    const input = atTarget;
    if (!input) return;
    const s = "@" + name + " ";
    const start = input.selectionStart == null ? input.value.length : input.selectionStart;
    const end = input.selectionEnd == null ? start : input.selectionEnd;
    input.value = input.value.slice(0, start) + s + input.value.slice(end);
    input.focus();
    try { input.selectionStart = input.selectionEnd = start + s.length; } catch (e) {}
  }

  /* ================= 小件 ================= */
  function avatarHtml(v) {
    if (!v) return "👤";
    return String(v).indexOf("data:") === 0 ? `<img src="${v}" alt="">` : escapeHtml(v);
  }
  function nameHtml(name, role) { return `<span class="uname role-${role}">${escapeHtml(name)}</span>`; }
  function roleTag(role) { return `<span class="role-tag role-${role}">${ROLE_LABEL[role] || role}</span>`; }
  function emptyBox(text) { const d = document.createElement("div"); d.className = "empty"; d.textContent = text; return d; }
  function emptyItem(text) { const li = document.createElement("li"); li.className = "empty"; li.textContent = text; return li; }

  /* ================= 顶栏 ================= */
  function renderHead() {
    document.title = SITE.className + " · 班级主页";
    $("brandName").textContent = SITE.className;
    $("heroSchool").textContent = SITE.school;
    $("heroTitle").textContent = SITE.className;
    $("heroSlogan").textContent = SITE.slogan || "";
  }
  function renderChip() {
    const chip = $("userChip");
    if (!identity) { chip.innerHTML = `<span class="chip-avatar">👤</span><span class="uname role-guest">登录</span>`; return; }
    chip.innerHTML = `<span class="chip-avatar">${avatarHtml(identity.avatar)}</span>${nameHtml(identity.name, identity.role)}`;
  }

  /* ================= 公告 ================= */
  let noticeExpanded = false;

  function readKey() { return "ann-read:" + (identity ? identity.uid : "anon"); }
  function loadRead() { try { return JSON.parse(localStorage.getItem(readKey()) || "[]"); } catch (e) { return []; } }
  function saveRead(a) { try { localStorage.setItem(readKey(), JSON.stringify(a)); } catch (e) {} }

  function getAnnouncements() {
    const dyn = loadAnns().map((a) => ({
      id: String(a.id), title: a.title || "公告", text: a.text, time: a.time,
      author: a.author, authorUid: a.authorUid, role: a.role, dynamic: true
    }));
    const stat = (SITE.notices || []).map((n, i) => ({
      id: "s" + i, title: n.title, text: n.body, time: n.date,
      author: "班委", role: "user", dynamic: false
    }));
    return dyn.concat(stat);
  }

  function renderNotices() {
    const box = $("noticeList");
    box.innerHTML = "";
    const all = getAnnouncements();
    const read = loadRead();
    const unread = all.filter((a) => read.indexOf(a.id) < 0);
    const shown = noticeExpanded ? all : unread.slice(0, 3);

    if (!shown.length) {
      box.appendChild(emptyBox(all.length ? "没有未读公告，点下面展开全部。" : "暂无公告"));
    }

    shown.forEach((a) => {
      const row = document.createElement("a");
      row.className = "notice-row" + (read.indexOf(a.id) < 0 ? " unread" : "");
      row.href = "#announce/" + a.id;
      row.innerHTML = `<span class="notice-author"></span><span class="notice-title"></span><span class="notice-time"></span>`;
      row.querySelector(".notice-author").innerHTML = nameHtml(a.author, roleOfName(a.author));
      row.querySelector(".notice-title").textContent = a.title;
      row.querySelector(".notice-time").textContent = a.time || "";
      box.appendChild(row);
    });

    const btn = $("noticeToggle");
    if (noticeExpanded) { btn.hidden = false; btn.textContent = "收起"; }
    else if (all.length > shown.length) { btn.hidden = false; btn.textContent = "展开全部（" + all.length + " 条）"; }
    else { btn.hidden = true; }
  }

  function renderAnnounceDetail(id) {
    const box = $("announceDetail");
    const a = getAnnouncements().find((x) => x.id === String(id));
    if (!a) { box.innerHTML = '<p class="hint">公告不存在了。<a href="#home">回首页</a></p>'; return; }

    const read = loadRead();
    if (read.indexOf(a.id) < 0) { read.push(a.id); saveRead(read); }

    box.innerHTML = `
      <a class="back" href="#home">← 返回首页</a>
      <article class="post">
        <header class="post-head">
          <span class="avatar">📢</span>
          ${nameHtml(a.author, roleOfName(a.author))}
          <span class="post-time">${a.time || ""}</span>
        </header>
        <h1 class="detail-title">${escapeHtml(a.title)}</h1>
        <p class="post-body">${escapeHtml(a.text || "")}</p>
      </article>`;

    if (a.dynamic && canManageItem(a)) {
      manageBar(box, [{
        label: "删除公告", cls: "danger",
        fn: () => {
          if (!confirm("确定删除这条公告？")) return;
          saveAnns(loadAnns().filter((x) => String(x.id) !== a.id));
          pushNotify(a.author, { msg: "你发的公告被删除了" });
          renderNotices();
          location.hash = "#home";
        }
      }]);
    }
  }
  let hwExpanded = false;

  function loadHw() { try { return JSON.parse(localStorage.getItem(K.homework) || "[]"); } catch (e) { return []; } }
  function saveHw(a) { try { localStorage.setItem(K.homework, JSON.stringify(a)); return true; } catch (e) { return false; } }
  function doneKey() { return "hw-done:" + (identity ? identity.uid : "anon"); }
  function loadDone() { try { return JSON.parse(localStorage.getItem(doneKey()) || "[]"); } catch (e) { return []; } }
  function saveDone(a) { try { localStorage.setItem(doneKey(), JSON.stringify(a)); } catch (e) {} }

  // 截止日期超过一天（今天 > 截止 + 1 天）的作业自动清除
  function cleanupHw() {
    const list = loadHw();
    const keep = list.filter((h) => String(h.due) >= yesterday());
    if (keep.length !== list.length) saveHw(keep);
    return keep;
  }

  function hwRow(h, done) {
    const a = document.createElement("a");
    a.className = "hw-row" + (done ? " done" : "");
    a.href = "#homework/" + h.id;
    a.innerHTML = `<span class="tag"></span><span class="hw-title"></span><span class="hw-due"></span>`;
    a.querySelector(".tag").textContent = h.subject || "作业";
    a.querySelector(".hw-title").textContent = h.title;
    a.querySelector(".hw-due").textContent = h.due ? "截止 " + h.due.slice(5) : "";
    if (done) a.querySelector(".hw-title").classList.add("done");
    if (!done && h.due && h.due < today()) a.querySelector(".hw-due").classList.add("overdue");
    return a;
  }

  function renderHomework() {
    const box = $("homeworkList");
    box.innerHTML = "";
    const list = cleanupHw();
    const doneIds = loadDone();
    const pending = list.filter((h) => doneIds.indexOf(String(h.id)) < 0);
    const finished = list.filter((h) => doneIds.indexOf(String(h.id)) >= 0);

    if (!list.length) { box.appendChild(emptyBox("暂无作业")); }
    pending.forEach((h) => box.appendChild(hwRow(h, false)));
    if (hwExpanded) finished.forEach((h) => box.appendChild(hwRow(h, true)));

    const btn = $("hwToggle");
    if (!finished.length) btn.hidden = true;
    else {
      btn.hidden = false;
      btn.textContent = hwExpanded ? "收起已完成（" + finished.length + "）" : "展开已完成（" + finished.length + "）";
    }
  }

  function renderHomeworkDetail(id) {
    const box = $("homeworkDetail");
    const h = cleanupHw().find((x) => String(x.id) === String(id));
    if (!h) { box.innerHTML = '<p class="hint">作业不存在或已过期。<a href="#home">回首页</a></p>'; return; }

    const doneIds = loadDone();
    const done = doneIds.indexOf(String(h.id)) >= 0;

    box.innerHTML = `
      <a class="back" href="#home">← 返回首页</a>
      <article class="post">
        <header class="post-head">
          <span class="tag">${escapeHtml(h.subject || "作业")}</span>
          <span class="post-time">${h.due ? "截止 " + escapeHtml(h.due) : ""}</span>
        </header>
        <h1 class="detail-title">${escapeHtml(h.title)}</h1>
        ${h.desc ? `<p class="post-body">${escapeHtml(h.desc)}</p>` : ""}
        <p class="hint">${done ? "已完成" : "未完成"}</p>
      </article>`;

    if (identity) {
      manageBar(box, [{
        label: done ? "取消完成" : "标记完成",
        fn: () => {
          const arr = loadDone();
          const i = arr.indexOf(String(h.id));
          if (i >= 0) arr.splice(i, 1); else arr.push(String(h.id));
          saveDone(arr);
          renderHomework();
          renderHomeworkDetail(h.id);
        }
      }]);
    }

    if (isStaff()) {
      const bar = box.querySelector(".manage-bar") || (function () { manageBar(box, []); return box.querySelector(".manage-bar"); })();
      const edit = document.createElement("button");
      edit.type = "button"; edit.className = "mini-btn"; edit.textContent = "编辑";
      edit.addEventListener("click", () => renderHomeworkEdit(h.id));
      bar.appendChild(edit);

      const del = document.createElement("button");
      del.type = "button"; del.className = "mini-btn danger"; del.textContent = "删除";
      del.addEventListener("click", () => {
        if (!confirm("确定删除这条作业？")) return;
        saveHw(loadHw().filter((x) => String(x.id) !== String(h.id)));
        renderHomework(); renderAdmin();
        location.hash = "#home";
      });
      bar.appendChild(del);
    }
  }

  function renderHomeworkEdit(id) {
    const box = $("homeworkDetail");
    const h = loadHw().find((x) => String(x.id) === String(id));
    if (!h) return;
    box.innerHTML = `
      <a class="back" href="#homework/${h.id}">← 取消编辑</a>
      <form class="composer" id="hwEditForm">
        <div class="hw-form-row">
          <input id="heSubject" maxlength="10" value="${escapeHtml(h.subject || "")}" required>
          <input id="heDue" type="date" value="${escapeHtml(h.due || "")}" required>
        </div>
        <input id="heTitle" maxlength="50" value="${escapeHtml(h.title)}" required>
        <textarea id="heDesc" rows="3" maxlength="300">${escapeHtml(h.desc || "")}</textarea>
        <div class="composer-row"><span></span><button type="submit">保存</button></div>
      </form>`;

    $("hwEditForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const list = loadHw();
      const target = list.find((x) => String(x.id) === String(h.id));
      if (!target) return;
      target.subject = $("heSubject").value.trim();
      target.title = $("heTitle").value.trim();
      target.due = $("heDue").value;
      target.desc = $("heDesc").value.trim();
      saveHw(list);
      renderHomework(); renderHomeworkDetail(h.id);
    });
  }
  function renderFeatured() {
    const box = $("featuredList");
    box.innerHTML = "";

    const ids = loadFeaturedIds();
    const picked = loadItems().filter((it) => ids.indexOf(String(it.id)) >= 0);
    if (picked.length) {
      picked.forEach((it) => {
        const a = document.createElement("a");
        a.className = "card";
        a.href = "#content/" + it.id;
        a.innerHTML = `<span class="tag">精选</span><p class="card-title"></p><p class="card-desc"></p>`;
        a.querySelector(".card-title").textContent = it.title;
        a.querySelector(".card-desc").textContent = it.desc || "";
        box.appendChild(a);
      });
      return;
    }

    if (!SITE.featured || !SITE.featured.length) { box.appendChild(emptyBox("暂无精选内容")); return; }
    SITE.featured.forEach((f) => {
      const a = document.createElement("a");
      a.className = "card";
      a.href = f.link || "#content";
      a.innerHTML = `<span class="tag"></span><p class="card-title"></p><p class="card-desc"></p>`;
      a.querySelector(".tag").textContent = f.tag || "推荐";
      a.querySelector(".card-title").textContent = f.title;
      a.querySelector(".card-desc").textContent = f.desc || "";
      box.appendChild(a);
    });
  }

  /* ================= 登录 ================= */
  function renderAuth() {
    const form = $("loginForm"), profile = $("profile"), setup = $("setupBlock");
    const hasAccounts = Object.keys(loadAccounts()).length > 0;
    if (identity) {
      form.hidden = true; profile.hidden = false; setup.hidden = true;
      $("authTitle").textContent = "我的资料";
      $("avatarPreview").innerHTML = avatarHtml(identity.avatar);
      $("nameInput").value = identity.name;
      $("profileMeta").innerHTML = roleTag(identity.role) + ` 昵称：<b>${escapeHtml(identity.name)}</b><br>UID：<code>${escapeHtml(String(identity.uid))}</code>`;
      $("profileHint").textContent = identity.role === "guest" ? "游客：只能评论和回帖，不能打卡。" : "";
      $("logoutBtn").textContent = identity.role === "guest" ? "登录" : "退出登录";
      $("pwdBtn").hidden = identity.role === "guest";
      $("pwdForm").hidden = true;
    } else {
      form.hidden = !hasAccounts;
      setup.hidden = hasAccounts;
      profile.hidden = true;
      $("authTitle").textContent = "登录";
      $("authIntro").textContent = "用昵称或 UID 加密码登录。没有账号请联系站长或管理员添加。";
    }
  }

  function bindAuth() {
    $("loginForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const key = $("loginName").value.trim();
      const pass = $("loginPass").value;
      if (!key || !pass) return;
      const r = loginUser(key, pass);
      if (r.err) { $("authIntro").textContent = r.err; return; }
      $("loginPass").value = "";
      renderAll();
      if (r.empty) {
        location.hash = "#login";
        $("profileHint").textContent = "这是新账号：请先设置头像，并确认或修改昵称。";
      } else {
        location.hash = "#home";
      }
    });

    $("setupForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = $("setupName").value.trim();
      const pass = $("setupPass").value;
      if (!name || !pass) return;
      if (!validName(name)) { $("authIntro").textContent = "昵称只能使用英文字母。"; return; }
      const r = createAccount(name, pass, "owner", false);
      if (r.err) { $("authIntro").textContent = r.err; return; }
      loginUser(name, pass);
      renderAll();
      location.hash = "#home";
    });

    $("guestLink").addEventListener("click", (e) => {
      e.preventDefault();
      const name = ($("loginName").value || "").trim() || (window.prompt("游客昵称（英文字母）") || "");
      if (!name) return;
      if (!validName(name)) { $("authIntro").textContent = "昵称只能使用英文字母。"; return; }
      loginGuest(name);
      renderAll();
      location.hash = "#home";
    });
    $("avatarFile").addEventListener("change", (e) => {
      const f = (e.target.files || [])[0]; e.target.value = "";
      if (!f || !identity) return;
      if (identity.role === "guest") { $("profileHint").textContent = "游客不能换头像。"; return; }
      if (f.size > 200 * 1024) { $("profileHint").textContent = "头像图片不能超过 200KB。"; return; }
      const r = new FileReader();
      r.onload = () => { identity.avatar = r.result; persistProfile(); renderAll(); };
      r.readAsDataURL(f);
    });
    $("pwdBtn").addEventListener("click", () => { $("pwdForm").hidden = !$("pwdForm").hidden; });

    $("savePass").addEventListener("click", () => {
      if (!identity || identity.role === "guest") return;
      const acc = loadAccounts();
      const a = acc[identity.name];
      if (!a) return;
      if (String(a.pass) !== $("oldPass").value) { $("profileHint").textContent = "旧密码不对。"; return; }
      const np = $("newPass").value;
      if (!np) { $("profileHint").textContent = "新密码不能为空。"; return; }
      a.pass = np;
      saveAccounts(acc);
      $("oldPass").value = ""; $("newPass").value = "";
      $("pwdForm").hidden = true;
      $("profileHint").textContent = "密码已修改。";
    });

    $("saveName").addEventListener("click", () => {
      if (!identity) return;
      const nn = $("nameInput").value.trim(); if (!nn) return;
      if (!validName(nn)) { $("profileHint").textContent = "昵称只能使用英文字母。"; return; }
      if (identity.role === "guest") { identity.name = nn; saveIdentity(identity); renderAll(); return; }
      const acc = loadAccounts();
      if (nn !== identity.name && acc[nn]) { $("profileHint").textContent = "这个昵称已经被占用了。"; return; }
      const a = acc[identity.name];
      delete acc[identity.name];
      identity.name = nn;
      if (a) { a.name = nn; acc[nn] = a; }
      saveAccounts(acc); saveIdentity(identity); renderAll();
    });
    $("logoutBtn").addEventListener("click", () => {
      const wasGuest = identity && identity.role === "guest";
      saveIdentity(null);
      renderAll();
      if (wasGuest) location.hash = "#login";
    });
    $("userChip").addEventListener("click", () => { location.hash = "#login"; });
    $("bellBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      if ($("notifyPanel").hidden) openPanel(); else closePanel();
    });
    $("readAllBtn").addEventListener("click", (e) => { e.stopPropagation(); markAllRead(); });
    document.addEventListener("click", (e) => {
      if (!$("notifyPanel").hidden && !e.target.closest("#notifyPanel") && !e.target.closest("#bellBtn")) closePanel();
      if (!$("mentionPicker").hidden && !e.target.closest("#mentionPicker") && !e.target.closest(".at-btn")) closeMention();
      const at = e.target.closest(".at-btn");
      if (at) { e.preventDefault(); openMention($(at.dataset.at)); }
    });
  }

  /* ================= 打卡 ================= */
  function checkinRec(uidStr) { try { return JSON.parse(localStorage.getItem("checkin:" + uidStr) || "null"); } catch (e) { return null; } }
  function saveCheckinRec(uidStr, rec) { try { localStorage.setItem("checkin:" + uidStr, JSON.stringify(rec)); } catch (e) {} }
  function streakText(rec) {
    if (!rec) return "";
    if (rec.last === today()) return "已连续打卡 " + rec.streak + " 天";
    if (rec.last === yesterday()) return "昨天打过卡，今天继续就能到 " + (rec.streak + 1) + " 天";
    return "";
  }
  function renderCheckin() {
    const btn = $("checkinBtn"), quote = $("quoteBox"), count = $("checkinCount");
    if (!identity) {
      btn.disabled = false; btn.textContent = "登录后打卡";
      quote.textContent = "登录之后，每天可以打一次卡。"; count.textContent = ""; return;
    }
    if (identity.role === "guest") {
      btn.disabled = true; btn.textContent = "游客不能打卡";
      quote.textContent = "游客不能打卡，登录后才可以。"; count.textContent = ""; return;
    }
    const rec = checkinRec(identity.uid);
    if (rec && rec.last === today()) {
      btn.disabled = true; btn.textContent = "今日已打卡"; quote.textContent = rec.quote || "今天打过了。";
    } else {
      btn.disabled = false; btn.textContent = "今日打卡"; quote.textContent = "点一下，随机抽一句班级名言。";
    }
    count.textContent = streakText(rec);
  }
  function bindCheckin() {
    $("checkinBtn").addEventListener("click", () => {
      const quote = $("quoteBox");
      if (!identity) { quote.textContent = "请先登录，再打卡。"; location.hash = "#login"; return; }
      if (identity.role === "guest") { quote.textContent = "游客不能打卡，请先登录。"; location.hash = "#login"; return; }
      const rec = checkinRec(identity.uid);
      if (rec && rec.last === today()) { quote.textContent = "今天已经打过卡了，明天再来。"; renderCheckin(); return; }
      const quotes = (SITE.quotes && SITE.quotes.length) ? SITE.quotes : ["（还没有添加名言）"];
      const q = quotes[Math.floor(Math.random() * quotes.length)];
      const streak = (rec && rec.last === yesterday()) ? rec.streak + 1 : 1;
      saveCheckinRec(identity.uid, { last: today(), streak: streak, quote: q });
      quote.textContent = q;
      quote.classList.remove("pop"); void quote.offsetWidth; quote.classList.add("pop");
      renderCheckin();
    });
    renderCheckin();
  }

  /* ================= 文件展示 ================= */
  function renderFiles(files) {
    if (!files || !files.length) return "";
    const imgs = files.filter((f) => f.kind === "image" && f.src);
    const rest = files.filter((f) => !(f.kind === "image" && f.src));
    let html = "";
    if (imgs.length) html += `<div class="media-grid">` + imgs.map((f) => `<img src="${f.src}" alt="">`).join("") + `</div>`;
    rest.forEach((f) => {
      if (f.kind === "video" && f.src) html += `<div class="media"><video controls src="${f.src}"></video></div>`;
      else html += `<div class="filecard">📎 <b>${escapeHtml(f.name)}</b><span>${sizeText(f.size)}</span></div>`;
    });
    return html;
  }

  /* ================= 管理操作条 ================= */
  function manageBar(container, buttons) {
    const bar = document.createElement("div");
    bar.className = "manage-bar";
    buttons.forEach((b) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "mini-btn" + (b.cls ? " " + b.cls : "");
      el.textContent = b.label;
      el.addEventListener("click", b.fn);
      bar.appendChild(el);
    });
    container.insertBefore(bar, container.children[1] || null);
    return bar;
  }

  /* ================= 内容列表 ================= */
  function renderContentList() {
    const lim = limits();
    const quotaEl = $("contentQuota");
    if (!identity) quotaEl.textContent = "未登录：只能浏览。";
    else if (identity.role === "guest") quotaEl.textContent = "游客：只能评论，不能发布和点赞。";
    else if (isStaff()) quotaEl.textContent = "管理员不限额，可以发布和管理内容。";
    else {
      const used = qGet("content");
      quotaEl.textContent = used >= lim.posts
        ? "今日发布额度已用完（" + used + "/" + lim.posts + "），请联系管理员。"
        : "今日发布额度：" + used + "/" + lim.posts + "。";
    }

    const box = $("contentList");
    const items = loadItems();
    box.innerHTML = "";
    if (!items.length) { box.appendChild(emptyBox("还没有内容。")); return; }
    items.forEach((it) => {
      const a = document.createElement("a");
      a.className = "row";
      a.href = "#content/" + it.id;
      a.innerHTML = `
        <span class="row-title">${escapeHtml(it.title)}</span>
        <span class="row-meta">${nameHtml(it.author, it.role)} · ${it.time} · 💬 ${(it.comments || []).length} · 👍 ${it.likes || 0}</span>`;
      box.appendChild(a);
    });
  }

  /* ================= 内容详情 ================= */
  function renderContentDetail(id) {
    currentContentId = id;
    const box = $("contentDetail");
    const it = loadItems().find((x) => String(x.id) === String(id));
    if (!it) { box.innerHTML = '<p class="hint">这条内容不存在了。<a href="#content">返回列表</a></p>'; return; }

    const comments = (it.comments || []).map((c) =>
      `<li>${nameHtml(c.author, roleOfName(c.author))}<span class="c-text">${highlight(c.text)}</span></li>`
    ).join("");

    box.innerHTML = `
      <a class="back" href="#content">← 返回内容</a>
      <article class="post">
        <header class="post-head">
          <span class="avatar">${avatarHtml(it.avatar)}</span>
          ${nameHtml(it.author, it.role)} ${roleTag(it.role)}
          <span class="post-time">${it.time}</span>
        </header>
        <h1 class="detail-title">${escapeHtml(it.title)}</h1>
        ${it.desc ? `<p class="post-body">${highlight(it.desc)}</p>` : ""}
        ${renderFiles(it.files)}
        <div class="post-actions">
          <button type="button" class="act" id="likeBtn">👍 <b>${it.likes || 0}</b></button>
          <button type="button" class="act" id="dislikeBtn">👎 <b>${it.dislikes || 0}</b></button>
          <span class="act-static">💬 ${(it.comments || []).length}</span>
        </div>
      </article>
      <section class="post comment-block">
        <h2 class="panel-title">评论</h2>
        <ul class="comments">${comments || '<li class="hint">还没有评论。</li>'}</ul>
        <form class="comment-form" id="commentForm">
          <input id="cComment" maxlength="200" placeholder="写条评论……" required>
          <button type="button" class="at-btn" data-at="cComment">@</button>
          <button type="submit">评论</button>
        </form>
      </section>`;

    if (canManageItem(it)) {
      manageBar(box, [{
        label: "删除这条内容", cls: "danger",
        fn: () => {
          if (!confirm("确定删除「" + it.title + "」？")) return;
          saveItems(loadItems().filter((x) => String(x.id) !== String(it.id)));
          pushNotify(it.author, { msg: "你的内容「" + it.title + "」被删除了" });
          renderContentList();
          location.hash = "#content";
        }
      }]);
    }

    const blocked = !identity || identity.role === "guest";
    if (blocked) { $("likeBtn").classList.add("act-disabled"); $("dislikeBtn").classList.add("act-disabled"); }
    $("likeBtn").addEventListener("click", () => vote(it.id, "like"));
    $("dislikeBtn").addEventListener("click", () => vote(it.id, "dislike"));

    $("commentForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const text = $("cComment").value.trim();
      if (!text) return;
      if (!identity) { alert("请先登录，再评论。"); location.hash = "#login"; return; }
      if (isMuted()) { alert("你已被禁言，暂时不能评论。"); return; }
      if (qGet("comment") >= limits().comments) { alert("今日评论额度已用完，请联系管理员。"); return; }

      const items = loadItems();
      const item = items.find((x) => String(x.id) === String(it.id));
      if (!item) return;
      item.comments = item.comments || [];
      item.comments.push({ author: identity.name, role: identity.role, text: text, time: nowText() });
      if (!saveItems(items)) { alert("本地空间不足，评论没保存上。"); return; }
      qInc("comment");
      pushNotify(item.author, { msg: "回复了你：" + text, refType: "content", refId: item.id });
      extractMentions(text).forEach((n) => pushNotify(n, { msg: "提到了你：" + text, refType: "content", refId: item.id }));
      renderContentDetail(it.id);
    });
  }

  function vote(id, type) {
    if (isGuest()) { alert("登录后才能点赞或踩。"); location.hash = "#login"; return; }
    const items = loadItems();
    const it = items.find((x) => String(x.id) === String(id));
    if (!it) return;
    const vk = "vote:" + id + ":" + identity.uid;
    let prev = ""; try { prev = localStorage.getItem(vk) || ""; } catch (e) {}
    it.likes = it.likes || 0; it.dislikes = it.dislikes || 0;
    if (prev === type) {
      if (type === "like") it.likes = Math.max(0, it.likes - 1); else it.dislikes = Math.max(0, it.dislikes - 1);
      try { localStorage.removeItem(vk); } catch (e) {}
    } else {
      if (prev === "like") it.likes = Math.max(0, it.likes - 1);
      if (prev === "dislike") it.dislikes = Math.max(0, it.dislikes - 1);
      if (type === "like") it.likes++; else it.dislikes++;
      try { localStorage.setItem(vk, type); } catch (e) {}
    }
    saveItems(items);
    renderContentDetail(id);
  }

  /* ================= 内容编辑 ================= */
  let selectedFiles = [];
  function renderFilePreview() {
    const box = $("filePreview"); box.innerHTML = "";
    selectedFiles.forEach((f, i) => {
      const d = document.createElement("div");
      d.className = "thumb-file";
      d.innerHTML = `<span>${escapeHtml(f.name)}</span><span>${sizeText(f.size)}</span>`;
      const x = document.createElement("button");
      x.type = "button"; x.textContent = "×";
      x.addEventListener("click", () => { selectedFiles.splice(i, 1); renderFilePreview(); });
      d.appendChild(x); box.appendChild(d);
    });
    $("fileName").textContent = selectedFiles.length ? "已选 " + selectedFiles.length + " 个文件" : "未选择文件";
  }
  function prepareCompose() {
    const allowed = identity && identity.role !== "guest";
    $("contentForm").hidden = !allowed;
    $("composeHint").hidden = allowed;
    if (allowed) $("composeHint").textContent = "";
  }
  function bindCompose() {
    $("cFile").addEventListener("change", (e) => {
      const lim = limits();
      const picked = Array.from(e.target.files || []); e.target.value = "";
      if (!identity || identity.role === "guest") return;
      const room = lim.filesPerPost - selectedFiles.length;
      picked.slice(0, Math.max(0, room)).forEach((f) => {
        if (f.size > lim.fileMB * 1024 * 1024) { $("contentHint").textContent = "「" + f.name + "」超过 " + lim.fileMB + " MB，已跳过。"; return; }
        selectedFiles.push({ file: f, name: f.name, size: f.size, mime: f.type || "" });
      });
      if (picked.length > room) $("contentHint").textContent = "一条内容最多 " + lim.filesPerPost + " 个文件，多余的已忽略。";
      renderFilePreview();
    });

    $("contentForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isMuted()) { $("contentHint").textContent = "你已被禁言，暂时不能发布。"; return; }
      const lim = limits();
      if (!identity || identity.role === "guest") { $("contentHint").textContent = "游客不能发布内容，请先登录。"; return; }
      if (qGet("content") >= lim.posts) { $("contentHint").textContent = "今日发布额度已用完，请联系管理员。"; return; }
      if (!selectedFiles.length) { $("contentHint").textContent = "先选至少一个文件。"; return; }
      const title = $("cTitle").value.trim(); if (!title) return;

      const storeBytes = 600 * 1024;
      const files = [];
      for (const s of selectedFiles) {
        const isImg = (s.mime || "").indexOf("image/") === 0;
        const isVid = (s.mime || "").indexOf("video/") === 0;
        const info = { name: s.name, size: s.size, mime: s.mime, kind: isImg ? "image" : isVid ? "video" : "file", src: "" };
        if ((isImg || isVid) && s.size <= storeBytes) info.src = await readDataURL(s.file);
        files.push(info);
      }

      const items = loadItems();
      items.unshift({
        id: Date.now(), author: identity.name, role: identity.role, avatar: identity.avatar,
        title: title, desc: $("cDesc").value.trim(), files: files, time: nowText(),
        likes: 0, dislikes: 0, comments: []
      });
      if (!saveItems(items)) { $("contentHint").textContent = "本地空间不足，换小一点的文件试试。"; return; }
      qInc("content");
      extractMentions($("cDesc").value).forEach((n) => pushNotify(n, { msg: "提到了你：" + $("cDesc").value, refType: "content", refId: items[0].id }));

      selectedFiles = []; renderFilePreview();
      $("cTitle").value = ""; $("cDesc").value = ""; $("contentHint").textContent = "";
      location.hash = "#content/" + items[0].id;
    });
  }
  function readDataURL(file) {
    return new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(file); });
  }

  /* ================= 讨论列表 ================= */
  function renderTopicList() {
    const lim = limits();
    const quotaEl = $("discussQuota");
    if (!identity) quotaEl.textContent = "未登录：只能浏览。";
    else if (identity.role === "guest") quotaEl.textContent = "游客：可以回帖，不能发新话题。";
    else if (isStaff()) quotaEl.textContent = "管理员不限额，可以管理和关闭话题。";
    else {
      const used = qGet("topic");
      quotaEl.textContent = used >= lim.topics
        ? "今日话题额度已用完（" + used + "/" + lim.topics + "），请联系管理员。"
        : "今日话题额度：" + used + "/" + lim.topics + "。";
    }
    const box = $("topicList");
    const topics = loadTopics();
    box.innerHTML = "";
    if (!topics.length) { box.appendChild(emptyBox("还没有话题。")); return; }
    topics.forEach((t) => {
      const a = document.createElement("a");
      a.className = "row";
      a.href = "#discuss/" + t.id;
      a.innerHTML = `
        <span class="row-title">${escapeHtml(t.title)}</span>
        <span class="row-meta">${nameHtml(t.author, t.role)} · ${t.time} · 💬 ${(t.replies || []).length} 条回复</span>`;
      box.appendChild(a);
    });
  }

  /* ================= 讨论详情 ================= */
  function renderTopicDetail(id) {
    currentTopicId = id;
    pendingReplyTo = "";
    const box = $("discussDetail");
    const t = loadTopics().find((x) => String(x.id) === String(id));
    if (!t) { box.innerHTML = '<p class="hint">话题不存在了。<a href="#discuss">返回列表</a></p>'; return; }

    const replies = (t.replies || []).map((r, idx) => `
      <li class="reply-item" data-idx="${idx}">
        ${nameHtml(r.author, r.role)}
        ${r.replyTo ? `<span class="reply-to">回复 ${nameHtml(r.replyTo, roleOfName(r.replyTo))}</span>` : ""}
        <span class="c-text">${highlight(r.text)}</span>
        <span class="reply-time">${r.time || ""}</span>
        ${t.closed ? "" : `<button type="button" class="mini-link reply-btn" data-name="${escapeHtml(r.author)}">回复</button>`}
      </li>`).join("");

    box.innerHTML = `
      <a class="back" href="#discuss">← 返回讨论</a>
      <article class="post">
        <header class="post-head">
          <span class="avatar">${avatarHtml(t.avatar)}</span>
          ${nameHtml(t.author, t.role)} ${roleTag(t.role)}
          ${t.closed ? '<span class="closed-tag">已关闭</span>' : ""}
          <span class="post-time">${t.time}</span>
        </header>
        <h1 class="detail-title">${escapeHtml(t.title)}</h1>
        <p class="post-body">${highlight(t.body)}</p>
      </article>
      <section class="post comment-block">
        <h2 class="panel-title">回复（${(t.replies || []).length}）</h2>
        <ul class="comments">${replies || '<li class="hint">还没有回复。</li>'}</ul>
        ${t.closed
          ? '<p class="hint">该话题已关闭，不能回复。</p>'
          : `<form class="comment-form" id="replyForm">
               <input id="rReply" maxlength="300" placeholder="回帖……" required>
               <button type="button" class="at-btn" data-at="rReply">@</button>
               <button type="submit">回帖</button>
             </form>
             <p class="hint" id="replyTargetHint" hidden></p>`}
      </section>`;

    if (canManageItem(t)) {
      manageBar(box, [
        {
          label: "删除话题", cls: "danger",
          fn: () => {
            if (!confirm("确定删除「" + t.title + "」？")) return;
            saveTopics(loadTopics().filter((x) => String(x.id) !== String(t.id)));
            pushNotify(t.author, { msg: "你的话题「" + t.title + "」被删除了" });
            renderTopicList();
            location.hash = "#discuss";
          }
        },
        {
          label: t.closed ? "重新开启" : "关闭话题",
          fn: () => {
            const topics = loadTopics();
            const target = topics.find((x) => String(x.id) === String(t.id));
            if (!target) return;
            target.closed = !target.closed;
            saveTopics(topics);
            if (target.closed) pushNotify(t.author, { msg: "你的话题「" + t.title + "」被关闭了" });
            renderTopicDetail(t.id);
          }
        }
      ]);
    }

    if (t.closed) return;

    box.querySelectorAll(".reply-btn").forEach((b) => {
      b.addEventListener("click", () => {
        pendingReplyTo = b.dataset.name;
        const input = $("rReply");
        input.focus();
        if (input.value.indexOf("@" + pendingReplyTo) < 0) insertMentionAt(input, pendingReplyTo);
        $("replyTargetHint").hidden = false;
        $("replyTargetHint").innerHTML = `正在回复 ${nameHtml(pendingReplyTo, "user")}，<a href="javascript:void(0)" id="cancelReply">取消</a>`;
        $("cancelReply").addEventListener("click", () => { pendingReplyTo = ""; $("replyTargetHint").hidden = true; });
      });
    });

    $("replyForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const text = $("rReply").value.trim();
      if (!text) return;
      if (!identity) { alert("请先登录，再回帖。"); location.hash = "#login"; return; }
      if (isMuted()) { alert("你已被禁言，暂时不能回帖。"); return; }
      if (qGet("comment") >= limits().comments) { alert("今日回帖额度已用完，请联系管理员。"); return; }

      const topics = loadTopics();
      const topic = topics.find((x) => String(x.id) === String(t.id));
      if (!topic) return;
      topic.replies = topic.replies || [];
      topic.replies.push({
        author: identity.name, role: identity.role, text: text, time: nowText(),
        replyTo: pendingReplyTo || "", replyToRole: pendingReplyTo ? (loadAccounts()[pendingReplyTo] || {}).role || "user" : ""
      });
      if (!saveTopics(topics)) { alert("本地空间不足，回帖没保存上。"); return; }
      qInc("comment");

      pushNotify(topic.author, { msg: "回复了你：" + text, refType: "discuss", refId: topic.id });
      if (pendingReplyTo) pushNotify(pendingReplyTo, { msg: "回复了你：" + text, refType: "discuss", refId: topic.id });
      extractMentions(text).forEach((n) => {
        if (n !== topic.author && n !== pendingReplyTo) pushNotify(n, { msg: "提到了你：" + text, refType: "discuss", refId: topic.id });
      });

      pendingReplyTo = "";
      renderTopicDetail(t.id);
    });
  }

  function insertMentionAt(input, name) {
    const s = "@" + name + " ";
    const start = input.selectionStart == null ? 0 : input.selectionStart;
    input.value = input.value.slice(0, start) + s + input.value.slice(start);
    try { input.selectionStart = input.selectionEnd = start + s.length; } catch (e) {}
  }

  /* ================= 发话题 ================= */
  function prepareNewTopic() {
    const allowed = identity && identity.role !== "guest";
    $("topicForm").hidden = !allowed;
    $("newtopicHint").hidden = allowed;
  }
  function bindNewTopic() {
    $("topicForm").addEventListener("submit", (e) => {
      e.preventDefault();
      if (isMuted()) { $("topicHint").textContent = "你已被禁言，暂时不能发话题。"; return; }
      const lim = limits();
      if (!identity || identity.role === "guest") { $("topicHint").textContent = "游客不能发新话题，请先登录。"; return; }
      if (qGet("topic") >= lim.topics) { $("topicHint").textContent = "今日话题额度已用完，请联系管理员。"; return; }
      const title = $("tTitle").value.trim();
      const body = $("tBody").value.trim();
      if (!title || !body) return;
      const topics = loadTopics();
      topics.unshift({
        id: Date.now(), author: identity.name, role: identity.role, avatar: identity.avatar,
        title: title, body: body, time: nowText(), replies: []
      });
      if (!saveTopics(topics)) { $("topicHint").textContent = "本地空间不足，保存失败。"; return; }
      qInc("topic");
      extractMentions(body).forEach((n) => pushNotify(n, { msg: "提到了你：" + body, refType: "discuss", refId: topics[0].id }));
      $("tTitle").value = ""; $("tBody").value = ""; $("topicHint").textContent = "";
      location.hash = "#discuss/" + topics[0].id;
    });
  }

  /* ================= 投票 ================= */
  const MODE_TEXT = {
    none: "禁止匿名（所有人实名投票）",
    allow: "允许匿名（投票人自己选择）",
    all: "全部匿名（不显示任何姓名）"
  };

  function loadPolls() { try { return JSON.parse(localStorage.getItem(K.polls) || "[]"); } catch (e) { return []; } }
  function savePolls(a) { try { localStorage.setItem(K.polls, JSON.stringify(a)); return true; } catch (e) { return false; } }

  function pollCounts(p) {
    return p.options.map((_, i) => p.votes.filter((v) => v.opt === i).length);
  }

  function renderPollList() {
    const box = $("pollList");
    const polls = loadPolls();
    const quotaEl = $("pollQuota");
    quotaEl.textContent = (!identity || identity.role === "guest")
      ? "游客只能查看和评论。"
      : "登录用户都可以发起和投票。";
    box.innerHTML = "";
    if (!polls.length) { box.appendChild(emptyBox("还没有投票。")); return; }
    polls.forEach((p) => {
      const a = document.createElement("a");
      a.className = "row";
      a.href = "#poll/" + p.id;
      a.innerHTML = `
        <span class="row-title">${escapeHtml(p.title)}</span>
        <span class="row-meta">${nameHtml(p.author, roleOfName(p.author))} · ${p.time} · 🗳 ${p.votes.length} 票 · 💬 ${(p.comments || []).length}</span>`;
      box.appendChild(a);
    });
  }

  function renderPollDetail(id) {
    const box = $("pollDetail");
    const p = loadPolls().find((x) => String(x.id) === String(id));
    if (!p) { box.innerHTML = '<p class="hint">投票不存在了。<a href="#polls">返回列表</a></p>'; return; }

    const counts = pollCounts(p);
    const total = p.votes.length;
    const max = Math.max(1, Math.max.apply(null, counts));
    const myVote = identity ? p.votes.find((v) => v.uid === identity.uid) : null;
    const canVote = identity && identity.role !== "guest" && !myVote;

    const bars = p.options.map((o, i) => {
      const c = counts[i];
      const pct = total ? Math.round((c * 100) / total) : 0;
      const h = Math.round((c * 100) / max);
      return `<div class="bar-col">
        <span class="bar-count">${c}</span>
        <div class="bar-wrap"><div class="bar" style="height:${h}%"></div></div>
        <span class="bar-label">${escapeHtml(o)}</span>
        <span class="bar-pct">${pct}%</span>
      </div>`;
    }).join("");

    let voteArea = "";
    if (p.closed) {
      voteArea = `<p class="hint">投票已关闭，不能再投票。</p>`;
    } else if (!identity) {
      voteArea = `<p class="hint">登录后才能投票。<a href="#login">去登录</a></p>`;
    } else if (identity.role === "guest") {
      voteArea = `<p class="hint">游客不能投票，登录后才行。</p>`;
    } else if (myVote) {
      const label = p.options[myVote.opt];
      voteArea = `<p class="hint">你已经投给了「${escapeHtml(label)}」${myVote.anon ? "（匿名）" : ""}。</p>`;
    } else {
      const opts = p.options.map((o, i) =>
        `<label class="vote-opt"><input type="radio" name="voteOpt" value="${i}"> ${escapeHtml(o)}</label>`
      ).join("");
      const anonBox = p.settings.mode === "allow"
        ? `<label class="vote-anon"><input type="checkbox" id="voteAnon"> 匿名投票</label>`
        : "";
      voteArea = `<div class="vote-box">${opts}${anonBox}
        <div class="composer-row"><span></span><button type="button" id="voteBtn">投票</button></div>
      </div>`;
    }

    const isCreator = identity && identity.uid === p.authorUid;
    const canSeeAnon = isCreator && p.settings.creatorSees;
    const logs = p.votes.map((v) => {
      const who = (v.anon && !canSeeAnon) ? "匿名用户" : nameHtml(v.name, roleOfName(v.name));
      return `<li>${who} 在 ${v.time} 投给了「${escapeHtml(p.options[v.opt])}」</li>`;
    }).join("");

    const comments = (p.comments || []).map((c) =>
      `<li>${nameHtml(c.author, roleOfName(c.author))}<span class="c-text">${highlight(c.text)}</span></li>`
    ).join("");

    const settingText = MODE_TEXT[p.settings.mode] +
      (p.settings.mode === "none" ? "" : "；匿名者对发起者" + (p.settings.creatorSees ? "可见" : "不可见"));

    box.innerHTML = `
      <a class="back" href="#polls">← 返回投票</a>
      <article class="post">
        <header class="post-head">
          <span class="avatar">${avatarHtml(p.avatar)}</span>
          ${nameHtml(p.author, roleOfName(p.author))} ${roleTag(roleOfName(p.author))}
          ${p.closed ? '<span class="closed-tag">已关闭</span>' : ""}
          <span class="post-time">${p.time}</span>
        </header>
        <h1 class="detail-title">${escapeHtml(p.title)}</h1>
        ${p.desc ? `<p class="post-body">${highlight(p.desc)}</p>` : ""}
        <p class="hint">匿名设置：${settingText}</p>
        <div class="bars">${bars}</div>
        <p class="hint">共 ${total} 票</p>
        ${voteArea}
      </article>

      <section class="post comment-block">
        <h2 class="panel-title">投票日志</h2>
        <ul class="poll-logs">${logs || '<li class="hint">还没有人投票。</li>'}</ul>
      </section>

      <section class="post comment-block">
        <h2 class="panel-title">评论</h2>
        <ul class="comments">${comments || '<li class="hint">还没有评论。</li>'}</ul>
        <form class="comment-form" id="pollCommentForm">
          <input id="pollComment" maxlength="200" placeholder="写条评论……" required>
          <button type="button" class="at-btn" data-at="pollComment">@</button>
          <button type="submit">评论</button>
        </form>
      </section>`;

    if (canManageItem(p)) {
      manageBar(box, [
        {
          label: "删除投票", cls: "danger",
          fn: () => {
            if (!confirm("确定删除「" + p.title + "」？")) return;
            savePolls(loadPolls().filter((x) => String(x.id) !== String(p.id)));
            pushNotify(p.author, { msg: "你的投票「" + p.title + "」被删除了" });
            renderPollList();
            location.hash = "#polls";
          }
        },
        {
          label: p.closed ? "重新开启" : "关闭投票",
          fn: () => {
            const polls = loadPolls();
            const target = polls.find((x) => String(x.id) === String(p.id));
            if (!target) return;
            target.closed = !target.closed;
            savePolls(polls);
            if (target.closed) pushNotify(p.author, { msg: "你的投票「" + p.title + "」被关闭了" });
            renderPollDetail(p.id);
          }
        }
      ]);
    }

    if (canVote) {
      $("voteBtn").addEventListener("click", () => {
        const checked = box.querySelector('input[name="voteOpt"]:checked');
        if (!checked) { alert("先选一个选项。"); return; }
        const opt = Number(checked.value);
        const anonEl = $("voteAnon");
        const anon = p.settings.mode === "all" ? true : (anonEl ? anonEl.checked : false);

        const polls = loadPolls();
        const target = polls.find((x) => String(x.id) === String(p.id));
        if (!target) return;
        if (target.votes.some((v) => v.uid === identity.uid)) { alert("你已经投过票了。"); return; }
        target.votes.push({
          uid: identity.uid,
          name: identity.name,
          role: identity.role,
          opt: opt,
          anon: !!anon,
          time: nowText()
        });
        if (!savePolls(polls)) { alert("本地空间不足，投票没保存上。"); return; }
        renderPollDetail(p.id);
      });
    }

    $("pollCommentForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const text = $("pollComment").value.trim();
      if (!text) return;
      if (!identity) { alert("请先登录，再评论。"); location.hash = "#login"; return; }
      if (isMuted()) { alert("你已被禁言，暂时不能评论。"); return; }
      if (qGet("comment") >= limits().comments) { alert("今日评论额度已用完，请联系管理员。"); return; }

      const polls = loadPolls();
      const target = polls.find((x) => String(x.id) === String(p.id));
      if (!target) return;
      target.comments = target.comments || [];
      target.comments.push({ author: identity.name, role: identity.role, text: text, time: nowText() });
      if (!savePolls(polls)) { alert("本地空间不足，评论没保存上。"); return; }
      qInc("comment");
      pushNotify(target.author, { msg: "回复了你：" + text, refType: "poll", refId: target.id });
      extractMentions(text).forEach((n) => pushNotify(n, { msg: "提到了你：" + text, refType: "poll", refId: target.id }));
      renderPollDetail(p.id);
    });
  }

  let pollOptions = ["", ""];
  function renderOptInputs() {
    const box = $("optList");
    box.innerHTML = "";
    pollOptions.forEach((v, i) => {
      const row = document.createElement("div");
      row.className = "opt-row";
      const input = document.createElement("input");
      input.maxLength = 30;
      input.placeholder = "选项 " + (i + 1);
      input.value = v;
      input.addEventListener("input", () => { pollOptions[i] = input.value; });
      row.appendChild(input);
      if (pollOptions.length > 2) {
        const x = document.createElement("button");
        x.type = "button"; x.className = "mini-link"; x.textContent = "删除";
        x.addEventListener("click", () => { pollOptions.splice(i, 1); renderOptInputs(); });
        row.appendChild(x);
      }
      box.appendChild(row);
    });
  }

  function prepareNewPoll() {
    const allowed = identity && identity.role !== "guest";
    $("pollForm").hidden = !allowed;
    $("newpollHint").hidden = allowed;
    if (allowed) renderOptInputs();
  }

  function bindNewPoll() {
    $("addOpt").addEventListener("click", () => {
      if (pollOptions.length >= 8) return;
      pollOptions.push("");
      renderOptInputs();
    });

    $("pollForm").addEventListener("submit", (e) => {
      e.preventDefault();
      if (isMuted()) { $("pollHint").textContent = "你已被禁言，暂时不能发起投票。"; return; }
      if (!identity || identity.role === "guest") { $("pollHint").textContent = "登录后才能发起投票。"; return; }
      const title = $("pTitle").value.trim();
      if (!title) return;
      const opts = pollOptions.map((s) => s.trim()).filter((s) => s.length > 0);
      if (opts.length < 2) { $("pollHint").textContent = "至少填两个选项。"; return; }
      const modeEl = document.querySelector('input[name="anonMode"]:checked');
      const mode = modeEl ? modeEl.value : "none";

      const polls = loadPolls();
      polls.unshift({
        id: Date.now(),
        author: identity.name,
        authorUid: identity.uid,
        role: identity.role,
        avatar: identity.avatar,
        title: title,
        desc: $("pDesc").value.trim(),
        options: opts,
        settings: { mode: mode, creatorSees: $("creatorSees").checked },
        votes: [],
        comments: [],
        time: nowText()
      });
      if (!savePolls(polls)) { $("pollHint").textContent = "本地空间不足，保存失败。"; return; }

      pollOptions = ["", ""];
      $("pTitle").value = ""; $("pDesc").value = ""; $("pollHint").textContent = "";
      location.hash = "#poll/" + polls[0].id;
    });
  }

  /* ================= 管理页 ================= */
  function renderNavAdmin() {
    const el = $("navAdmin");
    if (el) el.hidden = !isStaff();
  }

  function renderAdmin() {
    renderNavAdmin();
    if (!isStaff()) return;

    // 公告
    const anns = loadAnns();
    const al = $("adminAnnList");
    al.innerHTML = "";
    if (!anns.length) al.appendChild(emptyItem("暂无公告"));
    anns.forEach((a) => {
      const li = document.createElement("li");
      li.innerHTML = `<div class="item-head"><span class="item-title">${escapeHtml(a.title || "公告")}</span><span class="item-meta">${a.time}</span></div>`;
      const del = document.createElement("button");
      del.type = "button"; del.className = "mini-link"; del.textContent = "删除";
      del.addEventListener("click", () => {
        saveAnns(loadAnns().filter((x) => String(x.id) !== String(a.id)));
        pushNotify(a.author, { msg: "你发的公告被删除了" });
        renderAdmin(); renderNotices();
      });
      li.appendChild(del);
      al.appendChild(li);
    });

    // 作业
    const hw = cleanupHw();
    const hl = $("adminHwList");
    hl.innerHTML = "";
    if (!hw.length) hl.appendChild(emptyItem("暂无作业"));
    hw.forEach((h) => {
      const li = document.createElement("li");
      li.innerHTML = `<div class="item-head"><span class="tag">${escapeHtml(h.subject || "作业")}</span><span class="item-title">${escapeHtml(h.title)}</span><span class="item-meta">截止 ${escapeHtml(h.due)}</span></div>`;
      const b = document.createElement("button");
      b.type = "button"; b.className = "mini-link"; b.textContent = "删除";
      b.addEventListener("click", () => {
        saveHw(loadHw().filter((x) => String(x.id) !== String(h.id)));
        renderAdmin(); renderHomework();
      });
      li.appendChild(b);
      hl.appendChild(li);
    });

    // 空用户
    const acc = loadAccounts();
    const eu = Object.keys(acc).map((k) => acc[k]).filter((a) => a.empty);
    const el = $("adminEmptyUsers");
    el.innerHTML = "";
    if (!eu.length) el.appendChild(emptyItem("暂无空账号"));
    eu.forEach((a) => {
      const li = document.createElement("li");
      li.innerHTML = `<div class="item-head"><span class="item-title">UID ${a.uid} · ${escapeHtml(a.name)}</span><span class="item-meta">初始密码：${escapeHtml(a.pass || "")}</span></div>`;
      el.appendChild(li);
    });

    // 用户管理（禁言）
    const ul = $("adminUserList");
    ul.innerHTML = "";
    const users = Object.keys(acc).filter((n) => acc[n].role === "user");
    if (!users.length) ul.appendChild(emptyItem("暂无普通用户"));
    users.forEach((n) => {
      const li = document.createElement("li");
      li.innerHTML = `<div class="item-head">${nameHtml(n, "user")}${acc[n].muted ? '<span class="closed-tag">已禁言</span>' : ""}</div>`;
      const b = document.createElement("button");
      b.type = "button"; b.className = "mini-link"; b.textContent = acc[n].muted ? "解禁" : "禁言";
      b.addEventListener("click", () => {
        const a2 = loadAccounts();
        if (!a2[n]) return;
        a2[n].muted = !a2[n].muted;
        saveAccounts(a2);
        pushNotify(n, { msg: a2[n].muted ? "你被管理员禁言了" : "你已被解除禁言" });
        renderAdmin();
      });
      li.appendChild(b);
      ul.appendChild(li);
    });

    // 精选
    const ids = loadFeaturedIds();
    const fl = $("adminFeatureList");
    fl.innerHTML = "";
    const items = loadItems();
    if (!items.length) fl.appendChild(emptyItem("暂无内容"));
    items.forEach((it) => {
      const on = ids.indexOf(String(it.id)) >= 0;
      const li = document.createElement("li");
      li.innerHTML = `<div class="item-head"><span class="item-title">${escapeHtml(it.title)}</span><span class="item-meta">${nameHtml(it.author, roleOfName(it.author))}</span></div>`;
      const b = document.createElement("button");
      b.type = "button"; b.className = "mini-link"; b.textContent = on ? "取消精选" : "设为精选";
      b.addEventListener("click", () => {
        let list = loadFeaturedIds();
        if (on) list = list.filter((x) => String(x) !== String(it.id));
        else list.push(String(it.id));
        saveFeaturedIds(list);
        if (!on) pushNotify(it.author, { msg: "你的内容「" + it.title + "」被设为精选" });
        renderAdmin(); renderFeatured();
      });
      li.appendChild(b);
      fl.appendChild(li);
    });

    // 管理员设置（仅站长）
    $("adminRoleBlock").hidden = !isOwner();
    if (isOwner()) {
      const rl = $("adminRoleList");
      rl.innerHTML = "";
      Object.keys(acc).filter((n) => acc[n].role !== "owner").forEach((n) => {
        const li = document.createElement("li");
        li.innerHTML = `<div class="item-head">${nameHtml(n, acc[n].role)} ${roleTag(acc[n].role)}</div>`;
        const b = document.createElement("button");
        b.type = "button"; b.className = "mini-link";
        b.textContent = acc[n].role === "admin" ? "取消管理员" : "设为管理员";
        b.addEventListener("click", () => {
          const a2 = loadAccounts();
          if (!a2[n]) return;
          a2[n].role = a2[n].role === "admin" ? "user" : "admin";
          saveAccounts(a2);
          pushNotify(n, { msg: a2[n].role === "admin" ? "你被设为管理员" : "你被取消了管理员" });
          renderAdmin();
        });
        li.appendChild(b);
        rl.appendChild(li);
      });
      if (!rl.children.length) rl.appendChild(emptyItem("暂无其他用户"));
    }
  }

  function bindAdmin() {
    $("userForm").addEventListener("submit", (e) => {
      e.preventDefault();
      if (!isStaff()) return;
      const name = $("newUserName").value.trim();
      const pass = $("newUserPass").value;
      if (!name || !pass) return;
      if (!validName(name)) { $("newUserHint").textContent = "昵称只能使用英文字母。"; return; }
      const r = createAccount(name, pass, "user", true);
      if (r.err) { $("newUserHint").textContent = r.err; return; }
      $("newUserHint").textContent = "已添加，UID：" + r.acc.uid;
      $("newUserName").value = "";
      $("newUserPass").value = "";
      renderAdmin();
    });

    $("hwForm").addEventListener("submit", (e) => {
      e.preventDefault();
      if (!isStaff()) return;
      const subject = $("hwSubject").value.trim();
      const title = $("hwTitle").value.trim();
      const due = $("hwDue").value;
      if (!subject || !title || !due) return;
      const list = loadHw();
      list.unshift({ id: Date.now(), subject: subject, title: title, due: due, desc: $("hwDesc").value.trim(), time: nowText() });
      saveHw(list);
      $("hwSubject").value = ""; $("hwTitle").value = ""; $("hwDue").value = ""; $("hwDesc").value = "";
      renderHomework(); renderAdmin();
    });

    $("annForm").addEventListener("submit", (e) => {
      e.preventDefault();
      if (!isStaff()) return;
      const title = $("annTitle").value.trim();
      const text = $("annText").value.trim();
      if (!title || !text) return;
      const list = loadAnns();
      list.unshift({ id: Date.now(), author: identity.name, authorUid: identity.uid, role: identity.role, title: title, text: text, time: nowText() });
      saveAnns(list);
      $("annTitle").value = "";
      $("annText").value = "";
      renderAdmin(); renderNotices();
    });
  }

  /* ================= 页面切换 ================= */
  const NAV_MAP = { home: "home", content: "content", contentDetail: "content", discuss: "discuss", discussDetail: "discuss", compose: "content", newtopic: "discuss", features: "features", polls: "features", pollDetail: "features", newpoll: "features", admin: "admin", announce: "home", homeworkDetail: "home", login: "login" };
  const PAGES = ["home", "content", "contentDetail", "discuss", "discussDetail", "compose", "newtopic", "features", "polls", "pollDetail", "newpoll", "admin", "announce", "homeworkDetail", "login"];

  function showPage(page) {
    if (PAGES.indexOf(page) < 0) page = "home";
    document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
    const el = $("page-" + page);
    if (el) el.classList.add("active");
    const navPage = NAV_MAP[page] || page;
    document.querySelectorAll(".nav-link").forEach((a) => a.classList.toggle("active", a.dataset.page === navPage));
    $("nav").classList.remove("open");
    window.scrollTo(0, 0);
  }

  function route() {
    renderNavAdmin();
    const raw = (location.hash || "#home").slice(1);
    const parts = raw.split("/");
    const page = parts[0] || "home";
    const param = parts[1] || "";

    if (page === "content" && param) { showPage("contentDetail"); renderContentDetail(param); return; }
    if (page === "discuss" && param) { showPage("discussDetail"); renderTopicDetail(param); return; }
    if (page === "poll" && param) { showPage("pollDetail"); renderPollDetail(param); return; }
    if (page === "announce" && param) { showPage("announce"); renderAnnounceDetail(param); return; }
    if (page === "homework" && param) { showPage("homeworkDetail"); renderHomeworkDetail(param); return; }

    if (page === "admin") {
      if (!isStaff()) { showPage("home"); return; }
      showPage("admin"); renderAdmin(); return;
    }

    showPage(page);
    if (page === "home") renderNotices();
    if (page === "content") renderContentList();
    if (page === "discuss") renderTopicList();
    if (page === "polls") renderPollList();
    if (page === "compose") prepareCompose();
    if (page === "newtopic") prepareNewTopic();
    if (page === "newpoll") prepareNewPoll();
  }

  function bindNav() {
    window.addEventListener("hashchange", route);
    $("navToggle").addEventListener("click", () => { $("nav").classList.toggle("open"); });
    $("noticeToggle").addEventListener("click", () => { noticeExpanded = !noticeExpanded; renderNotices(); });
    $("hwToggle").addEventListener("click", () => { hwExpanded = !hwExpanded; renderHomework(); });
  }

  /* ================= 管理页折叠 ================= */
  function initAdminAccordion() {
    document.querySelectorAll(".admin-block").forEach((block) => {
      const h = block.querySelector(".panel-title");
      if (!h || block.dataset.acc) return;
      block.dataset.acc = "1";
      const body = document.createElement("div");
      body.className = "admin-body";
      body.hidden = true;
      let n = h.nextSibling;
      while (n) { const next = n.nextSibling; body.appendChild(n); n = next; }
      block.appendChild(body);
      h.classList.add("admin-toggle");
      h.addEventListener("click", () => {
        body.hidden = !body.hidden;
        h.classList.toggle("open", !body.hidden);
      });
    });
  }

  /* ================= 统一重渲染 ================= */
  function renderAll() {
    renderChip(); renderAuth(); renderCheckin(); renderBell(); renderNotifyPanel();
    renderNotices(); renderHomework(); renderContentList(); renderTopicList(); renderPollList(); prepareCompose(); prepareNewTopic(); prepareNewPoll(); renderAdmin();
  }

  /* ================= 启动 ================= */
  identity = loadIdentity();
  renderHead();
  renderNotices();
  renderHomework();
  renderFeatured();
  renderChip();
  renderAuth();
  bindAuth();
  bindCheckin();
  bindCompose();
  bindNewTopic();
  bindNewPoll();
  bindAdmin();
  initAdminAccordion();
  bindNav();
  renderContentList();
  renderTopicList();
  renderPollList();
  renderBell();
  route();
})();
