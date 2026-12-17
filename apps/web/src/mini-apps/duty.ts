import { renderMiniAppDocument } from "./sdk";

const BODY = `
<main class="stack">
  <p class="muted small mono">Неделя <span id="week"></span> · <span id="tz"></span></p>
  <div class="days" id="days"></div>
  <div class="row">
    <button class="ghost" id="reset" type="button">Сбросить неделю</button>
    <span class="status" id="status" role="status"></span>
  </div>
  <p class="error" id="error" hidden></p>
</main>
`;

const SCRIPT = `
(function () {
  var daysBox = document.getElementById('days');
  var weekLabel = document.getElementById('week');
  var tzLabel = document.getElementById('tz');
  var status = document.getElementById('status');
  var errorBox = document.getElementById('error');
  var reset = document.getElementById('reset');
  var members = [];
  var duty = {};
  var weekStart = '';
  var todayKey = '';
  var me = null;

  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function fail(error) {
    errorBox.hidden = false;
    errorBox.textContent = error && error.message ? error.message : 'Ошибка связи с хостом';
  }

  function pad(value) { return value < 10 ? '0' + value : String(value); }

  function isoDate(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function mondayOf(date) {
    var copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    var shift = (copy.getDay() + 6) % 7;
    copy.setDate(copy.getDate() - shift);
    return copy;
  }

  function memberName(userId) {
    for (var index = 0; index < members.length; index += 1) {
      if (members[index].userId === userId) {
        return members[index].displayName || members[index].username || 'участник';
      }
    }
    return null;
  }

  function render() {
    var start = new Date(weekStart + 'T00:00:00');
    var rows = [];
    for (var offset = 0; offset < 7; offset += 1) {
      var day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
      var key = isoDate(day);
      var current = duty[key] || '';
      var options = ['<option value="">— свободен —</option>'];
      for (var index = 0; index < members.length; index += 1) {
        var member = members[index];
        options.push('<option value="' + esc(member.userId) + '"' +
          (member.userId === current ? ' selected' : '') + '>' +
          esc(member.displayName || member.username || 'участник') + '</option>');
      }
      rows.push('<div class="day' + (key === todayKey ? ' today' : '') + '">' +
        '<span class="label">' + esc(day.toLocaleDateString('ru-RU', { weekday: 'short', day: '2-digit', month: 'short' })) + '</span>' +
        '<select data-day="' + key + '" aria-label="Дежурный на ' + key + '">' + options.join('') + '</select>' +
        '</div>');
    }
    daysBox.innerHTML = rows.join('');
    weekLabel.textContent = start.toLocaleDateString('ru-RU', { day: '2-digit', month: 'long' }) + ' — ' +
      new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6).toLocaleDateString('ru-RU', { day: '2-digit', month: 'long' });
  }

  dutyBox();

  function dutyBox() {    daysBox.addEventListener('change', function (event) {
      var select = event.target;
      if (!select || select.tagName !== 'SELECT') { return; }
      var key = select.getAttribute('data-day');
      if (!key) { return; }
      if (select.value) { duty[key] = select.value; } else { delete duty[key]; }
      status.textContent = 'Сохраняем…';
      errorBox.hidden = true;
      Pear.storage.set('roster', { weekStart: weekStart, duty: duty }).then(function () {
        status.textContent = 'График обновлён';
        render();
      }).catch(fail);
    });
  }

  reset.addEventListener('click', function () {
    duty = {};
    Pear.storage.set('roster', { weekStart: weekStart, duty: { } }).then(function () {
      status.textContent = 'Неделя очищена';
      render();
    }).catch(fail);
  });

  Promise.all([Pear.ready(), Pear.members.list(), Pear.workspace.get(), Pear.storage.get('roster')])
    .then(function (results) {
      var init = results[0];
      var list = results[1];
      var workspace = results[2];
      var stored = results[3];
      me = init.user;
      document.querySelector('.bar .who').textContent = (me.displayName || me.username || 'оператор');
      members = Array.isArray(list.items) ? list.items : [];
      tzLabel.textContent = workspace.timezone || init.user.timezone || 'UTC';
      weekStart = isoDate(mondayOf(new Date()));
      todayKey = isoDate(new Date());
      var value = stored.value;
      if (value && value.weekStart === weekStart && value.duty && typeof value.duty === 'object') {
        duty = value.duty;
      }
      if (members.length === 0) {
        daysBox.innerHTML = '<p class="muted small">В пространстве нет участников.</p>';
        return;
      }
      render();
    })
    .catch(fail);
})();
`;

export const dutyMiniAppHtml = renderMiniAppDocument({
  title: "Дежурный по связи",
  icon: "◷",
  body: BODY,
  script: SCRIPT,
});
