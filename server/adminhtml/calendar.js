(function () {
  'use strict';
  var boot = document.getElementById('cal-boot');
  if (!boot) return;
  var CSRF = boot.getAttribute('data-csrf') || '';
  var state = {
    year: parseInt(boot.getAttribute('data-year'), 10),
    month: parseInt(boot.getAttribute('data-month'), 10),
    data: null,
    undoId: null,
    undoTimer: null,
    popDayBtn: null,
    reopen: null,
    reopenOpener: null,
    closeEditId: null,
    selectedDayIso: null,
    closeAwaitingAnyway: false,
    pendingCloseBody: null,
    traps: {}
  };

  var ICONS = {
    stay: '<svg class="mi" aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6"/><path d="M3 18h18"/><path d="M7 10V7h4v3"/></svg>',
    cleaning: '<svg class="mi" aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/></svg>',
    owner: '<svg class="mi" aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/></svg>',
    maint: '<svg class="mi" aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-2.4z"/></svg>',
    other: '<svg class="mi" aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    pending: '<svg class="mi" aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
  };

  var REASONS = [
    { id: 'cleaning', label: 'Cleaning', cls: 'rtag--cleaning', icon: ICONS.cleaning },
    { id: 'maintenance', label: 'Maintenance', cls: 'rtag--maint', icon: ICONS.maint },
    { id: 'owner_use', label: 'Owner use', cls: 'rtag--owner', icon: ICONS.owner },
    { id: 'other', label: 'Other', cls: 'rtag--other', icon: ICONS.other }
  ];

  var DETAIL_TAGS = {
    stay: { cls: 'rtag--stay', icon: ICONS.stay, label: 'Approved stay' },
    pending: { cls: 'rtag--pending', icon: ICONS.pending, label: 'Pending request' }
  };

  function listArr(v) {
    return Array.isArray(v) ? v : [];
  }

  function isMobileSheet() {
    return window.matchMedia('(max-width: 767px)').matches;
  }

  function isoToDisplay(iso) {
    if (!iso || iso.length < 10) return iso;
    var p = iso.split('-');
    return p[2] + '.' + p[1] + '.' + p[0];
  }

  function displayToIso(text) {
    var m = (text || '').trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (!m) return null;
    return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  }

  function daysInclusive(fromIso, toIso) {
    var a = new Date(fromIso + 'T12:00:00Z');
    var b = new Date(toIso + 'T12:00:00Z');
    return Math.round((b - a) / 86400000) + 1;
  }

  function defaultCloseFromIso() {
    if (state.selectedDayIso) return state.selectedDayIso;
    return state.year + '-' + String(state.month).padStart(2, '0') + '-01';
  }

  function api(method, path, body) {
    var opts = { method: method, headers: { 'X-CSRF-Token': CSRF, Accept: 'application/json' } };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) {
          var err = new Error((j && j.error) || 'request failed');
          err.status = r.status;
          err.body = j;
          throw err;
        }
        return j;
      });
    });
  }

  function loadMonth(y, m) {
    return api('GET', '/api/admin/calendar?year=' + y + '&month=' + m).then(function (payload) {
      payload.closed_ranges = listArr(payload.closed_ranges);
      payload.stays = listArr(payload.stays);
      payload.days = listArr(payload.days);
      state.data = payload;
      state.year = payload.year;
      state.month = payload.month;
      renderAll();
    });
  }

  function renderAll() {
    var d = state.data;
    if (!d) return;
    document.getElementById('cal-title').textContent = d.month_title;
    document.getElementById('stays-month-label').textContent = 'in ' + d.month_title.split(' ')[0];
    renderGrid(d);
    renderClosedList(listArr(d.closed_ranges));
    renderStays(listArr(d.stays));
  }

  function labHtml(day) {
    if (!day.label) return '';
    var icon = '';
    if (day.detail.kind === 'stay') icon = ICONS.stay;
    else if (day.detail.kind === 'cleaning' || day.detail.reason === 'cleaning') icon = ICONS.cleaning;
    else if (day.detail.reason === 'owner_use') icon = ICONS.owner;
    else if (day.detail.reason === 'maintenance') icon = ICONS.maint;
    else if (day.detail.kind === 'closed') icon = ICONS.other;
    else if (day.detail.kind === 'pending') icon = ICONS.pending;
    return '<span class="ad__lab">' + icon + '<span>' + escapeHtml(day.label) + '</span></span>';
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  }

  function renderGrid(d) {
    var cells = document.getElementById('cal-cells');
    cells.innerHTML = '';
    for (var i = 0; i < d.pad_cells; i++) {
      var pad = document.createElement('span');
      pad.className = 'ad ad--pad';
      pad.setAttribute('aria-hidden', 'true');
      cells.appendChild(pad);
    }
    d.days.forEach(function (day, idx) {
      var n = parseInt(day.date.slice(8, 10), 10);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = day.classes;
      btn.setAttribute('aria-label', day.aria);
      btn.setAttribute('role', 'gridcell');
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.dataset.idx = String(idx);
      btn.innerHTML = '<span class="ad__n">' + n + '</span>' + labHtml(day);
      btn.addEventListener('click', function () { openDayDetail(btn, day); });
      cells.appendChild(btn);
    });
  }

  function rtag(reason, text) {
    var m = DETAIL_TAGS[reason] || REASONS.find(function (r) { return r.id === reason; }) || REASONS[3];
    return '<span class="rtag ' + m.cls + '">' + m.icon + escapeHtml(text || m.label) + '</span>';
  }

  function renderClosedList(rows) {
    var ul = document.getElementById('closed-list');
    ul.innerHTML = '';
    if (!rows.length) {
      ul.innerHTML = '<li><span class="cl-dates"><small>No closed dates in this month.</small></span></li>';
      return;
    }
    rows.forEach(function (cr) {
      var li = document.createElement('li');
      var dr = cr.from === cr.to ? isoToDisplay(cr.from) : isoToDisplay(cr.from) + ' – ' + isoToDisplay(cr.to);
      var note = cr.note ? ' · Note: ' + escapeHtml(cr.note) : '';
      li.innerHTML = '<span class="cl-dates"><strong class="num">' + dr + '</strong><small>' +
        rtag(cr.reason, cr.reason_label) + ' · ' + cr.day_count + ' day' + (cr.day_count === 1 ? '' : 's') + note +
        '</small></span><span class="cl-actions">' +
        '<button type="button" class="btn-secondary cl-edit" data-id="' + escapeHtml(cr.id) + '">Edit</button>' +
        '<button type="button" class="btn-secondary cl-reopen" data-id="' + escapeHtml(cr.id) + '" data-from="' + cr.from + '" data-to="' + cr.to + '">Reopen…</button></span>';
      ul.appendChild(li);
    });
    ul.querySelectorAll('.cl-edit').forEach(function (b) {
      b.addEventListener('click', function () { closeDayDetail(); openClosePanelForEdit(b.dataset.id); });
    });
    ul.querySelectorAll('.cl-reopen').forEach(function (b) {
      b.addEventListener('click', function () { openReopenDialog(b, b.dataset.id, b.dataset.from, b.dataset.to, null); });
    });
  }

  function renderStays(stays) {
    var ul = document.getElementById('stays-list');
    ul.innerHTML = '';
    if (!stays.length) {
      ul.innerHTML = '<li><span class="cl-dates"><small>No approved stays this month.</small></span></li>';
      return;
    }
    stays.forEach(function (s) {
      var li = document.createElement('li');
      var fake = s.fake_tag ? ' ' + s.fake_tag : '';
      li.innerHTML = '<span class="cl-dates"><strong>' + escapeHtml(s.guest_name) + escapeHtml(fake) + '</strong><small class="num">' +
        escapeHtml(s.date_range) + ' · ' + s.nights + ' nights</small></span>';
      ul.appendChild(li);
    });
  }

  function buildDetailContent(day) {
    var d = day.detail;
    var html = '';
    if (d.kind === 'stay') {
      html += '<p class="pop__kind">' + rtag('stay', 'Approved stay') + '</p>';
      html += '<h4 class="pop__title">' + escapeHtml(d.guest_name) + (d.fake_tag ? ' ' + escapeHtml(d.fake_tag) : '') + '</h4>';
      html += '<dl class="pop__dl"><dt>Dates</dt><dd class="num">' + escapeHtml(d.date_range) + ' · ' + d.nights + ' nights</dd>';
      html += '<dt>Status</dt><dd>' + escapeHtml(d.status_label || 'Approved') + '</dd>';
      if (d.cleaning_days) {
        html += '<dt>Cleaning days</dt><dd class="num">' + escapeHtml(d.cleaning_days) + '</dd>';
      }
      html += '</dl>';
      html += '<div class="pop__acts"><a class="cta-primary act-primary" href="/admin/reservations/' + escapeHtml(d.reservation_id) + '">Open reservation ›</a></div>';
    } else if (d.kind === 'cleaning') {
      html += '<p class="pop__kind">' + rtag('cleaning', 'Cleaning') + '</p>';
      if (d.manual_close) {
        html += '<h4 class="pop__title num">' + isoToDisplay(d.from) + (d.from !== d.to ? ' – ' + isoToDisplay(d.to) : '') + '</h4>';
        html += '<dl class="pop__dl"><dt>Reason</dt><dd>' + escapeHtml(d.reason_label) + '</dd>';
        if (d.note) html += '<dt>Private note</dt><dd>' + escapeHtml(d.note) + '</dd>';
        if (d.closed_by) html += '<dt>Closed by</dt><dd>' + escapeHtml(d.closed_by) + '</dd>';
        if (d.closed_at) html += '<dt>When</dt><dd class="num">' + escapeHtml(d.closed_at) + '</dd>';
        html += '</dl>';
      } else {
        var guest = escapeHtml(d.follow_guest) + (d.fake_tag ? ' ' + escapeHtml(d.fake_tag) : '');
        html += '<h4 class="pop__title">Cleaning / free day after ' + guest + '</h4>';
        html += '<p class="pop__txt">' + escapeHtml(d.cleaning_note) + '</p>';
        html += '<p class="pop__txt pop__muted">Set automatically from the approved stay. Guests see this day struck through.</p>';
      }
    } else if (d.kind === 'closed') {
      if (d.reason === 'cleaning') {
        html += '<p class="pop__kind">' + rtag('cleaning', 'Cleaning') + '</p>';
      } else {
        html += '<p class="pop__kind">' + rtag(d.reason, 'Closed · ' + d.reason_label) + '</p>';
      }
      html += '<h4 class="pop__title num">' + isoToDisplay(d.from) + (d.from !== d.to ? ' – ' + isoToDisplay(d.to) : '') + ' · ' + d.day_count + ' day' + (d.day_count === 1 ? '' : 's') + '</h4>';
      html += '<dl class="pop__dl"><dt>Reason</dt><dd>' + escapeHtml(d.reason_label) + '</dd>';
      if (d.note) html += '<dt>Private note</dt><dd>' + escapeHtml(d.note) + '</dd>';
      if (d.closed_by) html += '<dt>Closed by</dt><dd>' + escapeHtml(d.closed_by) + '</dd>';
      if (d.closed_at) html += '<dt>When</dt><dd class="num">' + escapeHtml(d.closed_at) + '</dd>';
      html += '</dl><p class="pop__txt pop__muted">Closed dates have no cleaning days around them.</p>';
      html += '<div class="pop__acts"><button type="button" class="cta-primary act-primary pop-edit" data-id="' + escapeHtml(d.closed_range_id) + '">Edit</button>';
      html += '<button type="button" class="btn-secondary pop-reopen" data-id="' + escapeHtml(d.closed_range_id) + '" data-from="' + d.from + '" data-to="' + d.to + '" data-day="' + day.date + '">Reopen…</button></div>';
    } else if (d.kind === 'pending') {
      html += '<p class="pop__kind">' + rtag('pending', 'Pending request') + '</p>';
      html += '<h4 class="pop__title">' + escapeHtml(d.guest_name) + (d.fake_tag ? ' ' + escapeHtml(d.fake_tag) : '') + '</h4>';
      html += '<dl class="pop__dl"><dt>Dates</dt><dd class="num">' + escapeHtml(d.date_range) + ' · ' + d.nights + ' nights</dd>';
      html += '<dt>Status</dt><dd>' + escapeHtml(d.status_label || 'Awaiting approval') + '</dd></dl>';
      html += '<p class="pop__txt">Pending requests do not block the public calendar. Guests can still request these dates until a stay is approved.</p>';
      html += '<div class="pop__acts"><a class="cta-primary act-primary" href="/admin/reservations/' + escapeHtml(d.reservation_id) + '">Open reservation ›</a></div>';
    } else {
      html += '<p class="pop__kind"><span class="rtag rtag--free">Free</span></p>';
      html += '<h4 class="pop__title num">' + isoToDisplay(day.date) + '</h4>';
      html += '<p class="pop__txt">This day is open for guest requests.</p>';
      html += '<div class="pop__acts"><button type="button" class="cta-primary act-primary pop-close-day" data-date="' + day.date + '">Close this date</button></div>';
    }
    return html;
  }

  function wireDetailActions(container, day) {
    container.querySelectorAll('.pop-close-day').forEach(function (b) {
      b.addEventListener('click', function () {
        var iso = b.getAttribute('data-date');
        closeDayDetail();
        openClosePanel(iso, iso);
      });
    });
    container.querySelectorAll('.pop-edit').forEach(function (b) {
      b.addEventListener('click', function () {
        closeDayDetail();
        openClosePanelForEdit(b.dataset.id);
      });
    });
    container.querySelectorAll('.pop-reopen').forEach(function (b) {
      b.addEventListener('click', function () {
        openReopenDialog(b, b.dataset.id, b.dataset.from, b.dataset.to, b.dataset.day);
      });
    });
  }

  function openDayDetail(btn, day) {
    closeDayDetail();
    state.popDayBtn = btn;
    state.selectedDayIso = day.date;
    btn.classList.add('ad--active');
    var html = buildDetailContent(day);
    if (isMobileSheet()) {
      var pop = document.getElementById('cal-pop');
      document.getElementById('pop-body').innerHTML = html;
      wireDetailActions(pop, day);
      pop.hidden = false;
      pop.removeAttribute('hidden');
      document.getElementById('sheet-backdrop').hidden = false;
      document.getElementById('sheet-backdrop').removeAttribute('hidden');
      trapFocusIn('pop', pop);
      var focusable = pop.querySelector('button, a');
      if (focusable) focusable.focus();
    } else {
      var panel = document.getElementById('detail-panel');
      document.getElementById('detail-body').innerHTML = html;
      wireDetailActions(panel, day);
      panel.hidden = false;
      panel.removeAttribute('hidden');
      trapFocusIn('detail', panel);
      var f = panel.querySelector('button, a');
      if (f) f.focus();
    }
  }

  function trapFocusIn(key, container) {
    removeTrap(key);
    state.traps[key] = function (e) {
      if (e.key !== 'Tab') return;
      var nodes = container.querySelectorAll('button, a[href], input, [tabindex]:not([tabindex="-1"])');
      var list = Array.prototype.filter.call(nodes, function (n) { return !n.disabled && n.offsetParent !== null; });
      if (!list.length) return;
      var first = list[0];
      var last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    container.addEventListener('keydown', state.traps[key]);
  }

  function removeTrap(key) {
    var container = key === 'pop' ? document.getElementById('cal-pop')
      : key === 'detail' ? document.getElementById('detail-panel')
        : document.getElementById('reopen-dialog');
    if (state.traps[key] && container) {
      container.removeEventListener('keydown', state.traps[key]);
    }
    delete state.traps[key];
  }

  function closeDayDetail() {
    var ret = state.popDayBtn;
    var pop = document.getElementById('cal-pop');
    pop.hidden = true;
    pop.setAttribute('hidden', '');
    document.getElementById('sheet-backdrop').hidden = true;
    document.getElementById('sheet-backdrop').setAttribute('hidden', '');
    removeTrap('pop');
    var panel = document.getElementById('detail-panel');
    panel.hidden = true;
    panel.setAttribute('hidden', '');
    removeTrap('detail');
    if (state.popDayBtn) {
      state.popDayBtn.classList.remove('ad--active');
      state.popDayBtn = null;
    }
    return ret;
  }

  function initReasonRadios() {
    var wrap = document.getElementById('close-reasons');
    wrap.innerHTML = REASONS.map(function (r) {
      var checked = r.id === 'owner_use' ? ' checked' : '';
      return '<label class="rdo rdo--' + r.id.replace('_', '') + '"><input type="radio" name="close-reason" value="' + r.id + '"' + checked + '> <span class="rtag ' + r.cls + '">' + r.icon + escapeHtml(r.label) + '</span></label>';
    }).join('');
  }

  function selectedReason() {
    var el = document.querySelector('input[name="close-reason"]:checked');
    return el ? el.value : 'owner_use';
  }

  function resetCloseFlow() {
    state.closeAwaitingAnyway = false;
    state.pendingCloseBody = null;
    var warn = document.getElementById('close-warn');
    warn.hidden = true;
    warn.innerHTML = '';
    warn.setAttribute('hidden', '');
    var err = document.getElementById('close-err');
    err.hidden = true;
    err.textContent = '';
    err.setAttribute('hidden', '');
  }

  function updateCloseSummary() {
    var from = displayToIso(document.getElementById('close-from').value);
    var to = displayToIso(document.getElementById('close-to').value);
    var sum = document.getElementById('close-sum');
    var submit = document.getElementById('close-submit');
    if (!from || !to || from > to) {
      sum.textContent = 'Enter a valid from and to date.';
      return;
    }
    var n = daysInclusive(from, to);
    sum.innerHTML = n + ' day' + (n === 1 ? '' : 's') + ' will be closed: <strong class="num">' +
      isoToDisplay(from) + (from !== to ? ' – ' + isoToDisplay(to) : '') + '</strong>. Guests will see them struck through and can\'t request them.';
    if (state.closeAwaitingAnyway) {
      submit.textContent = 'Close anyway';
    } else if (state.closeEditId) {
      submit.textContent = 'Save changes';
    } else {
      submit.textContent = 'Close ' + n + ' day' + (n === 1 ? '' : 's');
    }
  }

  function openClosePanel(fromIso, toIso) {
    state.closeEditId = null;
    resetCloseFlow();
    document.getElementById('close-panel').hidden = false;
    document.getElementById('close-panel').removeAttribute('hidden');
    document.getElementById('close-note').value = '';
    document.getElementById('close-from').value = isoToDisplay(fromIso);
    document.getElementById('close-to').value = isoToDisplay(toIso || fromIso);
    var owner = document.querySelector('input[name="close-reason"][value="owner_use"]');
    if (owner) owner.checked = true;
    updateCloseSummary();
    document.getElementById('close-from').focus();
  }

  function openClosePanelForEdit(id) {
    var row = listArr(state.data && state.data.closed_ranges).find(function (r) { return r.id === id; });
    if (!row) return;
    state.closeEditId = id;
    resetCloseFlow();
    document.getElementById('close-panel').hidden = false;
    document.getElementById('close-panel').removeAttribute('hidden');
    document.getElementById('close-from').value = isoToDisplay(row.from);
    document.getElementById('close-to').value = isoToDisplay(row.to);
    document.getElementById('close-note').value = row.note || '';
    var rad = document.querySelector('input[name="close-reason"][value="' + row.reason + '"]');
    if (rad) rad.checked = true;
    updateCloseSummary();
  }

  function hideClosePanel() {
    document.getElementById('close-panel').hidden = true;
    document.getElementById('close-panel').setAttribute('hidden', '');
    state.closeEditId = null;
    resetCloseFlow();
  }

  function showCloseWarnings(warnings) {
    var box = document.getElementById('close-warn');
    if (!warnings || !warnings.length) {
      box.hidden = true;
      box.innerHTML = '';
      box.setAttribute('hidden', '');
      return;
    }
    box.hidden = false;
    box.removeAttribute('hidden');
    box.className = 'notice notice--warn';
    box.setAttribute('role', 'alert');
    box.innerHTML = '<h3><span aria-hidden="true">⚠</span> These dates include an approved stay</h3>' +
      warnings.map(function (w) { return '<p>' + escapeHtml(w) + '</p>'; }).join('') +
      '<p>Closing is allowed. The stay stays approved; the days will also be marked as closed.</p>';
  }

  function showCloseError(msg) {
    var box = document.getElementById('close-err');
    box.hidden = false;
    box.removeAttribute('hidden');
    box.textContent = msg;
  }

  function showUndo(rangeId, label) {
    clearTimeout(state.undoTimer);
    state.undoId = rangeId;
    var banner = document.getElementById('undo-banner');
    document.getElementById('undo-text').textContent = label || 'Dates closed.';
    banner.hidden = false;
    banner.removeAttribute('hidden');
    state.undoTimer = setTimeout(function () {
      banner.hidden = true;
      banner.setAttribute('hidden', '');
      state.undoId = null;
    }, 10000);
  }

  function doClose(body) {
    var p = state.closeEditId
      ? api('PATCH', '/api/admin/closed-ranges/' + encodeURIComponent(state.closeEditId), body)
      : api('POST', '/api/admin/closed-ranges', body);
    return p.then(function (resp) {
      var createdId = resp.created && resp.created.id;
      hideClosePanel();
      return loadMonth(state.year, state.month).then(function () {
        if (createdId) {
          var cr = resp.created;
          showUndo(createdId, 'Closed ' + isoToDisplay(cr.from) + (cr.from !== cr.to ? ' – ' + isoToDisplay(cr.to) : '') + '.');
        }
      });
    });
  }

  function submitClose() {
    var from = displayToIso(document.getElementById('close-from').value);
    var to = displayToIso(document.getElementById('close-to').value);
    if (!from || !to || from > to) return;
    var body = { from: from, to: to, reason: selectedReason(), note: document.getElementById('close-note').value.trim() };

    if (state.closeEditId) {
      doClose(body).catch(function (err) {
        if (err.status === 409) showCloseError(err.message);
      });
      return;
    }

    if (state.closeAwaitingAnyway && state.pendingCloseBody) {
      doClose(state.pendingCloseBody).catch(function (err) {
        if (err.status === 409) showCloseError(err.message);
      });
      return;
    }

    api('POST', '/api/admin/closed-ranges', Object.assign({}, body, { preview: true }))
      .then(function (resp) {
        if (resp.warnings && resp.warnings.length) {
          state.pendingCloseBody = body;
          state.closeAwaitingAnyway = true;
          showCloseWarnings(resp.warnings);
          updateCloseSummary();
          return;
        }
        return doClose(body);
      })
      .catch(function (err) {
        if (err.status === 409) showCloseError(err.message);
      });
  }

  function openReopenDialog(openerEl, id, from, to, dayIso) {
    if (isMobileSheet()) {
      closeDayDetail();
    } else {
      removeTrap('detail');
    }
    state.reopen = { id: id, from: from, to: to, day: dayIso };
    state.reopenOpener = openerEl;
    document.getElementById('reopen-day-label').textContent = dayIso ? isoToDisplay(dayIso) : 'this day';
    var dayRadio = document.querySelector('input[name="reopen-scope"][value="day"]');
    dayRadio.disabled = !dayIso;
    document.querySelector('input[name="reopen-scope"][value="range"]').checked = true;
    var dlg = document.getElementById('reopen-dialog');
    dlg.hidden = false;
    dlg.removeAttribute('hidden');
    trapFocusIn('reopen', dlg);
    document.getElementById('reopen-confirm').focus();
  }

  function closeReopenDialog() {
    var dlg = document.getElementById('reopen-dialog');
    dlg.hidden = true;
    dlg.setAttribute('hidden', '');
    removeTrap('reopen');
    var opener = state.reopenOpener;
    state.reopen = null;
    state.reopenOpener = null;
    if (opener && opener.focus) {
      window.requestAnimationFrame(function () {
        if (opener.isConnected) opener.focus();
      });
    }
  }

  function confirmReopen() {
    var r = state.reopen;
    if (!r) return;
    var scope = document.querySelector('input[name="reopen-scope"]:checked').value;
    var p = scope === 'day' && r.day
      ? api('DELETE', '/api/admin/closed-ranges/' + encodeURIComponent(r.id) + '/days/' + r.day)
      : api('DELETE', '/api/admin/closed-ranges/' + encodeURIComponent(r.id));
    p.then(function () {
      closeReopenDialog();
      clearUndo();
      return loadMonth(state.year, state.month);
    });
  }

  function clearUndo() {
    clearTimeout(state.undoTimer);
    state.undoId = null;
    var banner = document.getElementById('undo-banner');
    banner.hidden = true;
    banner.setAttribute('hidden', '');
  }

  document.getElementById('cal-prev').addEventListener('click', function () {
    var m = state.month - 1;
    var y = state.year;
    if (m < 1) { m = 12; y--; }
    var ret = closeDayDetail();
    clearUndo();
    loadMonth(y, m).then(function () { if (ret) ret.focus(); });
  });
  document.getElementById('cal-next').addEventListener('click', function () {
    var m = state.month + 1;
    var y = state.year;
    if (m > 12) { m = 1; y++; }
    var ret = closeDayDetail();
    clearUndo();
    loadMonth(y, m).then(function () { if (ret) ret.focus(); });
  });
  document.getElementById('close-cta').addEventListener('click', function () {
    var from = defaultCloseFromIso();
    openClosePanel(from, from);
  });
  document.getElementById('close-cancel').addEventListener('click', hideClosePanel);
  document.getElementById('close-submit').addEventListener('click', submitClose);
  document.getElementById('close-from').addEventListener('input', updateCloseSummary);
  document.getElementById('close-to').addEventListener('input', updateCloseSummary);
  document.getElementById('pop-close').addEventListener('click', function () {
    var ret = closeDayDetail();
    if (ret) ret.focus();
  });
  document.getElementById('detail-close').addEventListener('click', function () {
    var ret = closeDayDetail();
    if (ret) ret.focus();
  });
  document.getElementById('sheet-backdrop').addEventListener('click', function () {
    var ret = closeDayDetail();
    if (ret) ret.focus();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      var dlg = document.getElementById('reopen-dialog');
      if (!dlg.hidden) {
        closeReopenDialog();
        return;
      }
      if (!document.getElementById('cal-pop').hidden || !document.getElementById('detail-panel').hidden) {
        var ret = closeDayDetail();
        if (ret) ret.focus();
      }
    }
  });
  document.getElementById('undo-btn').addEventListener('click', function () {
    if (!state.undoId) return;
    api('DELETE', '/api/admin/closed-ranges/' + encodeURIComponent(state.undoId)).then(function () {
      clearUndo();
      loadMonth(state.year, state.month);
    });
  });
  document.getElementById('reopen-confirm').addEventListener('click', confirmReopen);
  document.getElementById('reopen-cancel').addEventListener('click', closeReopenDialog);

  initReasonRadios();
  loadMonth(state.year, state.month);
})();