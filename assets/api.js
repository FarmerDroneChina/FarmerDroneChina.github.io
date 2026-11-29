/* 云开发接口层 */

const API = (function () {
  "use strict";

  const BASE = "https://redundant-clam-d8g77873kef4d55da.api.tcloudbasegateway.com/v1/rdb/rest/rpc";
  const KEY = "eyJhbGciOiJSUzI1NiIsImtpZCI6IjFlZjY2MThmLWVlZGEtNDhlMy04NTc1LWUwMTk2ZGY4M2VmOSJ9.eyJpc3MiOiJodHRwczovL3JlZHVuZGFudC1jbGFtLWQ4Zzc3ODcza2VmNGQ1NWRhLmFwLXNoYW5naGFpLnRjYi1hcGkudGVuY2VudGNsb3VkYXBpLmNvbSIsInN1YiI6ImFub24iLCJhdWQiOiJyZWR1bmRhbnQtY2xhbS1kOGc3Nzg3M2tlZjRkNTVkYSIsImV4cCI6NDA5OTYxNDQ4OCwiaWF0IjoxNzk1OTMxMjg4LCJub25jZSI6ImFTanBSTlRGVDMyaDlfemFrRlppWFEiLCJhdF9oYXNoIjoiYVNqcFJOVEZUMzJoOV96YWtGWmlYUSIsIm5hbWUiOiJBbm9ueW1vdXMiLCJzY29wZSI6ImFub255bW91cyIsInByb2plY3RfaWQiOiJyZWR1bmRhbnQtY2xhbS1kOGc3Nzg3M2tlZjRkNTVkYSIsIm1ldGEiOnsicGxhdGZvcm0iOiJQdWJsaXNoYWJsZUtleSJ9LCJyb2xlIjoiYW5vbiIsImlzX2Fub255bW91cyI6dHJ1ZSwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiYW5vbnltb3VzIiwicHJvdmlkZXJzIjpbImFub255bW91cyJdfSwidXNlcl9tZXRhZGF0YSI6eyJuYW1lIjoiQW5vbnltb3VzIn0sInVzZXJfdHlwZSI6IiIsImNsaWVudF90eXBlIjoiY2xpZW50X3VzZXIiLCJpc19zeXN0ZW1fYWRtaW4iOmZhbHNlfQ.GZqqvfB9zjyCWv4_QvesXIwfQ5-mLW9vHcYuL1ejfZeBuPMZWdf6i0d-zEPj3kJPZ2RqmMtS8YB-1AQLbdv-iKJSjl-B__PVhWTk5IczzIA_s7gsSOtSV7S0268LY-ckJhnGeFcgo-7As-Wvpr3MfaHC1Rd00NIRyiG3lHlj3lLtDcM_6fOhXaaRNH6kS931toItAOxQeOW2Oq0UWc7xWKBY75lAUSOVegkjDu7ANYjRFkKCDy6WwdNyfSkG9MERECw0BcjRrv4dbrWUPYpLl2joPkTQ41EvaznEWLqrK078L0xwhB5Ji1tKFBI6xEpXR3u-pFDlWNHqv4BJEP_KZA";

  async function rpc(fn, body) {
    const res = await fetch(BASE + "/" + fn, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": KEY,
        "Authorization": "Bearer " + KEY
      },
      body: JSON.stringify(body || {})
    });
    if (!res.ok) {
      let msg = "HTTP " + res.status;
      try { const t = await res.text(); if (t) msg += " " + t; } catch (e) {}
      throw new Error(msg);
    }
    return res.json();
  }

  return {
    rpc: rpc,
    login: (key, pass) => rpc("app_login", { p_key: key, p_pass: pass }),
    bootstrap: (name, pass) => rpc("app_bootstrap", { p_name: name, p_pass: pass }),
    listContent: () => rpc("app_list_content", {}),
    getContent: (id) => rpc("app_get_content", { p_id: id }),
    createContent: (token, title, descr, files) =>
      rpc("app_create_content", { p_token: token, p_title: title, p_descr: descr, p_files: files }),
    deleteContent: (token, id) => rpc("app_delete_content", { p_token: token, p_id: id }),
    voteContent: (token, id, kind) =>
      rpc("app_vote_content", { p_token: token, p_id: id, p_kind: kind }),
    addComment: (token, kind, ref, body) =>
      rpc("app_add_comment", { p_token: token, p_kind: kind, p_ref: ref, p_body: body }),
    listComments: (kind, ref) => rpc("app_list_comments", { p_kind: kind, p_ref: ref }),
    notifications: (token) => rpc("app_my_notifications", { p_token: token }),
    markRead: (token, id) => rpc("app_mark_read", { p_token: token, p_id: id })
  };
})();
