/* GT CCC control room: one page app over /api. */
(function () {
  'use strict';

  // ---------- helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'style') e.style.cssText = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) e.append(kid instanceof Node ? kid : String(kid));
    return e;
  };
  const nf0 = d3.format(',.0f');
  const F = {
    kes: (v) => (v == null ? '—' : 'KES ' + nf0(v)),
    kesk: (v) => {
      if (v == null) return '—';
      const a = Math.abs(v), s = v < 0 ? '−' : '';
      return a >= 1e6 ? `${s}KES ${d3.format('.2~f')(a / 1e6)}M` : a >= 1e3 ? `${s}KES ${d3.format('.1~f')(a / 1e3)}K` : `${s}KES ${nf0(a)}`;
    },
    pct: (v) => (v == null ? '—' : d3.format('.1%')(v)),
    pct0: (v) => (v == null ? '—' : d3.format('.0%')(v)),
    dec1: (v) => (v == null ? '—' : d3.format('.1f')(v)),
    int: (v) => (v == null ? '—' : d3.format(',')(Math.round(v))),
    cases: (v) => (v == null ? '—' : d3.format(',.1~f')(v)),
  };
  const tone = (node, t) => { if (t && t !== 'none') node.classList.add('t-' + t); return node; };
  const b = (text, t) => tone(el('b', {}, text), t);
  const chip = (text, t) => tone(el('span', {class: 'chip'}, text), t);
  const clock = (hhmm) => { if (!hhmm) return '—'; const [h, m] = hhmm.split(':').map(Number); return `${(h % 12) || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('ccc:' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('ccc:' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
  };
  const api = async (path, opts) => {
    const r = await fetch(path, opts);
    if (!r.ok) { let m = r.statusText; try { m = (await r.json()).detail || m; } catch (e) { /* not json */ } throw new Error(m); }
    return r.json();
  };
  const toast = (msg) => { const t = el('div', {class: 'toast', role: 'status'}, msg); document.body.append(t); setTimeout(() => t.remove(), 3200); };
  const tip = $('#tip');
  const showTip = (evt, title, lines) => {
    tip.replaceChildren(el('b', {}, title), ...lines.map((l) => el('div', {}, l)));
    tip.hidden = false;
    const x = Math.min(evt.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
    const y = Math.max(8, evt.clientY - tip.offsetHeight - 10);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  };
  const hideTip = () => { tip.hidden = true; };
  const subColor = (name) => {
    const i = (S.data && S.data.subregions || []).indexOf(name);
    return i >= 0 ? `var(--s${(i % 4) + 1})` : 'var(--ink)';
  };

  // ---------- state ----------
  const S = {
    day: null, region: store.get('region', null), subregion: null, data: null, view: 'overview',
    repFilter: 'all', repSort: store.get('repSort', 'sales'), repMode: 'live', selectedRep: null, issueFilter: 'open',
  };

  async function load() {
    const q = new URLSearchParams();
    if (S.day) q.set('day', S.day);
    if (S.region) q.set('region', S.region);
    if (S.subregion) q.set('subregion', S.subregion);
    try {
      S.data = await api('/api/dashboard?' + q);
    } catch (e) {
      $('#view').replaceChildren(el('div', {class: 'card empty'}, el('strong', {}, 'The server did not answer'), e.message));
      return;
    }
    S.day = S.data.day; S.region = S.data.region; S.subregion = S.data.subregion;
    store.set('region', S.region);
    renderTop();
    render();
  }

  // ---------- top bar ----------
  function fillSelect(sel, options, value) {
    sel.replaceChildren(...options.map(([v, t]) => el('option', {value: v}, t)));
    sel.value = value ?? '';
  }
  function renderTop() {
    const d = S.data;
    $('#app-name').textContent = d.settings.app_name;
    const days = d.days.length ? d.days : [d.day];
    fillSelect($('#pick-day'), days.map((x) => [x, new Date(x + 'T00:00').toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'})]), d.day);
    fillSelect($('#pick-region'), Object.keys(d.regions).map((r) => [r, r]), d.region);
    fillSelect($('#pick-sub'), [['', 'All subregions'], ...d.subregions.map((s) => [s, s])], d.subregion || '');
    const dot = $('#live-dot');
    dot.className = 'dot';
    if (d.empty) {
      $('#live-asof').textContent = 'No sales report uploaded for this day';
      dot.classList.add('none');
    } else {
      $('#live-asof').textContent = `Data as of ${d.as_of_label}`;
      const age = d.day === todayISO() ? nowMin() - toMin(d.as_of.slice(11, 16)) : 0;
      dot.classList.add(age > 150 ? 'stale' : 'ok');
    }
    updateNextLine();
  }
  function updateNextLine() {
    const d = S.data;
    if (!d) return;
    const sched = d.schedule || [];
    if (d.day !== todayISO()) { $('#live-next').textContent = 'Viewing a past day'; return; }
    const n = nowMin();
    const next = sched.find((c) => toMin(c.time) >= n);
    if (!next) { $('#live-next').textContent = 'All checkpoints done for today'; return; }
    const mins = toMin(next.time) - n;
    $('#live-next').textContent = `Next report ${next.label}${mins <= 120 ? ` in ${mins} min` : ''}${next.uploaded ? ' · data in' : ''}`;
  }
  $('#pick-day').addEventListener('change', (e) => { S.day = e.target.value; load(); });
  $('#pick-region').addEventListener('change', (e) => { S.region = e.target.value; S.subregion = null; load(); });
  $('#pick-sub').addEventListener('change', (e) => { S.subregion = e.target.value || null; load(); });

  // ---------- router ----------
  function route() {
    const h = location.hash.slice(1) || 'overview';
    const [view, arg] = h.split('/');
    S.view = view === 'rep' ? 'reps' : ['overview', 'reps', 'focus', 'issues', 'data', 'settings'].includes(view) ? view : 'overview';
    document.querySelectorAll('.side a').forEach((a) => a.classList.toggle('on', a.dataset.view === S.view));
    if (S.data) render();
    if (view === 'rep' && arg) openRep(decodeURIComponent(arg));
  }
  window.addEventListener('hashchange', route);

  function render() {
    const v = $('#view');
    const d = S.data;
    const views = {overview: viewOverview, reps: viewReps, focus: viewFocus, issues: viewIssues, data: viewData, settings: viewSettings};
    if (d.empty && !['data', 'settings', 'issues'].includes(S.view)) {
      v.replaceChildren(el('div', {class: 'card empty'},
        el('strong', {}, 'No sales report for this day yet'),
        el('p', {}, 'Upload the sales-by-reps and export-master files from the SFA to start the day.'),
        el('a', {class: 'btn', href: '#data'}, 'Go to Data uploads')));
      return;
    }
    v.replaceChildren(...views[S.view]());
    if (S.selectedRep) renderDrawer();
  }

  // ---------- shared pieces ----------
  const areaRow = (name) => S.data.areas.find((a) => a.area === name);
  const scopeArea = () => areaRow(S.subregion || S.region);
  const subAreas = () => S.data.areas.filter((a) => a.level === 'subregion' && (!S.subregion || a.area === S.subregion));

  function head(title, text, ...right) {
    return el('div', {class: 'head'}, el('div', {}, el('h2', {}, title), text ? el('p', {}, text) : null), right.length ? el('div', {class: 'toolbar'}, ...right) : null);
  }

  function split(field, fmt, toneField) {
    const subs = S.data.areas.filter((a) => a.level === 'subregion');
    if (S.subregion || subs.length < 2) return null;
    return el('div', {class: 'split'}, subs.map((a) => el('div', {}, el('span', {}, a.area), tone(el('strong', {}, fmt(a)), toneField ? a[toneField] : null))));
  }

  function tile(label, num, numTone, sub, splitNode) {
    return el('div', {class: 'tile'}, el('div', {class: 'tile-label'}, label), tone(el('div', {class: 'tile-num'}, num), numTone), el('div', {class: 'tile-sub'}, sub), splitNode);
  }

  // ---------- overview ----------
  function viewOverview() {
    const d = S.data, A = scopeArea();
    const fl = d.focus_lines[0];
    const tiles = el('div', {class: 'tiles'},
      tile('Sales booked', F.kes(A.sales), null, A.daily_target ? `${F.pct0(A.achievement)} of ${F.kesk(A.daily_target)} · ${A.pace_gap >= 0 ? 'ahead by ' : 'behind by '}${F.kesk(Math.abs(A.pace_gap))}` : 'No targets loaded',
        split('sales', (a) => `${F.kesk(a.sales)} · ${F.pct0(a.achievement)}`, 'tone_achievement')),
      tile('Active reps', `${A.reps_active} / ${A.reps_total}`, A.reps_active < A.reps_total ? 'watch' : 'good', 'Checked in today', split('reps_active', (a) => `${a.reps_active} / ${a.reps_total}`)),
      tile('Outlet check-ins', `${F.int(A.actual_visits)} / ${F.int(A.planned_visits)}`, A.tone_checkin_rate, `${F.pct0(A.checkin_rate)} of planned with ${F.pct0(d.elapsed)} of the day gone`, split('checkin_rate', (a) => F.pct0(a.checkin_rate), 'tone_checkin_rate')),
      tile('Productivity', F.pct(A.productivity), A.tone_productivity, 'Unique successful ÷ actual visits', split('productivity', (a) => F.pct(a.productivity), 'tone_productivity')),
      tile('LPPC', F.dec1(A.lppc), A.tone_lppc, 'Order lines ÷ productive calls', split('lppc', (a) => F.dec1(a.lppc), 'tone_lppc')),
      fl ? tile(fl, `${F.cases(A.focus[fl].cases)} cs`, A.focus[fl].tone, A.focus[fl].target ? `${F.pct0(A.focus[fl].achievement)} of ${F.cases(A.focus[fl].target)} cases` : 'No case target', split('f', (a) => `${F.cases(a.focus[fl].cases)} cs`)) : null,
    );
    const legend = el('div', {class: 'legend'}, subAreas().map((a) => el('span', {}, el('i', {class: 'swatch', style: `background:${subColor(a.area)}`}), a.area)),
      el('span', {}, el('i', {class: 'swatch', style: 'background:var(--ink)'}), (S.subregion || S.region) + ' total'),
      el('span', {}, el('i', {class: 'swatch', style: 'background:var(--pace)'}), 'Pace to target'));
    const paceBox = el('div', {class: 'chart'});
    requestAnimationFrame(() => paceChart(paceBox));
    return [
      head(`${S.subregion || S.region}: today so far`, `${new Date(d.day + 'T00:00').toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long'})} · data as of ${d.as_of_label} · ${F.pct0(d.elapsed)} of the selling day gone · targets ${d.month} ÷ ${d.selling_days} selling days`),
      el('div', {class: 'grid wide'},
        el('section', {class: 'card'}, el('h3', {}, 'Where things stand'), el('div', {class: 'story'}, ...regionStory())),
        el('section', {class: 'card'}, el('h3', {}, 'Act on before the next checkpoint'), el('p', {class: 'note'}, 'Overdue cases first, then reps by how far behind they are, then focus line gaps'), actionList())),
      tiles,
      el('section', {class: 'card'}, el('div', {class: 'card-head'}, el('h3', {}, 'Sales pace through the day'), el('p', {class: 'note'}, 'Share of daily target booked at each upload. Above the grey line means ahead of pace.')), legend, paceBox),
      el('div', {class: 'grid wide'},
        el('section', {class: 'card'}, el('h3', {}, 'Subregion comparison'), compareTable()),
        el('section', {class: 'card'}, el('h3', {}, 'Highest and lowest reps'), el('p', {class: 'note'}, 'Active reps. Sales value and achievement against pace are ranked separately.'), rankTable())),
      el('section', {class: 'card'}, el('div', {class: 'card-head'}, el('h3', {}, 'All regions'), el('p', {class: 'note'}, 'Every region in today\'s sales report. Click one to switch to it. Add regions to the CCC in Settings.')), regionsTable()),
    ];
  }

  function regionStory() {
    const d = S.data, A = scopeArea(), name = S.subregion || S.region;
    const reps = d.reps;
    const ps = [];
    ps.push(el('p', {}, `By ${d.as_of_label}, ${name} has booked `, b(F.kes(A.sales)),
      A.daily_target ? [`, `, b(F.pct0(A.achievement), A.tone_achievement), ` of the ${F.kesk(A.daily_target)} daily target. With ${F.pct0(d.elapsed)} of the selling day gone, that is `,
        b(`${A.pace_gap >= 0 ? 'ahead of pace by' : 'behind pace by'} ${F.kesk(Math.abs(A.pace_gap))}`, A.pace_gap >= 0 ? 'good' : 'act'), '.'] : '. Targets for this month are not loaded yet.'));
    const subs = subAreas().filter((a) => a.achievement != null).sort((x, y) => y.achievement - x.achievement);
    const notStarted = reps.filter((r) => r.actual_visits === 0).map((r) => r.rep);
    const idle = reps.filter((r) => r.state.startsWith('Idle')).map((r) => r.rep);
    const p2 = [];
    if (subs.length > 1) p2.push(`${subs[0].area} leads at `, b(F.pct0(subs[0].achievement), subs[0].tone_achievement), `; ${subs[subs.length - 1].area} trails at `, b(F.pct0(subs[subs.length - 1].achievement), subs[subs.length - 1].tone_achievement), '. ');
    p2.push(`${A.reps_active} of ${A.reps_total} reps have checked in`);
    if (notStarted.length) p2.push('; ', b(notStarted.join(', '), 'act'), notStarted.length === 1 ? ' has not started' : ' have not started');
    if (idle.length) p2.push('; ', b(idle.join(', '), 'watch'), ` ${idle.length === 1 ? 'has' : 'have'} had no activity for over ${d.settings.active_window_minutes} minutes`);
    p2.push('.');
    ps.push(el('p', {}, ...p2));
    const worst = [['tone_checkin_rate', 'Check-in completion'], ['tone_productivity', 'Productivity'], ['tone_lppc', 'LPPC']].find(([k]) => A[k] === 'act');
    ps.push(el('p', {}, `Field execution: ${A.actual_visits} of ${A.planned_visits} planned visits done, Productivity `, b(F.pct(A.productivity), A.tone_productivity), ', LPPC ', b(F.dec1(A.lppc), A.tone_lppc), '. ', worst ? `${worst[1]} is the biggest gap.` : 'All three are on track.'));
    const act = reps.filter((r) => r.actual_visits > 0);
    if (act.length) {
      const top = [...act].sort((x, y) => y.sales - x.sales)[0];
      const low = [...act].filter((r) => r.achievement_vs_pace != null).sort((x, y) => x.achievement_vs_pace - y.achievement_vs_pace)[0];
      ps.push(el('p', {}, 'Top seller: ', b(top.rep), ` with ${F.kes(top.sales)}`, top.achievement != null ? [`, `, b(F.pct0(top.achievement_vs_pace) + ' of pace', top.tone_achievement)] : '', '.',
        low && low !== top ? [' Furthest behind: ', b(low.rep, 'act'), ` at ${F.pct0(low.achievement_vs_pace)} of pace.`] : ''));
    }
    d.focus_lines.forEach((fl) => {
      const f = A.focus[fl];
      if (!f) return;
      ps.push(el('p', {}, `${fl}: ${F.cases(f.cases)} cases to ${f.outlets} outlets`, f.target ? [', ', b(F.pct0(f.achievement) + ' of target', f.tone)] : '', f.not_sold_by.length ? ['; not yet sold by ', b(f.not_sold_by.join(', '), 'act')] : '', '.'));
    });
    ps.push(el('p', {}, `Issues: ${A.issues_reported} logged, ${A.issues_open} open, `, b(`${A.issues_overdue} past deadline`, A.issues_overdue ? 'act' : 'good'), '.'));
    return ps;
  }

  function actionList() {
    const d = S.data, items = [];
    const pb = d.settings.playbook;
    d.issues.filter((i) => i.overdue).forEach((i) => items.push(el('li', {}, b(`Chase: ${i.rep || i.subregion}`, 'act'), ` ${i.issue_type.toLowerCase()}, due ${i.deadline_label}. `, el('span', {class: 'who'}, i.owner))));
    const sev = ['Not active', 'Low check-ins', 'Low productivity', 'Behind target', 'Low LPPC', 'Low focus sales'];
    const openKey = new Set(d.issues.filter((i) => i.status !== 'Resolved').map((i) => i.rep + '|' + i.issue_type));
    [...d.reps].filter((r) => r.flags.length).sort((x, y) => (x.achievement_vs_pace ?? -1) - (y.achievement_vs_pace ?? -1)).forEach((r) => {
      const f = [...r.flags].sort((x, y) => sev.indexOf(x) - sev.indexOf(y))[0];
      if (openKey.has(r.rep + '|' + f) || (f === 'Not active' && openKey.has(r.rep + '|Not active'))) return;
      const [what, who] = pb[f] || ['Follow up', 'Supervisor'];
      items.push(el('li', {}, el('a', {href: '#rep/' + encodeURIComponent(r.key)}, b(r.rep, f === 'Not active' ? 'act' : 'watch')), ` ${f.toLowerCase()}: ${what.charAt(0).toLowerCase() + what.slice(1)}. `, el('span', {class: 'who'}, who)));
    });
    if (!items.length) items.push(el('li', {}, 'Nothing needs action now. Every rep is on pace and no case is overdue.'));
    return el('ol', {class: 'actions'}, items.slice(0, 8));
  }

  function compareTable() {
    const cols = [...subAreas(), ...(S.subregion ? [] : [scopeArea()])];
    const rows = [
      ['Reps active / total', (a) => `${a.reps_active} / ${a.reps_total}`],
      ['Visits done / planned', (a) => `${F.int(a.actual_visits)} / ${F.int(a.planned_visits)}`],
      ['Check-in completion', (a) => F.pct0(a.checkin_rate), 'tone_checkin_rate'],
      ['Productivity', (a) => F.pct(a.productivity), 'tone_productivity'],
      ['LPPC', (a) => F.dec1(a.lppc), 'tone_lppc'],
      ['Daily target', (a) => F.kes(a.daily_target)],
      ['Sales', (a) => F.kes(a.sales)],
      ['Achieved', (a) => F.pct0(a.achievement), 'tone_achievement'],
      ['Ahead (+) / behind (−) pace', (a) => (a.pace_gap == null ? '—' : (a.pace_gap >= 0 ? '+' : '') + F.kesk(a.pace_gap)), 'tone_achievement'],
      ...S.data.focus_lines.map((fl) => [`${fl} cases`, (a) => `${F.cases(a.focus[fl].cases)}${a.focus[fl].target ? ' / ' + F.cases(a.focus[fl].target) : ''}`]),
      ['Orders', (a) => F.int(a.orders)],
      ['Issues open / past deadline', (a) => `${a.issues_open} / ${a.issues_overdue}`],
    ];
    return el('div', {class: 'tw'}, el('table', {class: 't'},
      el('thead', {}, el('tr', {}, el('th', {}, 'Indicator'), cols.map((c) => el('th', {class: 'n'}, c.level === 'region' ? c.area + ' total' : c.area)))),
      el('tbody', {}, rows.map(([label, f, t]) => el('tr', {}, el('th', {scope: 'row', style: 'font-weight:400'}, label), cols.map((c) => tone(el('td', {class: 'n'}, f(c)), t ? c[t] : null)))))));
  }

  function rankTable() {
    const act = S.data.reps.filter((r) => r.actual_visits > 0);
    if (!act.length) return el('p', {class: 'note'}, 'No active reps yet.');
    const groups = [[S.subregion || S.region, act], ...(S.subregion ? [] : subAreas().map((a) => [a.area, act.filter((r) => r.subregion === a.area)]))];
    const body = [];
    groups.forEach(([name, rs]) => {
      if (!rs.length) return;
      const bySales = [...rs].sort((x, y) => y.sales - x.sales);
      const byPace = rs.filter((r) => r.achievement_vs_pace != null).sort((x, y) => y.achievement_vs_pace - x.achievement_vs_pace);
      body.push(el('tr', {}, el('td', {}, name), el('td', {}, 'Sales'), el('td', {}, bySales[0].rep), el('td', {class: 'n t-good'}, F.kesk(bySales[0].sales)), el('td', {}, bySales.at(-1).rep), el('td', {class: 'n t-act'}, F.kesk(bySales.at(-1).sales))));
      if (byPace.length) body.push(el('tr', {}, el('td', {}, name), el('td', {}, 'Vs pace'), el('td', {}, byPace[0].rep), el('td', {class: 'n t-good'}, F.pct0(byPace[0].achievement_vs_pace)), el('td', {}, byPace.at(-1).rep), el('td', {class: 'n t-act'}, F.pct0(byPace.at(-1).achievement_vs_pace))));
    });
    return el('div', {class: 'tw'}, el('table', {class: 't'}, el('thead', {}, el('tr', {}, ['Area', 'Ranked by', 'Highest', '', 'Lowest', ''].map((h, i) => el('th', {class: i % 2 && i > 1 ? 'n' : null}, h)))), el('tbody', {}, body)));
  }

  function regionsTable() {
    return el('div', {class: 'tw'}, el('table', {class: 't'},
      el('thead', {}, el('tr', {}, ['Region', 'Subregions', 'Active reps', 'Check-ins', 'Productivity', 'Sales', 'Achieved'].map((h, i) => el('th', {class: i ? 'n' : null}, h)))),
      el('tbody', {}, S.data.all_regions.map((r) => el('tr', {class: 'click' + (r.area === S.region ? ' on' : ''), onclick: () => { S.region = r.area; S.subregion = null; load(); }},
        el('td', {}, r.area), el('td', {class: 'n'}, r.subregions), el('td', {class: 'n'}, `${r.reps_active} / ${r.reps_total}`), el('td', {class: 'n'}, F.pct0(r.checkin_rate)),
        tone(el('td', {class: 'n'}, F.pct(r.productivity)), r.tone_productivity), el('td', {class: 'n'}, F.kes(r.sales)), tone(el('td', {class: 'n'}, F.pct0(r.achievement)), r.tone_achievement))))));
  }

  // ---------- charts ----------
  function paceChart(box) {
    const d = S.data;
    const width = Math.max(300, box.clientWidth), height = 260, m = {t: 12, r: 120, b: 26, l: 40};
    const day = d.day, ds = d.settings.day_start, de = d.settings.day_end;
    const t0 = new Date(`${day}T${ds}`), t1 = new Date(`${day}T${de}`);
    const names = [...subAreas().map((a) => a.area), S.subregion ? null : S.region].filter(Boolean);
    const series = names.map((n) => ({name: n, color: n === S.region ? 'var(--ink)' : subColor(n),
      pts: [{t: t0, pct: 0, sales: 0}, ...d.timeline.map((row) => ({t: new Date(row.time), pct: row[n] && row[n].target ? row[n].sales / row[n].target : 0, sales: row[n] ? row[n].sales : 0, label: row.label}))]}));
    const ymax = Math.max(1, d3.max(series, (s) => d3.max(s.pts, (p) => p.pct)) || 0);
    const x = d3.scaleTime([t0, t1], [m.l, width - m.r]);
    const y = d3.scaleLinear([0, ymax], [height - m.b, m.t]).nice();
    const svg = d3.create('svg').attr('width', '100%').attr('viewBox', `0 0 ${width} ${height}`);
    svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', width - m.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--grid)');
    svg.append('g').selectAll('text').data(y.ticks(4)).join('text').attr('x', m.l - 6).attr('y', y).attr('dy', '.32em').attr('text-anchor', 'end').text(d3.format('.0%'));
    svg.append('g').selectAll('text').data(x.ticks(Math.min(9, Math.floor(width / 90)))).join('text').attr('x', x).attr('y', height - 6).attr('text-anchor', 'middle').text(d3.timeFormat('%-I %p'));
    d.settings.checkpoints.forEach((c) => {
      const cx = x(new Date(`${day}T${c.time}`));
      svg.append('line').attr('x1', cx).attr('x2', cx).attr('y1', m.t).attr('y2', height - m.b).style('stroke', 'var(--grid)').attr('stroke-dasharray', '2 3');
    });
    svg.append('line').attr('x1', x(t0)).attr('y1', y(0)).attr('x2', x(t1)).attr('y2', y(1)).style('stroke', 'var(--pace)').attr('stroke-width', 1.5).attr('stroke-dasharray', '5 4');
    const line = d3.line().x((p) => x(p.t)).y((p) => y(p.pct));
    const ends = [];
    series.forEach((s) => {
      svg.append('path').datum(s.pts).attr('d', line).style('fill', 'none').style('stroke', s.color).attr('stroke-width', s.name === S.region ? 2.5 : 2).attr('stroke-linejoin', 'round').attr('stroke-linecap', 'round');
      svg.append('g').selectAll('circle').data(s.pts.slice(1)).join('circle').attr('cx', (p) => x(p.t)).attr('cy', (p) => y(p.pct)).attr('r', 3.5).style('fill', s.color)
        .on('mousemove', (e, p) => showTip(e, `${s.name} · ${p.label}`, [`${F.kes(p.sales)} booked`, `${F.pct0(p.pct)} of daily target`])).on('mouseleave', hideTip);
      const last = s.pts.at(-1);
      ends.push({y: y(last.pct), x: x(last.t), text: `${s.name} ${F.pct0(last.pct)}`, color: s.color});
    });
    ends.sort((p, q) => p.y - q.y).forEach((e, i, arr) => { if (i && e.y - arr[i - 1].y < 14) e.y = arr[i - 1].y + 14; });
    ends.forEach((e) => svg.append('text').attr('x', e.x + 8).attr('y', e.y).attr('dy', '.32em').style('fill', e.color).style('font-weight', 600).text(e.text));
    box.replaceChildren(svg.node());
  }

  function repStrip(r, width) {
    const d = S.data, day = d.day;
    const t0 = new Date(`${day}T${d.settings.day_start}`), t1 = new Date(`${day}T${d.settings.day_end}`);
    const h = 34, x = d3.scaleTime([t0, t1], [4, width - 4]);
    const svg = d3.create('svg').attr('class', 'strip').attr('viewBox', `0 0 ${width} ${h}`).attr('preserveAspectRatio', 'none');
    svg.append('rect').attr('x', 4).attr('y', 15).attr('width', width - 8).attr('height', 4).attr('rx', 2).style('fill', 'var(--grid)');
    const asOf = new Date(d.as_of);
    if (r.first_checkin) {
      const f = new Date(`${day}T${r.first_checkin}`);
      svg.append('rect').attr('x', x(f)).attr('y', 15).attr('width', Math.max(0, x(asOf) - x(f))).attr('height', 4).attr('rx', 2).style('fill', subColor(r.subregion)).style('opacity', 0.35);
      svg.append('line').attr('x1', x(f)).attr('x2', x(f)).attr('y1', 8).attr('y2', 26).style('stroke', subColor(r.subregion)).attr('stroke-width', 2);
    }
    d.settings.checkpoints.forEach((c) => { const cx = x(new Date(`${day}T${c.time}`)); svg.append('line').attr('x1', cx).attr('x2', cx).attr('y1', 4).attr('y2', 30).style('stroke', 'var(--line)'); });
    const maxV = d3.max(d.reps, (q) => d3.max(q.orders_list, (o) => o.value)) || 1;
    const rr = d3.scaleSqrt([0, maxV], [2.5, 9]);
    svg.append('g').selectAll('circle').data(r.orders_list).join('circle').attr('cx', (o) => x(new Date(`${day}T${o.time}`))).attr('cy', 17).attr('r', (o) => rr(o.value))
      .style('fill', subColor(r.subregion)).style('stroke', 'var(--panel)').attr('stroke-width', 1)
      .on('mousemove', (e, o) => showTip(e, `${clock(o.time)} · ${o.customer}`, [`${F.kes(o.value)} · ${o.lines} lines · ${F.cases(o.cases)} cases`])).on('mouseleave', hideTip);
    svg.append('line').attr('x1', x(asOf)).attr('x2', x(asOf)).attr('y1', 2).attr('y2', 32).style('stroke', 'var(--ink)').attr('stroke-width', 1.5);
    return svg.node();
  }

  function repChart(box, r) {
    const d = S.data, day = d.day;
    const width = Math.max(280, box.clientWidth), height = 200, m = {t: 10, r: 60, b: 24, l: 56};
    const t0 = new Date(`${day}T${d.settings.day_start}`), t1 = new Date(`${day}T${d.settings.day_end}`);
    let cum = 0;
    const pts = [{t: t0, v: 0}, ...r.orders_list.map((o) => { cum += o.value; return {t: new Date(`${day}T${o.time}`), v: cum, o}; })];
    pts.push({t: new Date(d.as_of), v: Math.max(cum, r.sales)});
    const target = r.daily_target || 0;
    const x = d3.scaleTime([t0, t1], [m.l, width - m.r]);
    const y = d3.scaleLinear([0, Math.max(target, cum, r.sales, 1)], [height - m.b, m.t]).nice();
    const svg = d3.create('svg').attr('width', '100%').attr('viewBox', `0 0 ${width} ${height}`);
    svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', width - m.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--grid)');
    svg.append('g').selectAll('text').data(y.ticks(4)).join('text').attr('x', m.l - 6).attr('y', y).attr('dy', '.32em').attr('text-anchor', 'end').text((v) => F.kesk(v).replace('KES ', ''));
    svg.append('g').selectAll('text').data(x.ticks(5)).join('text').attr('x', x).attr('y', height - 6).attr('text-anchor', 'middle').text(d3.timeFormat('%-I %p'));
    if (target) {
      svg.append('line').attr('x1', x(t0)).attr('y1', y(0)).attr('x2', x(t1)).attr('y2', y(target)).style('stroke', 'var(--pace)').attr('stroke-dasharray', '5 4').attr('stroke-width', 1.5);
      svg.append('text').attr('x', width - m.r + 4).attr('y', y(target)).attr('dy', '.32em').text('Target');
    }
    svg.append('path').datum(pts).attr('d', d3.line().curve(d3.curveStepAfter).x((p) => x(p.t)).y((p) => y(p.v))).style('fill', 'none').style('stroke', subColor(r.subregion)).attr('stroke-width', 2);
    svg.append('g').selectAll('circle').data(pts.filter((p) => p.o)).join('circle').attr('cx', (p) => x(p.t)).attr('cy', (p) => y(p.v)).attr('r', 3.5).style('fill', subColor(r.subregion))
      .on('mousemove', (e, p) => showTip(e, `${clock(p.o.time)} · ${p.o.customer}`, [`${F.kes(p.o.value)} (running total ${F.kes(p.v)})`])).on('mouseleave', hideTip);
    svg.append('line').attr('x1', x(new Date(d.as_of))).attr('x2', x(new Date(d.as_of))).attr('y1', m.t).attr('y2', height - m.b).style('stroke', 'var(--ink)').attr('stroke-dasharray', '2 2');
    box.replaceChildren(svg.node());
  }

  // ---------- rep tracker ----------
  const REP_FILTERS = [['all', 'All'], ['active', 'Active now'], ['idle', 'Idle'], ['off', 'Not started / off'], ['flagged', 'Flagged']];
  const REP_SORTS = [['sales', 'Sales'], ['pace', 'Vs pace'], ['visits', 'Visits'], ['productivity', 'Productivity'], ['first', 'First check-in'], ['idle', 'Longest idle']];
  function filteredReps() {
    const f = S.repFilter;
    let rs = S.data.reps.filter((r) => f === 'all' || (f === 'active' && r.state === 'Active') || (f === 'idle' && r.state.startsWith('Idle')) ||
      (f === 'off' && r.actual_visits === 0) || (f === 'flagged' && r.flags.length));
    const key = {sales: (r) => -r.sales, pace: (r) => -(r.achievement_vs_pace ?? -1), visits: (r) => -r.actual_visits, productivity: (r) => -(r.productivity ?? -1),
      first: (r) => r.first_checkin || '99', idle: (r) => r.last_activity || '00'}[S.repSort];
    return rs.sort((a, c) => (key(a) < key(c) ? -1 : key(a) > key(c) ? 1 : 0));
  }
  function viewReps() {
    const d = S.data;
    const seg = (opts, cur, set) => el('div', {class: 'seg', role: 'group'}, opts.map(([v, t]) => el('button', {type: 'button', 'aria-pressed': String(v === cur), onclick: () => { set(v); render(); }}, t)));
    const sortSel = el('select', {'aria-label': 'Sort reps', onchange: (e) => { S.repSort = e.target.value; store.set('repSort', S.repSort); render(); }}, REP_SORTS.map(([v, t]) => el('option', {value: v}, 'Sort: ' + t)));
    sortSel.value = S.repSort;
    const counts = {active: d.reps.filter((r) => r.state === 'Active').length, idle: d.reps.filter((r) => r.state.startsWith('Idle')).length, off: d.reps.filter((r) => r.actual_visits === 0).length};
    const out = [
      head('Rep tracker', `Each rep's day from first check-in to the latest upload (${d.as_of_label}). Dots are orders, sized by value; the dark line is now. Click a rep for their full story.`,
        seg([['live', 'Live view'], ['matrix', 'By checkpoint']], S.repMode, (v) => { S.repMode = v; })),
      el('div', {class: 'tiles'},
        tile('Active now', String(counts.active), 'good', `Activity in the last ${d.settings.active_window_minutes} min`),
        tile('Idle', String(counts.idle), counts.idle ? 'watch' : 'good', 'Checked in, no recent activity'),
        tile('Not started / off', String(counts.off), counts.off ? 'act' : 'good', 'No check-in yet'),
        tile('Orders so far', F.int(scopeArea().orders), null, `${F.int(scopeArea().order_lines)} lines`)),
      el('div', {class: 'toolbar'}, seg(REP_FILTERS, S.repFilter, (v) => { S.repFilter = v; }), sortSel),
    ];
    out.push(S.repMode === 'live' ? repLiveTable() : repMatrix());
    return out;
  }
  function repLiveTable() {
    const rs = filteredReps();
    const tbody = el('tbody');
    const card = el('section', {class: 'card'}, el('div', {class: 'tw'}, el('table', {class: 't'},
      el('thead', {}, el('tr', {}, ['Rep', 'Status', 'Day so far', 'Visits', 'Productivity', 'LPPC', 'Sales', 'Vs pace', 'Since last upload', 'Flags'].map((h, i) => el('th', {class: [3, 4, 5, 6, 7].includes(i) ? 'n' : null, style: i === 2 ? 'min-width:280px' : null}, h)))),
      tbody)));
    if (!rs.length) tbody.append(el('tr', {}, el('td', {colspan: 10, class: 'muted'}, 'No reps match this filter.')));
    requestAnimationFrame(() => {
      const w = Math.max(260, (card.querySelector('th:nth-child(3)') || {}).clientWidth || 300) - 20;
      tbody.replaceChildren(...rs.map((r) => {
        const visitsCell = el('td', {class: 'n'}, `${r.actual_visits} / ${r.planned_visits}`,
          el('div', {class: 'bar', title: 'Visits against plan; tick is pace'}, el('i', {style: `width:${Math.min(100, (r.checkin_rate || 0) * 100)}%;background:${subColor(r.subregion)}`}), el('b', {style: `left:${S.data.elapsed * 100}%`})));
        const delta = r.delta ? el('span', {}, `+${r.delta.check_ins} visits · +${F.kesk(r.delta.sales)}`, el('span', {class: 'delta'}, 'since ' + r.delta.since)) : el('span', {class: 'muted'}, 'First upload');
        return el('tr', {class: 'click' + (S.selectedRep === r.key ? ' on' : ''), onclick: () => { location.hash = 'rep/' + encodeURIComponent(r.key); }},
          el('td', {}, el('div', {class: 'rep-name'}, r.rep), el('div', {class: 'rep-sub'}, `${r.subregion} · ${r.route || 'route not known'}`)),
          el('td', {}, chip(r.state, r.tone_state), el('div', {class: 'rep-sub'}, r.first_checkin ? `In ${clock(r.first_checkin)} · last ${clock(r.last_activity)}` : 'No check-in')),
          el('td', {}, repStrip(r, w)),
          visitsCell,
          tone(el('td', {class: 'n'}, F.pct0(r.productivity)), r.tone_productivity),
          tone(el('td', {class: 'n', title: r.lppc_target ? `Monthly LPPC target ${F.dec1(r.lppc_target)}` : null}, F.dec1(r.lppc)), r.tone_lppc),
          el('td', {class: 'n'}, F.kes(r.sales), el('span', {class: 'delta'}, r.daily_target ? `of ${F.kesk(r.daily_target)}` : 'no target')),
          tone(el('td', {class: 'n'}, F.pct0(r.achievement_vs_pace)), r.tone_achievement),
          el('td', {}, delta),
          el('td', {}, r.flags.map((f) => chip(f, f === 'Not active' ? 'act' : 'watch'))));
      }));
    });
    return card;
  }
  function repMatrix() {
    const d = S.data, rs = filteredReps();
    const snaps = d.snapshots;
    const rows = rs.map((r) => {
      const cells = snaps.map((sn, i) => {
        const h = r.history.find((x) => x.time === sn.time);
        const prev = i ? r.history.find((x) => x.time === snaps[i - 1].time) : r.history[0];
        if (!h) return el('td', {class: 'n muted'}, '—');
        const dv = prev ? h.sales - prev.sales : 0;
        return el('td', {class: 'n'}, F.kesk(h.sales), el('span', {class: 'delta' + (dv > 0 ? ' up' : '')}, `${h.check_ins} visits · ${dv > 0 ? '+' + F.kesk(dv) : 'no new sales'}`));
      });
      return el('tr', {class: 'click', onclick: () => { location.hash = 'rep/' + encodeURIComponent(r.key); }},
        el('td', {}, el('div', {class: 'rep-name'}, r.rep), el('div', {class: 'rep-sub'}, r.subregion)), ...cells,
        tone(el('td', {class: 'n'}, F.pct0(r.achievement_vs_pace)), r.tone_achievement));
    });
    return el('section', {class: 'card'},
      el('p', {class: 'note'}, `Sales and visits at each upload today. Each upload of the sales report adds a column. ${snaps.length === 1 ? 'Only one upload so far: upload again at the next checkpoint to see movement.' : ''}`),
      el('div', {class: 'tw'}, el('table', {class: 't'},
        el('thead', {}, el('tr', {}, el('th', {}, 'Rep'), snaps.map((sn) => el('th', {class: 'n'}, `${sn.label} (${clock(sn.slot)} checkpoint)`)), el('th', {class: 'n'}, 'Vs pace now'))),
        el('tbody', {}, rows))));
  }

  // ---------- rep drawer ----------
  function openRep(key) {
    S.selectedRep = key;
    renderDrawer();
  }
  function closeRep() {
    S.selectedRep = null;
    $('#drawer').hidden = true;
    if (location.hash.startsWith('#rep/')) history.replaceState(null, '', '#reps');
    if (S.view !== 'reps') { S.view = 'reps'; render(); }
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.selectedRep) closeRep(); });
  function renderDrawer() {
    const r = S.data && S.data.reps.find((x) => x.key === S.selectedRep);
    const dr = $('#drawer');
    if (!r) { dr.hidden = true; return; }
    const d = S.data, pb = d.settings.playbook;
    const ps = [];
    if (r.actual_visits === 0) {
      ps.push(el('p', {}, `${r.rep} has not checked in today`, r.status_note ? [' (', b(`${r.status_note.category}${r.status_note.notes ? ': ' + r.status_note.notes : ''}`, 'act'), ')'] : '', `. The route has ${r.planned_visits} planned outlets`, r.daily_target ? ` and a ${F.kes(r.daily_target)} target.` : '.'));
    } else {
      ps.push(el('p', {}, `First check-in ${clock(r.first_checkin)}, last activity ${clock(r.last_activity)}. Visited ${r.actual_visits} of ${r.planned_visits} planned outlets (`, b(F.pct0(r.checkin_rate), r.tone_checkin_rate), `) and ${r.productive_calls} bought: Productivity `, b(F.pct(r.productivity), r.tone_productivity), '. ', `${r.orders} orders with ${r.order_lines} lines: LPPC `, b(F.dec1(r.lppc), r.tone_lppc), r.lppc_target ? ` against a monthly target of ${F.dec1(r.lppc_target)}.` : '.'));
      ps.push(el('p', {}, 'Sales ', b(F.kes(r.sales)), r.daily_target ? [` against ${F.kes(r.daily_target)} (`, b(F.pct0(r.achievement), r.tone_achievement), `). By ${d.as_of_label} pace calls for ${F.kes(r.expected_by_now)}, so ${r.rep} is `, b(`${r.pace_gap >= 0 ? 'ahead by' : 'behind by'} ${F.kesk(Math.abs(r.pace_gap))}`, r.pace_gap >= 0 ? 'good' : 'act'), '.'] : '. No target loaded for this rep.',
        r.sales_rank ? ` Ranks ${r.sales_rank} of ${r.active_in_region} in ${d.region} on sales.` : ''));
      const fl = Object.entries(r.focus);
      ps.push(el('p', {}, 'Focus lines: ', fl.map(([n, f], i) => [i ? '; ' : '', `${n} `, b(`${F.cases(f.cases)} cases`, f.cases ? null : 'act'), f.target ? ` of ${F.cases(f.target)}` : '', ` to ${f.outlets} outlets`]), '.'));
    }
    const chartBox = el('div', {class: 'chart', style: 'min-height:200px'});
    const issues = d.issues.filter((i) => i.rep === r.rep);
    const steps = r.flags.map((f) => { const [what, who] = pb[f] || ['Follow up', 'Supervisor']; return el('li', {}, b(f, f === 'Not active' ? 'act' : 'watch'), ` · ${what}. `, el('span', {class: 'who'}, who)); });
    dr.replaceChildren(
      el('div', {class: 'drawer-head'},
        el('div', {}, el('div', {class: 'drawer-name'}, r.rep), el('div', {class: 'muted'}, `${r.subregion} · ${r.route || 'route not known'}`), el('div', {}, chip(r.state, r.tone_state), r.flags.map((f) => chip(f, f === 'Not active' ? 'act' : 'watch')))),
        el('button', {type: 'button', class: 'btn ghost small', onclick: closeRep}, 'Close')),
      el('div', {class: 'story'}, ...ps),
      el('section', {}, el('h3', {}, 'Sales through the day'), el('p', {class: 'note'}, 'Running total of orders against the pace line to the daily target'), chartBox),
      el('section', {}, el('h3', {}, 'Next steps'), steps.length ? el('ol', {class: 'actions'}, steps) : el('p', {class: 'note'}, 'On track. Keep to the route plan.'),
        el('button', {type: 'button', class: 'btn small', style: 'margin-top:8px', onclick: () => { S.newIssue = {rep: r.rep, subregion: r.subregion, issue_type: r.flags[0] || 'Low productivity'}; closeRep(); location.hash = 'issues'; }}, 'Log an issue for this rep')),
      el('section', {}, el('h3', {}, `Orders today (${r.orders_list.length})`),
        r.orders_list.length ? el('div', {class: 'tw'}, el('table', {class: 't'}, el('thead', {}, el('tr', {}, el('th', {}, 'Time'), el('th', {}, 'Outlet'), el('th', {class: 'n'}, 'Lines'), el('th', {class: 'n'}, 'Cases'), el('th', {class: 'n'}, 'Value'))),
          el('tbody', {}, r.orders_list.map((o) => el('tr', {}, el('td', {class: 'mono'}, clock(o.time)), el('td', {}, o.customer), el('td', {class: 'n'}, o.lines), el('td', {class: 'n'}, F.cases(o.cases)), el('td', {class: 'n'}, F.kes(o.value))))))) : el('p', {class: 'note'}, 'No orders yet.')),
      el('section', {}, el('h3', {}, 'Cases'), issues.length ? issues.map((i) => el('div', {}, chip(i.state, {Resolved: 'good', Overdue: 'act'}[i.state] || 'watch'), `${i.issue_type}: ${i.detail || ''} · ${i.owner}`)) : el('p', {class: 'note'}, 'No cases logged today.')),
    );
    dr.hidden = false;
    requestAnimationFrame(() => repChart(chartBox, r));
  }

  // ---------- focus ----------
  function viewFocus() {
    const d = S.data, A = scopeArea();
    const cards = d.focus_lines.map((fl) => {
      const f = A.focus[fl];
      const bar = (a) => el('div', {class: 'bar'}, el('i', {style: `width:${Math.min(100, (a.achievement || 0) * 100)}%;background:${a.level === 'region' ? 'var(--ink)' : subColor(a.area)}`}), a.target ? el('b', {style: `left:${d.elapsed * 100}%`}) : null);
      return el('section', {class: 'card'},
        el('div', {class: 'card-head'}, el('h3', {}, fl), tone(el('span', {class: 'tile-num'}, f.target ? F.pct0(f.achievement) : `${F.cases(f.cases)} cs`), f.tone)),
        el('p', {class: 'note'}, f.target ? `${F.cases(f.cases)} of ${F.cases(f.target)} cases today · ${F.kesk(f.value)} · ${f.outlets} buying outlets` : `${F.cases(f.cases)} cases · ${F.kesk(f.value)} · ${f.outlets} buying outlets · no case target set`),
        f.target ? bar({...f, level: 'region'}) : null,
        subAreas().length > 1 ? el('div', {}, subAreas().map((a) => el('div', {style: 'display:grid;grid-template-columns:110px 1fr auto;gap:8px;align-items:center;font-size:12px;margin-top:6px'},
          el('span', {}, a.area), bar({...a.focus[fl], area: a.area, level: 'subregion'}), el('span', {class: 'n'}, `${F.cases(a.focus[fl].cases)}${a.focus[fl].target ? ' / ' + F.cases(a.focus[fl].target) : ''} cs · ${a.focus[fl].outlets} outlets`)))) : null,
        f.not_sold_by.length ? el('p', {class: 'note'}, 'Not yet sold by ', b(f.not_sold_by.join(', '), 'act')) : el('p', {class: 'note t-good'}, 'Every active rep has sold it today'));
    });
    const matrix = el('div', {class: 'tw'}, el('table', {class: 't'},
      el('thead', {}, el('tr', {}, el('th', {}, 'Rep'), d.focus_lines.map((fl) => [el('th', {class: 'n'}, `${fl} cases`), el('th', {class: 'n'}, 'Outlets')]))),
      el('tbody', {}, d.reps.filter((r) => r.actual_visits > 0).map((r) => el('tr', {class: 'click', onclick: () => { location.hash = 'rep/' + encodeURIComponent(r.key); }},
        el('td', {}, el('div', {class: 'rep-name'}, r.rep), el('div', {class: 'rep-sub'}, r.subregion)),
        d.focus_lines.map((fl) => { const f = r.focus[fl]; return [tone(el('td', {class: 'n'}, F.cases(f.cases), f.target ? el('span', {class: 'delta'}, `of ${F.cases(f.target)}`) : null), f.cases ? null : 'act'), el('td', {class: 'n'}, f.outlets)]; }))))));
    return [head('Focus lines', 'Cases sold show volume; buying outlets show how widely the team is placing each line. Targets come from the DSR monthly targets file, spread over the month\'s selling days.'),
      el('div', {class: 'grid'}, cards), el('section', {class: 'card'}, el('h3', {}, 'By rep'), matrix)];
  }

  // ---------- issues ----------
  function viewIssues() {
    const d = S.data, pb = d.settings.playbook;
    const list = (d.issues || []).filter((i) => S.issueFilter === 'all' || (S.issueFilter === 'open' ? i.status !== 'Resolved' : i.overdue));
    const reps = (d.reps || []).map((r) => r.rep).sort();
    const pre = S.newIssue || {};
    S.newIssue = null;
    const f = {};
    const typeSel = el('select', {id: 'iss-type'}, Object.keys(pb).map((k) => el('option', {value: k}, k)));
    typeSel.value = pre.issue_type && pb[pre.issue_type] ? pre.issue_type : Object.keys(pb)[0];
    const repSel = el('select', {id: 'iss-rep'}, el('option', {value: ''}, 'Whole area'), reps.map((r) => el('option', {value: r}, r)));
    repSel.value = pre.rep || '';
    const subSel = el('select', {id: 'iss-sub'}, d.subregions.map((s) => el('option', {value: s}, s)));
    subSel.value = pre.subregion || d.subregion || d.subregions[0] || '';
    const interv = el('input', {type: 'text', id: 'iss-int', value: pb[typeSel.value][0]});
    const owner = el('input', {type: 'text', id: 'iss-owner', value: pb[typeSel.value][1]});
    const next = (d.schedule || []).find((c) => toMin(c.time) > nowMin());
    const deadline = el('input', {type: 'time', id: 'iss-dl', value: next ? next.time : '16:30'});
    const detail = el('input', {type: 'text', id: 'iss-detail', placeholder: 'What happened, in a sentence'});
    typeSel.onchange = () => { interv.value = pb[typeSel.value][0]; owner.value = pb[typeSel.value][1]; };
    repSel.onchange = () => { const r = d.reps.find((x) => x.rep === repSel.value); if (r) subSel.value = r.subregion; };
    const form = el('form', {class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      try {
        await api('/api/issues', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
          data_date: d.day, subregion: subSel.value, rep: repSel.value, issue_type: typeSel.value, detail: detail.value,
          intervention: interv.value, owner: owner.value, deadline: `${d.day}T${deadline.value}`, status: 'Open'})});
        toast('Issue logged');
        load();
      } catch (err) { toast('Could not log the issue: ' + err.message); }
    }},
      el('label', {}, 'Issue', typeSel), el('label', {}, 'Rep', repSel), el('label', {}, 'Subregion', subSel), el('label', {}, 'Deadline', deadline),
      el('label', {class: 'full'}, 'Detail', detail), el('label', {}, 'Intervention', interv), el('label', {}, 'Owner', owner),
      el('div', {class: 'full'}, el('button', {class: 'btn', type: 'submit'}, 'Log issue')));
    const setStatus = async (i, status) => {
      try { await api('/api/issues/' + i.id, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({status})}); toast(`${i.issue_type} marked ${status.toLowerCase()}`); load(); }
      catch (err) { toast('Could not update: ' + err.message); }
    };
    const saveVerification = async (i, text) => {
      try { await api('/api/issues/' + i.id, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({verification: text})}); toast('Verification saved'); }
      catch (err) { toast('Could not save: ' + err.message); }
    };
    const rows = list.map((i) => {
      const st = el('select', {'aria-label': 'Status', onchange: (e) => setStatus(i, e.target.value)}, ['Open', 'In progress', 'Resolved'].map((s) => el('option', {value: s}, s)));
      st.value = i.status;
      const ver = el('input', {type: 'text', value: i.verification || '', placeholder: 'Outcome when resolved', onchange: (e) => saveVerification(i, e.target.value)});
      return el('tr', {},
        el('td', {class: 'mono'}, i.logged), el('td', {}, el('div', {class: 'rep-name'}, i.rep || 'Whole area'), el('div', {class: 'rep-sub'}, i.subregion)),
        el('td', {}, i.issue_type, el('div', {class: 'rep-sub'}, i.detail || '')), el('td', {}, i.intervention), el('td', {}, i.owner),
        tone(el('td', {class: 'mono'}, i.deadline_label), i.overdue ? 'act' : null), el('td', {}, chip(i.state, {Resolved: 'good', Overdue: 'act'}[i.state] || 'watch'), st),
        el('td', {}, ver), el('td', {}, chip(i.source === 'auto' ? 'From SFA' : 'Logged here')));
    });
    const sumRows = [scopeArea(), ...subAreas()].filter(Boolean);
    return [
      head('Issues, solutions and owners', 'Cases from the SFA (rep status and off-route requests) come in with each upload. Log anything else here. Open cases from earlier days stay on the list until resolved.'),
      d.empty ? null : el('section', {class: 'card'}, el('div', {class: 'tw'}, el('table', {class: 't'}, el('thead', {}, el('tr', {}, ['Area', 'Logged', 'Open', 'Resolved', 'Past deadline'].map((h, k) => el('th', {class: k ? 'n' : null}, h)))),
        el('tbody', {}, sumRows.map((a) => el('tr', {}, el('td', {}, a.level === 'region' ? a.area + ' total' : a.area), el('td', {class: 'n'}, a.issues_reported), el('td', {class: 'n'}, a.issues_open), el('td', {class: 'n'}, a.issues_resolved), tone(el('td', {class: 'n'}, a.issues_overdue), a.issues_overdue ? 'act' : 'good'))))))),
      el('section', {class: 'card'}, el('h3', {}, 'Log a new issue'), form),
      el('section', {class: 'card'}, el('div', {class: 'card-head'}, el('h3', {}, 'Issues log'),
        el('div', {class: 'seg'}, [['open', 'Open'], ['overdue', 'Past deadline'], ['all', 'All']].map(([v, t]) => el('button', {type: 'button', 'aria-pressed': String(S.issueFilter === v), onclick: () => { S.issueFilter = v; render(); }}, t)))),
        el('div', {class: 'tw'}, el('table', {class: 't'}, el('thead', {}, el('tr', {}, ['Logged', 'Rep', 'Issue', 'Intervention', 'Owner', 'Deadline', 'Status', 'Verification', 'Source'].map((h) => el('th', {}, h)))),
          el('tbody', {}, rows.length ? rows : el('tr', {}, el('td', {colspan: 9, class: 'muted'}, S.issueFilter === 'all' ? 'No issues logged.' : 'Nothing open. Every case is resolved.')))))),
      el('section', {class: 'card'}, el('h3', {}, 'Intervention playbook'), el('div', {class: 'tw'}, el('table', {class: 't'}, el('thead', {}, el('tr', {}, el('th', {}, 'Issue'), el('th', {}, 'Proposed intervention'), el('th', {}, 'Responsible'))),
        el('tbody', {}, Object.entries(pb).map(([k, [w, o]]) => el('tr', {}, el('td', {class: 'rep-name'}, k), el('td', {}, w), el('td', {}, o))))))),
    ];
  }

  // ---------- data uploads ----------
  const FILE_GUIDE = [
    ['Sales by reps', 'Required at every checkpoint', 'Visits, unique successful visits, sales and check-in times per rep. Each upload becomes one point on the day\'s timeline.'],
    ['Export master (order lines)', 'Required at every checkpoint', 'Order lines with SKU, cases, value and time. Drives LPPC, focus lines and the order dots on the rep tracker.'],
    ['Rep status (KIMFAY SAT)', 'Morning and when it changes', 'Off days, leave and unwell reps. Creates "Not active" cases.'],
    ['Off-route requests', 'When there are any', 'Creates off-route cases.'],
    ['Route plan', 'When routes change', 'Fills in route names for reps with no orders yet.'],
    ['DSR monthly targets', 'Once a month or when revised', 'Value, TP + Serviettes, LPPC and outlet targets per rep.'],
  ];
  function viewData() {
    const d = S.data;
    const isToday = d.day === todayISO();
    const results = el('div');
    const pulled = el('input', {type: 'time', id: 'pulled-at', 'aria-label': 'Time the files were pulled'});
    const input = el('input', {type: 'file', multiple: true, accept: '.csv,.xlsx', hidden: true, id: 'file-input'});
    const drop = el('div', {class: 'drop', tabindex: '0', role: 'button', 'aria-label': 'Choose export files to upload'},
      el('strong', {}, 'Drop SFA exports here, or click to choose'), el('span', {class: 'muted'}, 'Several files at once is fine. Each one is recognised from its columns.'));
    const send = async (files) => {
      if (!files.length) return;
      const fd = new FormData();
      [...files].forEach((f) => fd.append('files', f));
      if (pulled.value) fd.append('pulled_at', `${S.day || todayISO()}T${pulled.value}`);
      results.replaceChildren(el('p', {class: 'note'}, `Uploading ${files.length} file${files.length > 1 ? 's' : ''}…`));
      try {
        const r = await api('/api/uploads', {method: 'POST', body: fd});
        results.replaceChildren(el('div', {class: 'tw'}, el('table', {class: 't'}, el('thead', {}, el('tr', {}, ['File', 'Recognised as', 'Day', 'Pulled', 'Result'].map((h) => el('th', {}, h)))),
          el('tbody', {}, r.results.map((x) => el('tr', {}, el('td', {}, x.filename), el('td', {}, x.label || '—'), el('td', {class: 'mono'}, x.data_date || '—'), el('td', {class: 'mono'}, x.pulled_at ? clock(x.pulled_at.slice(11, 16)) : '—'),
            el('td', {}, chip(x.status === 'ok' ? 'Loaded' : 'Not loaded', x.status === 'ok' ? 'good' : 'act'), ' ', x.message)))))));
        const okDay = r.results.find((x) => x.status === 'ok' && x.kind === 'sales_by_reps');
        if (okDay) S.day = okDay.data_date;
        toast(`${r.results.filter((x) => x.status === 'ok').length} of ${r.results.length} files loaded`);
        const keep = results.firstChild;
        await load();
        const box = document.getElementById('upload-results');
        if (box && keep) box.replaceChildren(keep);
      } catch (err) { results.replaceChildren(el('p', {class: 't-act'}, 'Upload failed: ' + err.message)); }
    };
    results.id = 'upload-results';
    drop.onclick = () => input.click();
    drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
    input.onchange = () => send(input.files);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); send(e.dataTransfer.files); };

    const n = nowMin();
    const checklist = el('ul', {class: 'checklist'}, (d.schedule || []).map((c) => {
      let state, t;
      if (c.uploaded) { state = `Uploaded ${clock(c.pulled)}`; t = 'good'; }
      else if (!isToday) { state = 'No upload'; t = 'act'; }
      else if (n > toMin(c.time) + 30) { state = 'Missed'; t = 'act'; }
      else if (n >= toMin(c.notify_at)) { state = 'Due now'; t = 'watch'; }
      else { state = `Reminder at ${clock(c.notify_at)}`; t = null; }
      return el('li', {}, el('span', {class: 'time'}, c.label), el('span', {}, c.focus), chip(state, t));
    }));
    const hist = el('tbody');
    api('/api/uploads?limit=40').then((rows) => hist.replaceChildren(...rows.map((u) => el('tr', {},
      el('td', {class: 'mono'}, u.uploaded_at.replace('T', ' ').slice(0, 16)), el('td', {}, u.filename), el('td', {}, u.kind || '—'),
      el('td', {class: 'mono'}, u.data_date || '—'), el('td', {class: 'mono'}, u.pulled_at ? u.pulled_at.slice(11, 16) : '—'),
      el('td', {}, chip(u.status === 'ok' ? 'Loaded' : 'Error', u.status === 'ok' ? 'good' : 'act'), ' ', u.message || ''))))).catch(() => {});
    const tg = el('tbody');
    api('/api/targets').then((rows) => tg.replaceChildren(...(rows.length ? rows.filter((r) => r.month === (d.month || todayISO().slice(0, 7))).map((r) => el('tr', {}, el('td', {}, r.month), el('td', {}, r.subregion), el('td', {class: 'n'}, r.reps), el('td', {class: 'n'}, F.kes(r.value)))) : [el('tr', {}, el('td', {colspan: 4, class: 'muted'}, 'No targets loaded. Upload the DSR monthly targets workbook.'))]))).catch(() => {});
    const sources = el('tbody');
    api('/api/sources').then((rows) => sources.replaceChildren(...rows.map((s) => el('tr', {}, el('td', {}, s.label), el('td', {}, chip(s.mode === 'upload' ? 'File upload' : 'Live API', s.mode === 'upload' ? null : 'good')))))).catch(() => {});

    return [
      head('Data uploads', `Pull the exports from the SFA at each checkpoint and drop them here. A reminder goes off ${d.settings.notify_lead_minutes} minutes before each one.`),
      el('div', {class: 'grid wide'},
        el('section', {class: 'card'}, el('h3', {}, `Checkpoints for ${new Date(d.day + 'T00:00').toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'short'})}`), checklist),
        el('section', {class: 'card'}, el('h3', {}, 'Upload exports'), drop, input,
          el('div', {class: 'toolbar'}, el('label', {class: 'note', style: 'display:flex;gap:6px;align-items:center'}, 'Pulled at', pulled), el('span', {class: 'note'}, 'Leave blank to read the time from the file name.')),
          results)),
      el('section', {class: 'card'}, el('h3', {}, 'Which files to export'), el('div', {class: 'tw'}, el('table', {class: 't'}, el('thead', {}, el('tr', {}, el('th', {}, 'Export'), el('th', {}, 'When'), el('th', {}, 'What it gives the dashboard'))),
        el('tbody', {}, FILE_GUIDE.map(([a, w, x]) => el('tr', {}, el('td', {class: 'rep-name'}, a), el('td', {}, w), el('td', {}, x))))))),
      el('div', {class: 'grid wide'},
        el('section', {class: 'card'}, el('h3', {}, `Targets loaded for ${d.month || todayISO().slice(0, 7)}`), el('div', {class: 'tw'}, el('table', {class: 't'}, el('thead', {}, el('tr', {}, el('th', {}, 'Month'), el('th', {}, 'Subregion'), el('th', {class: 'n'}, 'Reps'), el('th', {class: 'n'}, 'Monthly value'))), tg))),
        el('section', {class: 'card'}, el('h3', {}, 'Data sources'), el('p', {class: 'note'}, 'Every source is a file upload for now. When the SFA API is connected, each one switches to a live feed and the uploads become a fallback.'),
          el('div', {class: 'tw'}, el('table', {class: 't'}, el('tbody', {}, sources))))),
      el('section', {class: 'card'}, el('h3', {}, 'Upload history'), el('div', {class: 'tw'}, el('table', {class: 't'}, el('thead', {}, el('tr', {}, ['Uploaded', 'File', 'Type', 'Day', 'Pulled', 'Result'].map((h) => el('th', {}, h)))), hist))),
    ];
  }

  // ---------- settings ----------
  function viewSettings() {
    const s = S.data.settings;
    const cps = s.checkpoints.map((c) => ({...c}));
    const cpBox = el('div');
    const drawCps = () => cpBox.replaceChildren(...cps.map((c, i) => el('div', {class: 'form', style: 'grid-template-columns:110px 1fr auto;margin-bottom:6px'},
      el('input', {type: 'time', value: c.time, 'aria-label': 'Checkpoint time', onchange: (e) => { c.time = e.target.value; }}),
      el('input', {type: 'text', value: c.focus, 'aria-label': 'Checkpoint focus', onchange: (e) => { c.focus = e.target.value; }}),
      el('button', {type: 'button', class: 'btn ghost small', onclick: () => { cps.splice(i, 1); drawCps(); }}, 'Remove'))),
      el('button', {type: 'button', class: 'btn ghost small', onclick: () => { cps.push({time: '12:00', focus: ''}); drawCps(); }}, 'Add checkpoint'));
    drawCps();
    const num = (id, v, step) => el('input', {type: 'number', id, value: v, step: step || 'any'});
    const lead = num('set-lead', s.notify_lead_minutes, 1);
    const win = num('set-win', s.active_window_minutes, 1);
    const ds = el('input', {type: 'time', value: s.day_start}), de = el('input', {type: 'time', value: s.day_end});
    const th = {};
    const thRows = Object.entries(s.thresholds).map(([k, v]) => {
      th[k] = {good: num('', v.good), watch: num('', v.watch)};
      return el('tr', {}, el('td', {}, v.label), el('td', {}, th[k].good), el('td', {}, th[k].watch));
    });
    const month = S.data.month || todayISO().slice(0, 7);
    const sd = num('set-sd', s.selling_days[month] ?? '', 1);
    sd.placeholder = `Auto: ${S.data.selling_days || ''}`;
    const regions = el('textarea', {'aria-label': 'Region mapping'}, JSON.stringify(s.regions, null, 2));
    const cover = el('textarea', {'aria-label': 'Target cover'}, JSON.stringify(s.target_cover, null, 2));
    const save = async () => {
      let reg, cov;
      try { reg = JSON.parse(regions.value); cov = JSON.parse(cover.value); } catch (e) { toast('Region mapping or target cover is not valid JSON'); return; }
      const thresholds = {};
      Object.entries(s.thresholds).forEach(([k, v]) => { thresholds[k] = {label: v.label, good: Number(th[k].good.value), watch: Number(th[k].watch.value)}; });
      const selling = {...s.selling_days};
      if (sd.value) selling[month] = Number(sd.value); else delete selling[month];
      try {
        await api('/api/settings', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
          checkpoints: cps.filter((c) => c.time).sort((a, c) => a.time.localeCompare(c.time)), notify_lead_minutes: Number(lead.value), active_window_minutes: Number(win.value),
          day_start: ds.value, day_end: de.value, thresholds, selling_days: selling, regions: reg, target_cover: cov})});
        toast('Settings saved');
        load();
      } catch (e) { toast('Could not save: ' + e.message); }
    };
    return [
      head('Settings', 'These apply to everyone using this app.', el('button', {type: 'button', class: 'btn', onclick: save}, 'Save settings')),
      el('div', {class: 'grid wide'},
        el('section', {class: 'card'}, el('h3', {}, 'Reporting checkpoints'), el('p', {class: 'note'}, 'When reports are due and what each one covers'), cpBox,
          el('div', {class: 'form'}, el('label', {}, 'Remind this many minutes before', lead), el('label', {}, 'Count a rep as active if seen within (minutes)', win))),
        el('section', {class: 'card'}, el('h3', {}, 'Selling day and targets'),
          el('div', {class: 'form'}, el('label', {}, 'Selling day starts', ds), el('label', {}, 'Selling day ends', de), el('label', {}, `Selling days in ${month}`, sd)),
          el('p', {class: 'note'}, 'Pace is the share of the daily target expected by now, with sales spread evenly over the selling day. Leave selling days blank to count Monday to Saturday.'),
          el('label', {class: 'note'}, 'Target cover: rep in the sales report → rep whose target they carry', cover))),
      el('div', {class: 'grid wide'},
        el('section', {class: 'card'}, el('h3', {}, 'Alert thresholds'), el('p', {class: 'note'}, 'On track at or above the first number, watch at or above the second, act below. Check-ins, achievement and focus lines are measured as a share of pace.'),
          el('div', {class: 'tw'}, el('table', {class: 't'}, el('thead', {}, el('tr', {}, el('th', {}, 'Measure'), el('th', {}, 'On track from'), el('th', {}, 'Watch from'))), el('tbody', {}, thRows)))),
        el('section', {class: 'card'}, el('h3', {}, 'Regions'), el('p', {class: 'note'}, 'Which SFA regions make up each CCC region. SFA regions not listed show as regions of their own. Add a region here when the CCC expands.'), regions)),
      el('section', {class: 'card'}, el('h3', {}, 'Reminders on this device'), el('p', {class: 'note'}, 'Reminders show as a banner in this tab, and as a system notification when you allow it. They only fire while this page is open.'),
        el('div', {class: 'toolbar'}, el('button', {type: 'button', class: 'btn ghost', onclick: () => enableReminders(true)}, 'Allow notifications'), el('button', {type: 'button', class: 'btn ghost', onclick: () => fireReminder({label: 'Test', focus: 'This is how a reminder looks.'}, true)}, 'Send a test reminder'))),
    ];
  }

  // ---------- reminders ----------
  let audioCtx = null;
  function beep() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.25);
    } catch (e) { /* sound not available */ }
  }
  function setBell() {
    const on = store.get('reminders', false);
    const btn = $('#btn-bell');
    btn.textContent = on ? 'Reminders on' : 'Reminders off';
    btn.classList.toggle('on', on);
  }
  async function enableReminders(force) {
    const on = force || !store.get('reminders', false);
    if (on && 'Notification' in window && Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch (e) { /* ignored */ }
    }
    store.set('reminders', on);
    setBell();
    toast(on ? (('Notification' in window && Notification.permission === 'granted') ? 'Reminders on, with system notifications' : 'Reminders on, as banners in this tab') : 'Reminders off');
    tick();
  }
  $('#btn-bell').addEventListener('click', () => enableReminders(false));

  function fireReminder(c, test) {
    const title = test ? 'GT CCC test reminder' : `${c.label} report in ${schedLead} minutes`;
    const body = test ? c.focus : `Pull sales by reps and export master from the SFA and upload them. Focus: ${c.focus}`;
    if ('Notification' in window && Notification.permission === 'granted') {
      try { const nn = new Notification(title, {body, tag: 'ccc-' + c.time, requireInteraction: true}); nn.onclick = () => { window.focus(); location.hash = 'data'; nn.close(); }; } catch (e) { /* ignored */ }
    }
    showBanner(`${title}. ${body}`, 'watch');
    beep();
  }
  function showBanner(text, kind) {
    const bn = $('#banner');
    bn.className = 'banner' + (kind === 'act' ? ' act' : '');
    bn.replaceChildren(el('span', {}, text), el('a', {class: 'btn small', href: '#data'}, 'Upload now'), el('button', {type: 'button', class: 'btn ghost small', onclick: () => { bn.hidden = true; }}, 'Dismiss'));
    bn.hidden = false;
  }
  let schedLead = 10, todaySched = [];
  async function tick() {
    updateNextLine();
    try {
      const sc = await api('/api/schedule?day=' + todayISO());
      schedLead = sc.lead; todaySched = sc.checkpoints;
    } catch (e) { return; }
    if (!store.get('reminders', false)) return;
    const n = nowMin(), day = todayISO();
    todaySched.forEach((c) => {
      const at = toMin(c.notify_at), due = toMin(c.time);
      const sentKey = `sent:${day}:${c.time}`, lateKey = `late:${day}:${c.time}`;
      if (n >= at && n < due + 30 && !c.uploaded && !store.get(sentKey, false)) { store.set(sentKey, true); fireReminder(c); }
      if (n >= due + 5 && n < due + 60 && !c.uploaded && !store.get(lateKey, false)) {
        store.set(lateKey, true);
        showBanner(`${c.label} data has not been uploaded yet.`, 'act');
        if ('Notification' in window && Notification.permission === 'granted') { try { new Notification(`${c.label} data not uploaded`, {body: 'The checkpoint has passed. Upload sales by reps and export master.', tag: 'ccc-late-' + c.time}); } catch (e) { /* ignored */ } }
      }
    });
  }

  // ---------- start ----------
  setBell();
  route();
  load().then(() => { if (location.hash.startsWith('#rep/')) openRep(decodeURIComponent(location.hash.split('/')[1])); });
  tick();
  setInterval(tick, 30000);
  setInterval(() => { if (document.visibilityState === 'visible' && !document.querySelector('.form input:focus, textarea:focus') && S.view !== 'settings') load(); }, 120000);
  let resizeT;
  window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (S.data && !S.data.empty && ['overview', 'reps'].includes(S.view)) render(); }, 250); });
})();
