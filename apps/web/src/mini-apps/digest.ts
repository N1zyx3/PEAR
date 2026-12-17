import { renderMiniAppDocument } from "./sdk";

const BODY = `
<main class="stack">
  <div class="row">
    <select id="channel" aria-label="Канал или группа"></select>
    <button class="ghost" id="refresh" type="button">Обновить</button>
    <span class="status" id="status" role="status"></span>
  </div>
  <div class="feed" id="feed"></div>
  <p class="error" id="error" hidden></p>
</main>
`;

const SCRIPT = `
(function () {
  var select = document.getElementById('channel');
  var feed = document.getElementById('feed');
  var status = document.getElementById('status');
  var errorBox = document.getElementById('error');
  var refresh = document.getElementById('refresh');
  var chats = [];
  var activeId = '';

  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function fail(error) {
    errorBox.hidden = false;
    errorBox.textContent = error && error.message ? error.message : 'Ошибка связи с хостом';
  }

  function load() {
    if (!activeId) { return; }
    status.textContent = 'Читаем канал…';
    errorBox.hidden = true;
    Pear.messages.recent(activeId, 25).then(function (result) {
      var items = Array.isArray(result.items) ? result.items : [];
      if (items.length === 0) {
        feed.innerHTML = '<p class="muted small">В этом канале пока нет сообщений.</p>';
      } else {
        feed.innerHTML = items.map(function (message) {
          var author = message.author && (message.author.displayName || message.author.username);
          return '<article class="msg"><p class="meta">' + esc(author || 'автор') + ' · ' +
            esc(new Date(message.createdAt).toLocaleString('ru-RU')) + '</p><p>' +
            esc(String(message.text || '').slice(0, 400)) + '</p></article>';
        }).join('');
      }
      status.textContent = items.length + ' сообщ.';
    }).catch(fail);
  }

  select.addEventListener('change', function () {
    activeId = select.value;
    load();
  });

  refresh.addEventListener('click', load);

  Pear.ready().then(function (init) {
    document.querySelector('.bar .who').textContent = init.user.displayName || init.user.username || 'оператор';
    return Pear.chats.list();
  }).then(function (result) {
    chats = Array.isArray(result.items) ? result.items : [];
    if (chats.length === 0) {
      select.innerHTML = '<option value="">Нет доступных каналов</option>';
      select.disabled = true;
      refresh.disabled = true;
      feed.innerHTML = '<p class="muted small">Каналы и группы появятся, когда вы вступите хотя бы в один.</p>';
      return;
    }
    select.innerHTML = chats.map(function (chat) {
      return '<option value="' + esc(chat.id) + '">' + esc(chat.name || 'Без названия') + '</option>';
    }).join('');
    activeId = chats[0].id;
    load();
  }).catch(fail);
})();
`;

export const digestMiniAppHtml = renderMiniAppDocument({
  title: "Пульс каналов",
  icon: "≋",
  body: BODY,
  script: SCRIPT,
});
