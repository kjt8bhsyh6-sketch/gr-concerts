// Page logic for sports.html. Edit sports.js (not this file) to change games.
// Reuses shared smart search & filter chrome from search-core.js (window.GRSearch).
(function () {
  const S = window.GRSearch;
  const C = (typeof CONFIG !== 'undefined' && CONFIG) || {}, NEW_DAYS = C.NEW_DAYS || 7;
  const SITE = (C.SITE_URL || location.href.replace(/[^/]*$/, '')).replace(/\/?$/, '/') + 'sports.html';
  const $ = s => document.querySelector(s);
  const h = S.h;
  S.safeLinks([GAMES, SEASON_NOTES]);
  const initQs = new URLSearchParams(location.search), qt = initQs.get('today');
  const today = /^\d{4}-\d{2}-\d{2}$/.test(qt || '') ? qt : new Date().toLocaleDateString('en-CA', { timeZone: 'America/Detroit' });
  if (initQs.get('demo') === 'mix') [GAMES, SEASON_NOTES].forEach(a => a.forEach((x, i) => { if (i % 3 && x.added) x.added = new Date(Date.parse(x.added) - 30 * 864e5).toISOString().slice(0, 10); }));
  const ago = d => (Date.parse(today) - Date.parse(d)) / 864e5;
  const isNew = x => x.added && ago(x.added) >= 0 && ago(x.added) < NEW_DAYS;
  const newBadge = x => isNew(x) ? `<span class="new">NEW</span>` : '';
  const addedLine = x => isNew(x) ? `<p class="added-on">Added ${new Date(x.added + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</p>` : '';
  function newCount(n, cb) {
    const el = $('#newcount'); if (!el) return;
    el.hidden = !n;
    el.innerHTML = `<span class="new">NEW</span> <strong>${n}</strong> new listing${n === 1 ? '' : 's'} added this week <button type="button" class="b newtoggle" aria-pressed="${cb.checked}">${cb.checked ? 'Show all' : 'Show only new'}</button>`;
  }

  const sport = t => (TEAMS.find(x => x.name === t) || {}).sport || 'Sports';
  const baseSport = s => String(s || 'Sports').replace(/\s*\([^)]*\)\s*/g, '').trim() || 'Sports';
  const hasVs = s => /^(vs\.|semifinal|championship|third-place|consolation)/i.test(s) || /\bvs\.\s/i.test(s);
  const gameTitle = g => hasVs(g.opponent) ? `${g.team} — ${g.opponent}` : `${g.team} vs. ${g.opponent}`;
  const shortTeam = t => String(t || '').replace(/^(?:Grand Rapids|West Michigan)\s+/i, '').trim() || t;
  const asEvent = g => ({ artist: gameTitle(g), venue: g.venue, date: g.date, time: g.time, genre: sport(g.team), link: g.link, added: g.added });
  const key = g => g.date + String(GRICS.to24(g.time)[0]).padStart(2, '0') + String(GRICS.to24(g.time)[1]).padStart(2, '0');
  const games = GAMES.filter(g => ago(g.date) <= 0).sort((a, b) => key(a).localeCompare(key(b))).map(g => Object.assign({}, g, { ev: asEvent(g) }));
  const gid = g => 'game-' + GRICS.id(g.ev);
  Marks.seedDemo(games.map(gid));
  $('#updated').textContent = 'Home games around Grand Rapids · Last updated ' + SPORTS_UPDATED;

  const BIO = (typeof SPORTS_BIOS !== 'undefined' && SPORTS_BIOS) || {};
  const VMAP = (typeof VENUES !== 'undefined' && VENUES) || {};
  const bioSec = t => BIO[t] && { title: t, text: BIO[t].text, source: BIO[t].source };
  const WEEKS = GRPane.weeks(today);
  const WEEK_NAME = { this: 'This Week', next: 'Next Week', later: 'Later' };
  const noteId = n => 'note-' + GRICS.slug(n.team);

  const hasAnyCoords = Object.values(VMAP).some(v => v && typeof v === 'object' && Number.isFinite(v.lat) && Number.isFinite(v.lng));
  const distNoteEl = $('#f-dist-note');
  if (distNoteEl && hasAnyCoords) distNoteEl.hidden = true;
  const uniq = vals => [...new Set(vals.filter(Boolean))].sort();
  const allVenues = [...games.map(g => g.venue), ...SEASON_NOTES.map(n => n.venue)].filter(Boolean);
  const towns = uniq(allVenues.map(v => S.townOf(v, VMAP))).sort((a, b) => a === S.TOWN_UNKNOWN ? 1 : (b === S.TOWN_UNKNOWN ? -1 : a.localeCompare(b)));
  const knownTowns = towns.filter(t => t !== S.TOWN_UNKNOWN).sort((a, b) => b.length - a.length);
  const teams = uniq([...TEAMS.map(t => t.name), ...games.map(g => g.team), ...SEASON_NOTES.map(n => n.team)]);
  const sports = uniq([...TEAMS.map(t => baseSport(t.sport)), ...games.map(g => baseSport(sport(g.team)))]);

  const townListEl = $('#f-town-list'), sportListEl = $('#f-sport-list'), teamListEl = $('#f-team-list'), priceListEl = $('#f-price-list');
  if (townListEl) {
    townListEl.innerHTML = `<button type="button" class="popbtn on" data-town="" aria-pressed="true">All towns</button>` +
      towns.map(tw => `<button type="button" class="popbtn" data-town="${h(tw)}" aria-pressed="false">${h(tw)}</button>`).join('');
  }
  if (sportListEl) {
    sportListEl.innerHTML = `<button type="button" class="popbtn on" data-sport="" aria-pressed="true">All sports</button>` +
      sports.map(sp => `<button type="button" class="popbtn" data-sport="${h(sp)}" aria-pressed="false">${h(sp)}</button>`).join('');
  }
  if (teamListEl) {
    teamListEl.innerHTML = `<button type="button" class="popbtn on" data-team="" aria-pressed="true">All teams</button>` +
      teams.map(tm => `<button type="button" class="popbtn" data-team="${h(tm)}" aria-pressed="false">${h(tm)}</button>`).join('');
  }

  const suggestEl = $('#f-suggest');
  if (suggestEl) {
    const sugItems = uniq([...teams, ...sports, ...knownTowns, ...games.map(g => g.opponent), ...games.map(g => g.venue)]);
    suggestEl.innerHTML = sugItems.map(v => `<option value="${h(v)}"></option>`).join('');
  }

  function defaultSuggestions() {
    const out = [];
    const topTeam = games[0] ? shortTeam(games[0].team) : (teams[0] ? shortTeam(teams[0]) : '');
    if (topTeam) out.push(topTeam);
    const secondTeam = games.find(g => shortTeam(g.team) !== topTeam);
    if (secondTeam) out.push(shortTeam(secondTeam.team));
    else if (sports[0]) out.push(sports[0] + ' weekend');
    if (out.length < 2 && sports[1]) out.push(sports[1]);
    if (out.length < 2) out.push('weekend');
    return out.slice(0, 2);
  }

  const SYNONYMS = {
    hockey: ['hockey', 'ahl'], ahl: ['hockey', 'ahl'], 'ice hockey': ['hockey', 'ahl'], puck: ['hockey', 'ahl'], rink: ['hockey', 'ahl'], gli: ['hockey', 'invitational'],
    basketball: ['basketball', 'g league'], hoops: ['basketball', 'g league'], nba: ['basketball', 'g league'], 'g league': ['basketball', 'g league'], gleague: ['basketball', 'g league'], bball: ['basketball', 'g league'],
    volleyball: ['volleyball', 'mlv'], vball: ['volleyball', 'mlv'], mlv: ['volleyball', 'mlv'],
    baseball: ['baseball', 'midwest league'], ballpark: ['baseball', 'midwest league'], milb: ['baseball', 'midwest league'],
    soccer: ['soccer', 'mls'], futbol: ['soccer', 'mls'], mls: ['soccer', 'mls']
  };
  const SPORT_PATTERNS = sports.map(sp => ({ key: 'sport', val: sp, re: new RegExp('\\b' + S.escRe(sp) + '\\b', 'i') }));

  function idxGame(g) {
    if (g._idx) return g._idx;
    const t = S.townOf(g.venue, VMAP), sp = sport(g.team);
    const bioText = [BIO[g.team] && BIO[g.team].text, BIO[g.opponent] && BIO[g.opponent].text].filter(Boolean).join(' ');
    const title = S.norm(g.team + ' ' + g.opponent);
    const venueTown = S.norm(g.venue + (t !== S.TOWN_UNKNOWN ? ' ' + t : ''));
    const genreCat = S.norm(sp + ' ' + baseSport(sp));
    const bio = S.norm(bioText);
    const fuzzyWords = [...new Set((title + ' ' + venueTown).split(' ').filter(Boolean))];
    return (g._idx = { title, venueTown, genreCat, bio, fuzzyWords });
  }
  function idxNote(n) {
    if (n._idx) return n._idx;
    const t = n.venue ? S.townOf(n.venue, VMAP) : S.TOWN_UNKNOWN, sp = sport(n.team);
    const bioText = [n.text, BIO[n.team] && BIO[n.team].text].filter(Boolean).join(' ');
    const title = S.norm(n.team);
    const venueTown = S.norm((n.venue || '') + (t !== S.TOWN_UNKNOWN ? ' ' + t : ''));
    const genreCat = S.norm(sp + ' ' + baseSport(sp) + ' off season');
    const bio = S.norm(bioText);
    const fuzzyWords = [...new Set((title + ' ' + venueTown).split(' ').filter(Boolean))];
    return (n._idx = { title, venueTown, genreCat, bio, fuzzyWords });
  }

  function gameRow(g) {
    return GRPane.rowHTML(gid(g), GRPane.timeCell(g.date, g.time), `${h(gameTitle(g))}${newBadge(g)}`, `${h(g.venue)} · ${h(sport(g.team))}`, isNew(g) ? ' is-new' : '');
  }
  function noteRow(n) {
    return GRPane.rowHTML(noteId(n), '<span class="row-time is-long"><span>Off season</span></span>', `${h(n.team)}${newBadge(n)}`, `${h(sport(n.team))} · Off-season`, isNew(n) ? ' is-new' : '');
  }
  function gameDetail(g) {
    const id = gid(g), title = `${gameTitle(g)}, ${S.fmt(g.date)}`;
    const bios = [bioSec(g.team), bioSec(g.opponent)].filter(Boolean);
    const town = S.townOf(g.venue, VMAP), p = S.priceInfo(g, '');
    return `<article class="read-card">
      <h2 class="read-title" id="read-title">${h(gameTitle(g))}${newBadge(g)}</h2>
      <p class="read-when"><time datetime="${h(g.date)}">${h(GRPane.whenLine(g.date, g.time))}</time></p>
      <p class="read-place">${h(g.venue)}${town !== S.TOWN_UNKNOWN ? ` · ${h(town)}` : ''}</p>
      <div class="read-maps">${GRMAP.buttons(g.venue)}</div>
      <p class="read-tags"><span class="tag read-tag">${h(sport(g.team))}</span> <span class="tag read-tag">${h(p.label)}</span></p>
      ${addedLine(g)}
      ${GRPane.ticketsHTML(g.link, 'Tickets', false)}
      ${GRPane.bioHTML(bios)}
      <div class="read-actions">${Marks.buttons(id)}<button type="button" class="b share" data-id="${id}" data-title="${h(title)}">Share</button>${GRPane.calHTML(id, GRICS.google(g.ev))}</div>
    </article>`;
  }
  function noteDetail(n) {
    const bio = bioSec(n.team);
    return `<article class="read-card">
      <h2 class="read-title" id="read-title">${h(n.team)}${newBadge(n)}</h2>
      <p class="read-when">Off-season</p>
      ${n.venue ? `<p class="read-place">${h(n.venue)}</p><div class="read-maps">${GRMAP.buttons(n.venue)}</div>` : ''}
      <p class="read-tags"><span class="tag read-tag">${h(sport(n.team))}</span> <span class="tag read-tag off">Off-season</span></p>
      ${addedLine(n)}
      ${GRPane.ticketsHTML(n.link, 'Season info', false)}
      <p class="read-extra">${h(n.text)}</p>
      ${GRPane.bioHTML(bio ? [bio] : [])}
    </article>`;
  }

  const qEl = $('#f-q'), mineEl = $('#f-mine'), newEl = $('#f-new');
  const whenWrap = $('#f-when'), activeWrap = $('#f-active'), moreBtn = $('#f-more-btn');
  const chrome = S.bindChrome({
    popPairs: [
      { btn: $('#p-when-btn'), pop: $('#p-when') },
      { btn: $('#p-where-btn'), pop: $('#p-where') },
      { btn: $('#p-team-btn'), pop: $('#p-team') },
      { btn: $('#p-price-btn'), pop: $('#p-price') }
    ],
    moreBtn, drawerEl: $('#f-drawer'), backdropEl: $('#f-backdrop'), drawerCloseBtn: $('#f-drawer-close'), qEl
  });

  let whenState = '', townState = '', teamState = '', sportState = '', priceState = '';
  const qDriven = { town: false, price: false, sport: false, when: false };
  const parseOpts = { today, knownTowns, extraMatchers: SPORT_PATTERNS };
  let lastParsed = S.parseQuery('', parseOpts);

  const setWhenUI = val => { whenState = val || ''; S.setGroupUI(whenWrap, 'when', whenState); };
  const setTownUI = val => { townState = val || ''; S.setGroupUI(townListEl, 'town', townState); };
  const setTeamUI = val => { teamState = val || ''; S.setGroupUI(teamListEl, 'team', teamState); };
  const setSportUI = val => { sportState = val || ''; S.setGroupUI(sportListEl, 'sport', sportState); };
  const setPriceUI = val => { priceState = val || ''; S.setGroupUI(priceListEl, 'price', priceState); };

  let pane, booted = false, lockWeek = false, syncingUrl = false;
  function applyFromUrl() {
    const p = new URLSearchParams(location.search);
    Object.keys(qDriven).forEach(k => { qDriven[k] = false; });
    if (qEl) qEl.value = p.get('q') || '';
    const rawWhen = (p.get('when') || '').toLowerCase();
    setWhenUI(['tonight', 'weekend', 'next7'].includes(rawWhen) ? rawWhen : '');
    const rawTown = (p.get('town') || '').toLowerCase();
    setTownUI(towns.find(tw => tw.toLowerCase() === rawTown) || '');
    const rawTeam = (p.get('team') || '').toLowerCase();
    setTeamUI(teams.find(tm => tm.toLowerCase() === rawTeam) || '');
    const rawSport = (p.get('sport') || '').toLowerCase();
    setSportUI(!teamState ? (sports.find(sp => sp.toLowerCase() === rawSport) || '') : '');
    const rawPrice = (p.get('price') || (p.get('free') === '1' ? 'free' : '')).toLowerCase();
    setPriceUI(['free', 'under20', 'unknown'].includes(rawPrice) ? rawPrice : '');
    S.setSelectIfValid(mineEl, p.get('mine'), true);
    if (newEl) newEl.checked = p.get('new') === '1';
    const wk = (p.get('week') || '').toLowerCase();
    if (pane && ['this', 'next', 'later'].includes(wk) && pane.week() !== wk) pane.setWeek(wk);
  }
  function syncUrl(push) {
    if (syncingUrl) return;
    const p = new URLSearchParams(location.search);
    const setOrDel = (k, v) => { if (v) p.set(k, v); else p.delete(k); };
    setOrDel('q', qEl ? qEl.value.trim() : '');
    setOrDel('when', whenState);
    setOrDel('town', townState);
    setOrDel('team', teamState);
    setOrDel('sport', sportState);
    setOrDel('price', priceState);
    p.delete('free');
    setOrDel('mine', mineEl ? mineEl.value : '');
    setOrDel('new', newEl && newEl.checked ? '1' : '');
    const wk = pane ? pane.week() : 'this';
    setOrDel('week', (!range() && !whenState && wk && wk !== 'this') ? wk : '');
    const qsStr = p.toString();
    const nextUrl = location.pathname + (qsStr ? '?' + qsStr : '') + location.hash;
    const curUrl = location.pathname + location.search + location.hash;
    if (nextUrl === curUrl) return;
    syncingUrl = true;
    try { history[push ? 'pushState' : 'replaceState'](null, '', nextUrl); } finally { syncingUrl = false; }
  }

  function syncQueryToControls(parsed) {
    if (parsed.town && (!townState || qDriven.town)) { setTownUI(parsed.town); qDriven.town = true; }
    else if (!parsed.town && qDriven.town) { setTownUI(''); qDriven.town = false; }
    if (parsed.price && (!priceState || qDriven.price)) { setPriceUI(parsed.price); qDriven.price = true; }
    else if (!parsed.price && qDriven.price) { setPriceUI(''); qDriven.price = false; }
    const qSport = parsed.extra && parsed.extra.sport;
    if (qSport && (!sportState || qDriven.sport) && !teamState) { setSportUI(qSport); qDriven.sport = true; }
    else if (!qSport && qDriven.sport) { setSportUI(''); qDriven.sport = false; }
    if (parsed.whenKey && (!whenState || qDriven.when)) { setWhenUI(parsed.whenKey); qDriven.when = true; }
    else if (!parsed.whenKey && qDriven.when) { setWhenUI(''); qDriven.when = false; }
  }

  function updateToolbarLabels(shortDateLabel, moreCount) {
    const wb = $('#p-when-btn'), wh = $('#p-where-btn'), tb = $('#p-team-btn'), pb = $('#p-price-btn');
    if (wb) { wb.textContent = (shortDateLabel || 'When') + ' ▾'; wb.setAttribute('aria-label', shortDateLabel ? `When: ${shortDateLabel}` : 'When'); wb.classList.toggle('on', !!shortDateLabel); }
    if (wh) { wh.textContent = (townState || 'Where') + ' ▾'; wh.setAttribute('aria-label', townState ? `Where: ${townState}` : 'Where'); wh.classList.toggle('on', !!townState); }
    if (tb) {
      const lbl = teamState ? shortTeam(teamState) : (sportState || '');
      tb.textContent = (lbl || 'Team or Sport') + ' ▾';
      tb.setAttribute('aria-label', lbl ? `Team or Sport: ${teamState || sportState}` : 'Team or Sport');
      tb.classList.toggle('on', !!(teamState || sportState));
    }
    if (pb) {
      const pl = priceState === 'free' ? 'Free' : (priceState === 'under20' ? 'Under $20' : (priceState === 'unknown' ? 'Unknown' : ''));
      pb.textContent = (pl || 'Price') + ' ▾'; pb.setAttribute('aria-label', pl ? `Price: ${pl}` : 'Price'); pb.classList.toggle('on', !!priceState);
    }
    if (moreBtn) { moreBtn.textContent = moreCount ? `More (${moreCount})` : 'More filters'; moreBtn.setAttribute('aria-label', moreCount ? `More filters (${moreCount} active)` : 'More filters'); moreBtn.classList.toggle('on', moreCount > 0); }
  }

  function render(urlMode) {
    const rawQ = qEl ? qEl.value.trim() : '';
    const parsed = S.parseQuery(rawQ, parseOpts);
    lastParsed = parsed;
    syncQueryToControls(parsed);

    const tw = townState || parsed.town, tm = teamState;
    const sp = sportState || (!tm && parsed.extra && parsed.extra.sport) || '';
    const pr = priceState || parsed.price, mine = mineEl.value, nw = newEl.checked;
    const qNorm = S.norm(parsed.remainder), qToks = S.tokens(parsed.remainder);

    const townOk = v => !tw || S.townOf(v, VMAP) === tw;
    const teamSportOk = teamName => (!tm || teamName === tm) && (!sp || baseSport(sport(teamName)) === sp);
    const priceOk = g => S.priceMatch(S.priceInfo(g, ''), pr);
    const nonNewGameOk = g => townOk(g.venue) && teamSportOk(g.team) && priceOk(g) && Marks.match(gid(g), mine);
    const gameOk = g => nonNewGameOk(g) && (!nw || isNew(g));
    const noteOk = n => townOk(n.venue) && teamSportOk(n.team) && S.priceMatch(S.priceInfo(n, n.text), pr) && !mine && (!nw || isNew(n));

    const customRg = range();
    const shortRg = !customRg && whenState ? S.shortcutRange(today, whenState) : null;
    const typedRg = !customRg && !shortRg && parsed.range ? { range: parsed.range, label: parsed.dateLabel, short: parsed.dateShort } : null;
    const activeRg = customRg || (shortRg && shortRg.range) || (typedRg && typedRg.range) || null;
    const activeLabel = customRg ? `${md(customRg[0])} to ${md(customRg[1])}` : (shortRg ? shortRg.label : (typedRg ? typedRg.label : ''));
    const shortDateLabel = customRg ? (customRg[0] === customRg[1] ? S.fmtShort(customRg[0]) : `${S.fmtShort(customRg[0])}–${S.fmtShort(customRg[1])}`) : (shortRg ? shortRg.short : (typedRg ? typedRg.short : ''));
    const inR = !!activeRg, wk = pane.week();
    const hasFilter = !!(tw || tm || sp || pr || mine || nw || qToks.length || whenState || typedRg || customRg);

    const matchGames = (pool, pred, allowFuzzy) => {
      const out = [];
      if (!qToks.length) {
        for (const g of pool) if (pred(g)) out.push({ g, sc: 1 });
        return out;
      }
      for (const g of pool) {
        if (!pred(g)) continue;
        const sc = S.scoreItem(idxGame(g), qToks, qNorm, SYNONYMS, allowFuzzy);
        if (sc) out.push({ g, sc });
      }
      out.sort((a, b) => a.sc - b.sc || key(a.g).localeCompare(key(b.g)));
      return out;
    };
    const matchNotes = allowFuzzy => {
      const out = [];
      if (!qToks.length) {
        for (const n of SEASON_NOTES) if (noteOk(n)) out.push(n);
        return out;
      }
      for (const n of SEASON_NOTES) {
        if (!noteOk(n)) continue;
        const sc = S.scoreItem(idxNote(n), qToks, qNorm, SYNONYMS, allowFuzzy);
        if (sc) out.push(n);
      }
      return out;
    };

    const gThis = games.filter(g => WEEKS.ofDate(g.date) === 'this');
    const gNext = games.filter(g => WEEKS.ofDate(g.date) === 'next');
    const gLater = games.filter(g => WEEKS.ofDate(g.date) === 'later');
    const all = inR ? games.filter(g => g.date >= activeRg[0] && g.date <= activeRg[1]) : (wk === 'this' ? gThis : wk === 'next' ? gNext : gLater);
    let scored = matchGames(all, gameOk, false), notes = matchNotes(false), usedFuzzy = false;
    if (!scored.length && (!notes.length || inR || wk !== 'later') && qToks.length) {
      scored = matchGames(all, gameOk, true);
      if (!notes.length) notes = matchNotes(true);
      if (scored.length || (!inR && wk === 'later' && notes.length)) usedFuzzy = true;
    }
    const list = scored.map(x => x.g);
    const showNotes = !inR && wk === 'later' ? notes : [];
    const counts = {
      this: matchGames(gThis, gameOk, usedFuzzy).length,
      next: matchGames(gNext, gameOk, usedFuzzy).length,
      later: matchGames(gLater, gameOk, usedFuzzy).length + notes.length
    };

    if (!booted) {
      booted = true;
      if (!inR && !location.hash && !list.length && !showNotes.length && !initQs.get('week')) {
        const jump = ['this', 'next', 'later'].find(w => counts[w]);
        if (jump && jump !== wk) { pane.setWeek(jump); render(false); return; }
      }
    }

    updateToolbarLabels(shortDateLabel, [mine, nw ? '1' : ''].filter(Boolean).length);
    const tags = [];
    if (whenState) tags.push({ key: 'when', label: S.shortcutRange(today, whenState).label });
    else if (customRg || typedRg) tags.push({ key: 'date', label: activeLabel });
    if (tw) tags.push({ key: 'town', label: tw });
    if (tm) tags.push({ key: 'team', label: tm });
    if (sp) tags.push({ key: 'sport', label: sp });
    if (pr) tags.push({ key: 'price', label: pr === 'free' ? 'Free' : (pr === 'under20' ? 'Under $20' : 'Price unknown') });
    if (nw) tags.push({ key: 'new', label: 'New only' });
    if (mine) tags.push({ key: 'mine', label: mine === 'going' ? 'Going' : (mine === 'interested' ? 'Interested' : 'My games') });
    if (qToks.length) tags.push({ key: 'q', label: `“${parsed.remainder}”` });
    S.renderActiveTags(activeWrap, tags);

    const dateScoped = inR ? games.filter(g => g.date >= activeRg[0] && g.date <= activeRg[1]) : games;
    const newFilteredCount = matchGames(dateScoped, nonNewGameOk, usedFuzzy).filter(x => isNew(x.g)).length + (!inR ? notes.filter(isNew).length : 0);
    newCount(newFilteredCount, newEl);

    $('.subtitle').textContent = inR ? (customRg ? `Games from ${activeLabel}` : `Sports, ${activeLabel}`) : `Sports, ${WEEK_NAME[wk]}`;
    const note = $('#list-note'), fuzzyTag = usedFuzzy ? ' (close spelling matches)' : '';
    if (inR) {
      note.hidden = false;
      const span = activeRg[0] === activeRg[1] ? md(activeRg[0]) : `${md(activeRg[0])} to ${md(activeRg[1])}`;
      note.textContent = `${list.length} game${list.length === 1 ? '' : 's'}${fuzzyTag}` + (list.length < all.length ? ` (of ${all.length}, filters on)` : '') + ` for ${activeLabel} (${span})`;
    } else if (hasFilter) {
      note.hidden = false;
      const tot = list.length + showNotes.length;
      note.textContent = `${tot} listing${tot === 1 ? '' : 's'}${fuzzyTag} in ${WEEK_NAME[wk]}`;
    } else { note.hidden = true; note.textContent = ''; }

    const windowStart = inR ? activeRg[0] : WEEKS.ranges[wk][0];
    const agenda = $('#agenda');
    const dateOfGame = g => GRPane.anchorDate(g.date, g.date, windowStart, today);
    const ids = list.map(gid).concat(showNotes.map(noteId));
    if (list.length || showNotes.length) {
      const notesHtml = showNotes.length ? `<section class="day" role="group" aria-labelledby="day-off"><h3 class="day-h" id="day-off">Off-season</h3>${showNotes.map(noteRow).join('')}</section>` : '';
      if (list.length) {
        S.fillAgenda(agenda, list, dateOfGame, gameRow, today, {
          hash: location.hash,
          idOf: gid,
          onDone: () => {
            if (notesHtml) agenda.insertAdjacentHTML('beforeend', notesHtml);
            pane.afterRender(ids);
          }
        });
        // If the first chunk already finished synchronously (short list), append notes now.
        if (!agenda._grFill && notesHtml && !agenda.innerHTML.includes('id="day-off"')) agenda.insertAdjacentHTML('beforeend', notesHtml);
      } else {
        S.cancelFill(agenda);
        agenda.style.minHeight = '';
        agenda.innerHTML = notesHtml;
      }
    } else {
      S.cancelFill(agenda);
      agenda.style.minHeight = '';
      let html = '';
      const otherMatched = inR ? matchGames(games, gameOk, true).map(x => x.g) : [];
      const near = inR ? S.nearestDates(today, activeRg[0], otherMatched, g => g.date, g => g.date) : [];
      const hasOtherFilters = !!(tw || tm || sp || pr || mine || nw || qToks.length);
      if (inR && hasOtherFilters && !near.length) html = '<p class="few">No games match these filters.</p>';
      else if (inR && near.length) {
        html = `<p class="few">Nothing that day; nearest games are…</p><div class="empty-actions" role="group" aria-label="Nearest game dates">` +
          near.map(n => `<button type="button" class="popbtn" data-near-date="${h(n.date)}">${h(S.fmt(n.date))} (${n.count})</button>`).join('') + `</div>`;
      } else {
        const emptyMsg = all.length ? 'No games match these filters.' : (inR ? 'No home games listed in those dates yet. Schedules get added as teams release them, so check back soon.' : (wk === 'this' ? 'No home games this week.' : wk === 'next' ? 'No home games next week.' : 'No home games later yet.'));
        html = `<p class="few">${emptyMsg}</p>`;
      }
      if (qToks.length) {
        const dym = S.bestDidYouMean(parsed.remainder, [...teams, ...games.map(g => g.opponent), ...games.map(g => g.venue)]);
        if (dym.length) {
          html += `<p class="few">Did you mean…</p><div class="empty-actions" role="group" aria-label="Did you mean">` +
            dym.map(s => `<button type="button" class="popbtn" data-suggest="${h(s)}">${h(s)}</button>`).join('') + `</div>`;
        }
      }
      const sugs = defaultSuggestions();
      html += `<div class="empty-actions" role="group" aria-label="Recovery actions">` +
        (hasFilter ? `<button type="button" class="popbtn" data-reset="1">Clear filters</button>` : '') +
        sugs.map(s => `<button type="button" class="popbtn" data-try="${h(s)}">Try: ${h(s)}</button>`).join('') + `</div>`;
      agenda.innerHTML = html;
    }
    pane.setCounts(counts);
    pane.afterRender(ids);
    if (urlMode === 'push') syncUrl(true);
    else if (urlMode === 'replace') syncUrl(false);
  }
  function clearAll() {
    Object.keys(qDriven).forEach(k => { qDriven[k] = false; });
    setTownUI(''); setTeamUI(''); setSportUI(''); setPriceUI(''); setWhenUI('');
    mineEl.value = ''; newEl.checked = false;
    if (qEl) qEl.value = '';
    if (range()) { lockWeek = true; $('#r-back').click(); lockWeek = false; }
    chrome.closePopovers(false);
    render('push');
  }

  const DR = DateRange.init({ today, lastDate: games.length ? games[games.length - 1].date : '', onChange: () => { if (range() && whenState) { setWhenUI(''); qDriven.when = false; } chrome.closePopovers(true); render('replace'); }, toast: m => toast(m) }), range = DR.range, md = DR.md;
  pane = GRPane.attach({
    weekOf: id => id.indexOf('note-') === 0 ? 'later' : ((games.find(g => gid(g) === id) || {}).date ? WEEKS.ofDate(games.find(g => gid(g) === id).date) : null),
    inRange: () => !!(range() || whenState),
    clearRange() { lockWeek = true; if (range()) $('#r-back').click(); if (whenState) { setWhenUI(''); qDriven.when = false; } lockWeek = false; },
    render: () => render('push'),
    detail: id => {
      const g = games.find(x => gid(x) === id);
      if (g) return gameDetail(g);
      const n = SEASON_NOTES.find(x => noteId(x) === id);
      return n ? noteDetail(n) : '';
    },
    emptyDetail: () => `<p class="read-empty">${(range() || whenState) ? 'Nothing in those dates to open.' : 'Nothing to open ' + WEEK_NAME[pane.week()].toLowerCase() + '.'}</p>`,
    listLabel: () => (range() || whenState) ? 'Games in the selected dates' : WEEK_NAME[pane.week()] + ' games'
  });

  $('#r-back').addEventListener('click', () => { if (!lockWeek) pane.setWeek('this'); }, true);
  [mineEl, newEl].forEach(x => x && x.addEventListener('change', () => render('push')));
  if (qEl) {
    qEl.addEventListener('input', () => render('replace'));
    qEl.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') syncUrl(true);
      else if (ev.key === 'Escape' && qEl.value) { qEl.value = ''; render('push'); }
    });
  }
  if (whenWrap) {
    whenWrap.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-when]'); if (!b) return;
      const next = whenState === b.dataset.when ? '' : b.dataset.when;
      qDriven.when = false;
      if (!next && qEl && lastParsed.matched.date) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.date);
      if (next && range()) { lockWeek = true; $('#r-back').click(); lockWeek = false; }
      setWhenUI(next); chrome.closePopovers(true); render('push');
    });
  }
  if (townListEl) {
    townListEl.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-town]'); if (!b) return;
      const next = townState === b.dataset.town ? '' : b.dataset.town;
      qDriven.town = false;
      if (!next && qEl && lastParsed.matched.town) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.town);
      setTownUI(next); chrome.closePopovers(true); render('push');
    });
  }
  if (sportListEl) {
    sportListEl.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-sport]'); if (!b) return;
      const next = sportState === b.dataset.sport ? '' : b.dataset.sport;
      qDriven.sport = false;
      if (!next && qEl && lastParsed.matched.sport) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.sport);
      setTeamUI(''); setSportUI(next); chrome.closePopovers(true); render('push');
    });
  }
  if (teamListEl) {
    teamListEl.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-team]'); if (!b) return;
      const next = teamState === b.dataset.team ? '' : b.dataset.team;
      if (next) { setSportUI(''); qDriven.sport = false; }
      setTeamUI(next); chrome.closePopovers(true); render('push');
    });
  }
  if (priceListEl) {
    priceListEl.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-price]'); if (!b) return;
      const next = priceState === b.dataset.price ? '' : b.dataset.price;
      qDriven.price = false;
      if (!next && qEl && lastParsed.matched.price) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.price);
      setPriceUI(next); chrome.closePopovers(true); render('push');
    });
  }
  if (activeWrap) {
    activeWrap.addEventListener('click', ev => {
      if (ev.target.closest('button[data-reset]')) { clearAll(); return; }
      const b = ev.target.closest('button[data-drop]'); if (!b) return;
      const k = b.dataset.drop;
      if (k === 'when') { setWhenUI(''); qDriven.when = false; if (qEl && lastParsed.matched.date) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.date); }
      else if (k === 'date') { if (range()) { lockWeek = true; $('#r-back').click(); lockWeek = false; } if (qEl && lastParsed.matched.date) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.date); }
      else if (k === 'town') { setTownUI(''); qDriven.town = false; if (qEl && lastParsed.matched.town) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.town); }
      else if (k === 'team') setTeamUI('');
      else if (k === 'sport') { setSportUI(''); qDriven.sport = false; if (qEl && lastParsed.matched.sport) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.sport); }
      else if (k === 'price') { setPriceUI(''); qDriven.price = false; if (qEl && lastParsed.matched.price) qEl.value = S.removePhrase(qEl.value, lastParsed.matched.price); }
      else if (k === 'mine') mineEl.value = '';
      else if (k === 'new') newEl.checked = false;
      else if (k === 'q' && qEl) qEl.value = S.removePhrase(qEl.value, lastParsed.remainder);
      render('push');
    });
  }
  $('#f-clear').addEventListener('click', () => { clearAll(); chrome.setDrawer(false); });
  $('#f-copy-link') && $('#f-copy-link').addEventListener('click', async () => {
    syncUrl(false);
    const url = location.href;
    try { await navigator.clipboard.writeText(url); toast('Search link copied!'); }
    catch (e) { window.prompt('Copy this search link:', url); }
  });
  $('#agenda').addEventListener('click', ev => {
    const tryBtn = ev.target.closest('button[data-try]');
    if (tryBtn) {
      Object.keys(qDriven).forEach(k => { qDriven[k] = false; });
      setTownUI(''); setTeamUI(''); setSportUI(''); setPriceUI(''); setWhenUI('');
      mineEl.value = ''; newEl.checked = false;
      if (range()) { lockWeek = true; $('#r-back').click(); lockWeek = false; }
      if (qEl) qEl.value = tryBtn.dataset.try;
      render('push'); return;
    }
    const sug = ev.target.closest('button[data-suggest]');
    if (sug && qEl) { qEl.value = sug.dataset.suggest; render('push'); return; }
    const near = ev.target.closest('button[data-near-date]');
    if (near) {
      const iso = near.dataset.nearDate;
      if (whenState) { setWhenUI(''); qDriven.when = false; }
      if (range()) { lockWeek = true; $('#r-back').click(); lockWeek = false; }
      if (qEl) {
        const keep = [lastParsed.matched.price, lastParsed.matched.town, lastParsed.matched.sport, lastParsed.remainder].filter(Boolean).join(' ');
        qEl.value = (keep ? keep + ' ' : '') + S.fmtShort(iso);
      }
      render('push'); return;
    }
    if (ev.target.closest('button[data-reset]')) clearAll();
  });
  $('#newcount') && $('#newcount').addEventListener('click', ev => { if (ev.target.closest('.newtoggle')) { newEl.checked = !newEl.checked; render('push'); } });
  window.addEventListener('popstate', () => { applyFromUrl(); render(false); });

  applyFromUrl();
  render(false);
  S.warmInIdle(games, idxGame);
  S.loadAfterPaint('sports-bios.js', () => { games.forEach(g => { delete g._idx; }); });
  syncUrl(false);

  function toast(m) { const e = $('#toast'); e.textContent = m; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 2500); }
  const gcalFix = ev => { const a = ev.target.closest('a.gcal'); if (!a || !a.dataset.id) return; const g = games.find(x => gid(x) === a.dataset.id); if (g) a.href = GRICS.google(g.ev, Marks.state(a.dataset.id)); };
  document.addEventListener('click', gcalFix, true); document.addEventListener('auxclick', gcalFix, true); document.addEventListener('contextmenu', gcalFix, true);
  document.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const id = b.dataset.id;
    if (Marks.handle(b)) {
      if (mineEl.value) render(false);
    } else if (b.classList.contains('share')) {
      const url = SITE + '#' + id, title = b.dataset.title;
      if (navigator.share) { try { await navigator.share({ title, text: title + ' — GR Sports', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(url); toast('Link copied!'); } catch (e) { window.prompt('Copy this link:', url); }
    } else if (b.classList.contains('ics')) {
      const g = games.find(x => gid(x) === id); if (!g) return;
      const blob = new Blob([GRICS.calendar([g.ev], g.ev.artist, Marks.state(id))], { type: 'text/calendar' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = GRICS.id(g.ev) + '.ics';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });

  // Bios render in the reading pane (bios.js). bio-modal.js stays available if a page still opens it.

  // ---- calendar subscribe links ----
  const base = (C.SITE_URL || location.href.split(/[?#]/)[0].replace(/[^/]*$/,'')).replace(/\/?$/,'/'), feed = base + 'sports.ics';
  $('#sub-webcal').href = feed.replace(/^https?:/, 'webcal:');
  $('#sub-google').href = 'https://calendar.google.com/calendar/render?cid=' + encodeURIComponent(feed.replace(/^https?:/, 'webcal:'));
  $('#sub-url').textContent = feed;

  // ---- schema.org Event JSON-LD after first paint ----
  S.injectJsonLd(() => games.map(g => ({
    '@context': 'https://schema.org', '@type': 'SportsEvent', name: g.ev.artist, startDate: GRICS.startISO(g.ev),
    eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    homeTeam: { '@type': 'SportsTeam', name: g.team }, awayTeam: { '@type': 'SportsTeam', name: g.opponent },
    location: { '@type': 'Place', name: g.venue, address: { '@type': 'PostalAddress', addressLocality: S.townOf(g.venue, VMAP) !== S.TOWN_UNKNOWN ? S.townOf(g.venue, VMAP) : 'Grand Rapids', addressRegion: 'MI', addressCountry: 'US' } },
    url: g.link, ...GRICS.eventLd(g.ev, BIO[g.team] && BIO[g.team].text)
  })));

})();
