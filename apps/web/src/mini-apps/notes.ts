import { renderMiniAppDocument } from "./sdk";

const BODY = `
<main class="stack">
  <form class="panel stack" id="note-form">
    <label class="mono small muted" for="note-body">Новая запись</label>
    <textarea id="note-body" maxlength="500" placeholder="Что нужно передать следующей смене…" required></textarea>
    <div class="row">
      <button type="submit">Записать</button>
      <button class="ghost" id="clear" type="button">Очистить</button>
      <span class="status" id="status" role="status"></span>
    </div>
  </form>
  <p class="muted small" id="empty">Записей пока нет. Блокнот общий для всего пространства.</p>
  <ul id="note-list"></ul>
  <p class="error" id="error" hidden></p>
</main>
`;

const SCRIPT = `
(function () {
  var form = document.getElementById('note-form');
  var input = document.getElementById('note-body');
  var list = document.getElementById('note-list');
  var who = document.querySelector('.bar .who');
  var status = document.getElementById('status');
  var empty = document.getElementById('empty');
  var errorBox = document.getElementById('error');
  var clear = document.getElementById('clear');
  var notes = [];
  var me = null;
  var armed = false;

  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function fail(error) {
    errorBox.hidden = false;
    errorBox.textContent = error && error.message ? error.message : 'Ошибка связи с хостом';
  }

  function render() {
    list.innerHTML = notes.map(function (note) {
      return '<li class="note"><p>' + esc(note.text) + '</p><footer><span>' + esc(note.author) +
        '</span><time>' + esc(new Date(note.at).toLocaleString('ru-RU')) + '</time></footer></li>';
    }).join('');
    empty.hidden = notes.length > 0;
  }

  Pear.ready().then(function (init) {
    me = init.user;
    who.textContent = (me.displayName || me.username || 'оператор') + ' · ' + init.app.name;
    return Pear.storage.get('notes');
  }).then(function (result) {
    notes = Array.isArray(result.value) ? result.value : [];
    render();
  }).catch(fail);

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var text = input.value.trim();
    if (!text || !me) { return; }
    var next = notes.concat([{
      id: String(Date.now()),
      text: text,
      author: me.displayName || me.username || 'оператор',
      at: new Date().toISOString()
    }]).slice(-60);
    status.textContent = 'Передача…';
    errorBox.hidden = true;
    Pear.storage.set('notes', next).then(function () {
      notes = next;
      input.value = '';
      status.textContent = 'Записано';
      render();
    }).catch(fail);
  });

  clear.addEventListener('click', function () {
    if (!armed) {
      armed = true;
      clear.textContent = 'Точно очистить?';
      clear.classList.add('danger');
      return;
    }
    armed = false;
    clear.textContent = 'Очистить';
    clear.classList.remove('danger');
    Pear.storage.set('notes', []).then(function () {
      notes = [];
      status.textContent = 'Очищено';
      render();
    }).catch(fail);
  });
})();
`;

export const notesMiniAppHtml = renderMiniAppDocument({
  title: "Блокнот бригады",
  icon: "✎",
  body: BODY,
  script: SCRIPT,
});
