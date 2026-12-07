// Radar Senja dashboard — renders window.RADAR (written by main.ts as data.js).
// Static and offline: no network calls, every filter runs over the board in memory.
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) return;
  var rows = R.rows.slice();

  var $ = function (id) { return document.getElementById(id); };
  var money = function (n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  };
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  $('as-of').textContent = R.as_of;
  $('source').textContent = R.source;
  $('model-note').textContent = R.model_note;
  $('stats').innerHTML =
    '<div class="stat"><b>' + R.scanned + '</b><small>protocols scanned</small></div>' +
    '<div class="stat"><b>' + R.pre_token + '</b><small>record no token</small></div>' +
    '<div class="stat"><b>' + rows.length + '</b><small>rows ranked</small></div>' +
    '<div class="stat"><b>' + R.watchlist_size + '/' + R.watchlist_size + '</b><small>watchlist covered</small></div>';

  var catSel = $('f-category');
  var cats = [];
  var chainSel = $('f-chain');
  var chains = [];
  rows.forEach(function (r) {
    var c = r.category || '(uncategorised)';
    if (cats.indexOf(c) < 0) cats.push(c);
    r.chains.forEach(function (ch) { if (chains.indexOf(ch) < 0) chains.push(ch); });
  });
  cats.sort(); chains.sort();
  cats.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o); });
  chains.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; chainSel.appendChild(o); });

  var state = { q: '', category: '', chain: '', tvl: 0, watch: false, sort: 'rank', selected: null };

  function ageYears(r) {
    if (!r.listed_at) return -1;
    return (Date.parse(R.as_of) - Date.parse(r.listed_at)) / (365.25 * 864e5);
  }

  function visible() {
    var out = rows.filter(function (r) {
      if (state.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(state.q) < 0) return false;
      if (state.category && (r.category || '(uncategorised)') !== state.category) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.tvl && r.tvl_usd < state.tvl) return false;
      if (state.watch && !r.watchlist) return false;
      return true;
    });
    var by = {
      rank: function (a, b) { return a.rank - b.rank; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0); },
      age: function (a, b) { return ageYears(b) - ageYears(a); },
      name: function (a, b) { return a.name < b.name ? -1 : 1; }
    };
    out.sort(by[state.sort] || by.rank);
    return out;
  }

  function render() {
    var list = visible();
    $('count').textContent = list.length + ' of ' + rows.length + ' protocols';
    var html = '';
    list.forEach(function (r) {
      var change = r.change_7d === null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%';
      var cls = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      html += '<tr data-slug="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="selected"' : '') + '>' +
        '<td>' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '<br><span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + cls + '">' + change + '</td>' +
        '<td class="num">×' + r.multiple.toFixed(2) + '</td>' +
        '<td class="num implied">' + money(r.implied_value_usd) + '</td></tr>';
    });
    $('rows').innerHTML = html || '<tr><td colspan="8">No protocol matches these filters.</td></tr>';
    Array.prototype.forEach.call(document.querySelectorAll('#rows tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { select(tr.getAttribute('data-slug'), true); });
    });
  }

  function factor(label, value, pct) {
    return '<div class="factor"><span>' + label + '</span><span class="bar"><i style="width:' + Math.max(3, Math.min(100, pct)) + '%"></i></span><span class="val">×' + value.toFixed(2) + '</span></div>';
  }

  function select(slug, scroll) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    state.selected = slug;
    var age = ageYears(r);
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    $('detail').innerHTML =
      '<h2>' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<div class="slug">' + esc(r.slug) + ' · rank #' + r.rank + ' of ' + rows.length + '</div>' +
      '<div class="big"><small>Implied launch value</small>' + money(r.implied_value_usd) + '</div>' +
      '<p class="meta">TVL ' + money(r.tvl_usd) + ' · ' + esc(r.category || 'uncategorised') + ' · on ' + esc(r.chains.join(', ')) +
      '<br>Tracked since ' + (r.listed_at || 'unknown') + (age >= 0 ? ' (' + age.toFixed(1) + ' years)' : '') +
      ' · 7-day TVL change ' + (r.change_7d === null ? 'not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</p>' +
      '<div class="factors">' +
      factor('Category multiple', r.multiple, r.multiple * 100) +
      factor('Growth', r.growth_factor, r.growth_factor * 50) +
      factor('Maturity', r.maturity_factor, (r.maturity_factor - 0.7) * 200) +
      factor('Chain breadth', r.chain_factor, (r.chain_factor - 0.9) * 300) +
      '</div>' +
      '<p class="meta">The record shows no token for this protocol. The implied value is what a token launch would be worth if the protocol\'s record stayed as the snapshot froze it.</p>' +
      '<h3>How to farm it</h3><ol>' + steps + '</ol>';
    render();
    if (scroll) $('detail').scrollIntoView({ block: 'nearest' });
  }

  function bind(id, ev, fn) { $(id).addEventListener(ev, fn); }
  bind('q', 'input', function () { state.q = this.value.trim().toLowerCase(); render(); });
  bind('f-category', 'change', function () { state.category = this.value; render(); });
  bind('f-chain', 'change', function () { state.chain = this.value; render(); });
  bind('f-tvl', 'change', function () { state.tvl = Number(this.value); render(); });
  bind('f-watch', 'change', function () { state.watch = this.checked; render(); });
  bind('f-sort', 'change', function () { state.sort = this.value; render(); });

  // Linkable views, also used for the entry's screenshots:
  // ?watch=1, ?category=Lending, ?chain=Solana, ?detail=<slug>, ?sort=tvl
  var params = new URLSearchParams(location.search);
  if (params.get('watch') === '1') { state.watch = true; $('f-watch').checked = true; }
  if (params.get('category')) { state.category = params.get('category'); catSel.value = state.category; }
  if (params.get('chain')) { state.chain = params.get('chain'); chainSel.value = state.chain; }
  if (params.get('sort')) { state.sort = params.get('sort'); $('f-sort').value = state.sort; }
  render();
  if (params.get('detail')) select(params.get('detail'), false);
  else if (rows.length) select(rows[0].slug, false);
})();
