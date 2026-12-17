/**
 * Static shell for built-in mini-apps. The whole document (styles, SDK and the
 * app script) is inlined and rendered into a sandboxed iframe via `srcDoc`, so
 * the app has an opaque origin: no cookies, no storage, no direct network.
 * The only way out is `parent.postMessage`, which the host validates.
 */
export const MINI_APP_STYLES = `
:root {
  color-scheme: dark;
  --void: #0c100b;
  --panel: #141a10;
  --line: #39432a;
  --phosphor: #ffb000;
  --phosphor-dim: #b98933;
  --paper: #f0e7ce;
  --dim: #9c9784;
  --patina: #78a26f;
  --rust: #c2563a;
}
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; }
body {
  background:
    radial-gradient(circle at 50% 0%, rgba(255, 176, 0, 0.06), transparent 60%),
    var(--void);
  color: var(--paper);
  font: 14px/1.5 "IBM Plex Sans", "Segoe UI", system-ui, sans-serif;
  padding: 18px;
}
h1, h2 { margin: 0; font-weight: 600; letter-spacing: 0.04em; }
button, select, textarea, input {
  font-family: "JetBrains Mono", "Cascadia Mono", ui-monospace, monospace;
  font-size: 13px;
}
button {
  cursor: pointer;
  border: 1px solid rgba(255, 176, 0, 0.6);
  background: rgba(255, 176, 0, 0.1);
  color: var(--phosphor);
  padding: 7px 12px;
  text-transform: uppercase;
  letter-spacing: 0.14em;
  font-size: 11px;
}
button:hover { background: rgba(255, 176, 0, 0.2); }
button:disabled { opacity: 0.45; cursor: not-allowed; }
button.ghost {
  border-color: var(--line);
  background: transparent;
  color: var(--dim);
}
button.ghost:hover { border-color: rgba(255, 176, 0, 0.5); color: var(--phosphor); }
button.danger { border-color: rgba(194, 86, 58, 0.6); background: transparent; color: var(--rust); }
textarea, select, input[type="text"] {
  width: 100%;
  background: rgba(10, 14, 8, 0.8);
  border: 1px solid var(--line);
  color: var(--paper);
  padding: 8px 10px;
  outline: none;
}
textarea:focus, select:focus, input:focus { border-color: rgba(255, 176, 0, 0.6); }
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 14px;
}
.bar .icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid rgba(255, 176, 0, 0.5);
  color: var(--phosphor);
  font-size: 16px;
}
.bar .title { font-size: 15px; letter-spacing: 0.08em; }
.bar .who { margin-left: auto; color: var(--dim); }
.mono { font-family: "JetBrains Mono", ui-monospace, monospace; }
.muted { color: var(--dim); }
.small { font-size: 11px; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.stack { display: flex; flex-direction: column; gap: 10px; }
.status { color: var(--phosphor-dim); font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; }
.panel { border: 1px solid var(--line); background: rgba(20, 26, 16, 0.7); padding: 12px; }
ul { list-style: none; margin: 0; padding: 0; }
.note { border: 1px solid var(--line); background: rgba(20, 26, 16, 0.65); padding: 10px 12px; margin-bottom: 8px; }
.note p { margin: 0 0 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
.note footer { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; color: var(--dim); font-size: 10px; font-family: "JetBrains Mono", monospace; }
.days { display: flex; flex-direction: column; gap: 6px; }
.day { display: grid; grid-template-columns: 92px 1fr; gap: 10px; align-items: center; border: 1px solid var(--line); padding: 7px 10px; }
.day.today { border-color: rgba(255, 176, 0, 0.5); background: rgba(255, 176, 0, 0.05); }
.day .label { font-family: "JetBrains Mono", monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--dim); }
.day.today .label { color: var(--phosphor); }
.feed { display: flex; flex-direction: column; gap: 8px; max-height: 55vh; overflow-y: auto; }
.msg { border-left: 2px solid var(--line); padding: 4px 0 4px 10px; }
.msg .meta { color: var(--dim); font-size: 10px; font-family: "JetBrains Mono", monospace; }
.msg p { margin: 3px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.error { border: 1px solid rgba(194, 86, 58, 0.6); background: rgba(194, 86, 58, 0.12); padding: 8px 10px; color: var(--paper); font-size: 12px; }
`;

/** Tiny client SDK: promise-based `window.Pear` over the postMessage channel. */
export const MINI_APP_SDK = `
(function () {
  var CHANNEL = "pear-mini-app/1";
  var pending = {};
  var seq = 0;
  var initResolve;
  var ready = new Promise(function (resolve) { initResolve = resolve; });

  function call(method, params) {
    return ready.then(function () {
      return new Promise(function (resolve, reject) {
        seq += 1;
        var id = "r" + seq;
        pending[id] = { resolve: resolve, reject: reject };
        parent.postMessage({ channel: CHANNEL, kind: "request", id: id, method: method, params: params }, "*");
      });
    });
  }

  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || data.channel !== CHANNEL) { return; }
    if (data.kind === "init") { initResolve(data); return; }
    if (data.kind === "response") {
      var entry = pending[data.id];
      if (!entry) { return; }
      delete pending[data.id];
      if (data.ok) { entry.resolve(data.result); }
      else { entry.reject(new Error((data.error && data.error.message) || "Хост отклонил запрос")); }
    }
  });

  window.Pear = {
    ready: function () { return ready; },
    workspace: { get: function () { return call("workspace.get", {}); } },
    members: { list: function () { return call("members.list", {}); } },
    chats: { list: function () { return call("chats.list", {}); } },
    messages: { recent: function (chatId, limit) { return call("messages.recent", { chatId: chatId, limit: limit || 20 }); } },
    storage: {
      get: function (key) { return call("storage.get", { key: key }); },
      set: function (key, value) { return call("storage.set", { key: key, value: value }); }
    }
  };
})();
`;

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ??
      character,
  );
}

export function renderMiniAppDocument(input: {
  title: string;
  icon: string;
  body: string;
  script: string;
}): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(input.title)}</title>
<style>${MINI_APP_STYLES}</style>
</head>
<body>
<header class="bar">
  <span class="icon" aria-hidden="true">${escapeHtml(input.icon)}</span>
  <span class="title">${escapeHtml(input.title)}</span>
  <span class="who mono small"></span>
</header>
${input.body}
<script>${MINI_APP_SDK}</script>
<script>${input.script}</script>
</body>
</html>`;
}
