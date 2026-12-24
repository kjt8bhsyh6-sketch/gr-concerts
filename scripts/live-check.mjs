#!/usr/bin/env node
/**
 * After-merge live-page check for grhappenings.com.
 *
 * Reads the live site only. Never edits listing data, and never deploys.
 * JSON-LD is injected after first paint by grh-render.js (older builds: app.js / sports-app.js), so this
 * check rebuilds Event blocks from the live data files using the same
 * required fields the page scripts add (name, startDate, location).
 *
 * Usage:
 *   node scripts/live-check.mjs --now
 *   node scripts/live-check.mjs --now --md /tmp/live-check.md
 *
 * Flags:
 *   --now                Skip waiting for the live ?v= stamp to match the repo
 *   --base URL           Site origin (default https://grhappenings.com)
 *   --md PATH            Write the markdown summary to PATH as well as stdout
 *   --timeout-ms N       Per-request timeout (default 15000)
 *   --poll-ms N          Stamp poll interval (default 15000)
 *   --poll-timeout-ms N  Max wait for the live stamp (default 480000)
 *   --ticket-sample N    Ticket links to check (default 20)
 *   --sitemap-cap N      Max sitemap URLs to fetch (default 25)
 *   --gap-ms N           Min gap between requests to the same host (default 800)
 *   --open-issue         Open or update a GitHub issue on failure (needs token)
 *
 * Env:
 *   LIVE_CHECK_NOW=1           same as --now (used for workflow_dispatch)
 *   LIVE_CHECK_OPEN_ISSUE=1    same as --open-issue (used after ship on push)
 *   GITHUB_STEP_SUMMARY        if set, append the markdown summary
 *   GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_RUN_ID, GITHUB_SERVER_URL
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ZONE = 'America/Detroit';
const UA = 'Mozilla/5.0 (compatible; GRHappeningsLiveCheck/1.0; +https://grhappenings.com)';
const DEFAULT_BASE = 'https://grhappenings.com';
const PAGES = [
  { name: 'home', path: '/' },
  { name: 'sports', path: '/sports' },
  { name: 'craft-shows', path: '/craft-shows' },
  { name: 'seasonal', path: '/seasonal' },
  { name: 'privacy', path: '/privacy' },
  { name: 'submit', path: '/submit' },
  { name: 'terms', path: '/terms' },
  { name: 'app', path: '/app' },
  { name: 'sponsors', path: '/sponsors' },
];
const ISSUE_TITLE = 'After-merge live check failed';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const out = {
    now: process.env.LIVE_CHECK_NOW === '1',
    base: DEFAULT_BASE,
    md: null,
    timeoutMs: 15000,
    pollMs: 15000,
    pollTimeoutMs: 480000,
    ticketSample: 20,
    sitemapCap: 25,
    gapMs: 800,
    openIssue: process.env.LIVE_CHECK_OPEN_ISSUE === '1' || process.env.LIVE_CHECK_OPEN_ISSUE === 'true',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--now') out.now = true;
    else if (a === '--open-issue') out.openIssue = true;
    else if (a === '--base') out.base = String(next() || '').replace(/\/+$/, '');
    else if (a === '--md') out.md = next();
    else if (a === '--timeout-ms') out.timeoutMs = +next();
    else if (a === '--poll-ms') out.pollMs = +next();
    else if (a === '--poll-timeout-ms') out.pollTimeoutMs = +next();
    else if (a === '--ticket-sample') out.ticketSample = +next();
    else if (a === '--sitemap-cap') out.sitemapCap = +next();
    else if (a === '--gap-ms') out.gapMs = +next();
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error('unknown flag: ' + a);
  }
  return out;
}

function nowEt() {
  return new Date().toLocaleString('en-US', { timeZone: ZONE, hour12: true }) + ' ET';
}

function repoStamp() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = html.match(/\?v=(\d{8,14})/);
  return m ? m[1] : null;
}

function extractStamp(html) {
  const stamps = [...html.matchAll(/\?v=(\d{8,14})/g)].map(m => m[1]);
  if (!stamps.length) return null;
  const counts = new Map();
  for (const s of stamps) counts.set(s, (counts.get(s) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

function absUrl(base, href) {
  try { return new URL(href, base).href; } catch { return null; }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function hostOf(url) {
  try { return new URL(url).host.toLowerCase(); } catch { return ''; }
}

const lastHostAt = new Map();
async function politeGap(url, gapMs) {
  const host = hostOf(url);
  const last = lastHostAt.get(host) || 0;
  const wait = last + gapMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastHostAt.set(host, Date.now());
}

function sameOrigin(a, b) {
  try { return new URL(a).origin === new URL(b).origin; } catch { return false; }
}

async function fetchOnce(url, { timeoutMs, method = 'GET', redirect = 'manual' } = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      redirect,
      signal: ac.signal,
      headers: {
        'user-agent': UA,
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.8',
      },
    });
    const location = res.headers.get('location');
    const text = method === 'HEAD' || (res.status >= 300 && res.status < 400) ? '' : await res.text();
    return { url, finalUrl: res.url || url, status: res.status, ok: res.ok, text, location, error: null };
  } catch (err) {
    const timedOut = err && (err.name === 'AbortError' || /aborted|timeout/i.test(String(err)));
    return { url, finalUrl: url, status: 0, ok: false, text: '', location: null, error: timedOut ? 'timeout' : String(err && err.message || err) };
  } finally {
    clearTimeout(t);
  }
}

// Follows redirects (including same-site 301/308 from /privacy.html to /privacy).
// A final HTTP 200 after a same-site redirect counts as a successful page fetch.
async function fetchText(url, { timeoutMs, gapMs, method = 'GET', maxHops = 8 } = {}) {
  const started = Date.now();
  const redirects = [];
  let current = url;
  try {
    for (let hop = 0; hop <= maxHops; hop++) {
      await politeGap(current, gapMs);
      const res = await fetchOnce(current, { timeoutMs, method, redirect: 'manual' });
      if (res.error) {
        return { ...res, url, finalUrl: current, ms: Date.now() - started, redirects };
      }
      if (res.status >= 300 && res.status < 400 && res.location) {
        const next = absUrl(current, res.location);
        redirects.push({ from: current, status: res.status, to: next });
        if (!next) {
          return { url, finalUrl: current, status: res.status, ok: false, text: '', ms: Date.now() - started, redirects, error: 'redirect with unreadable Location' };
        }
        current = next;
        continue;
      }
      return {
        url,
        finalUrl: current,
        status: res.status,
        ok: res.ok,
        ms: Date.now() - started,
        text: res.text,
        error: null,
        redirects,
        followedSameSite: redirects.length > 0 && redirects.every(r => sameOrigin(url, r.to)),
      };
    }
    return { url, finalUrl: current, status: 0, ok: false, text: '', ms: Date.now() - started, redirects, error: 'too many redirects' };
  } catch (err) {
    const timedOut = err && (err.name === 'AbortError' || /aborted|timeout/i.test(String(err)));
    return { url, finalUrl: current, status: 0, ok: false, text: '', ms: Date.now() - started, redirects, error: timedOut ? 'timeout' : String(err && err.message || err) };
  }
}

function parseMeta(html, pageUrl) {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
  const desc = (html.match(/<meta[^>]+name=["']description["'][^>]*>/i) || [])[0] || '';
  const descContent = (desc.match(/content=["']([^"']*)["']/i) || [])[1];
  const canonTag = (html.match(/<link[^>]+rel=["']canonical["'][^>]*>/i) || [])[0] || '';
  const canonHref = (canonTag.match(/href=["']([^"']+)["']/i) || [])[1];
  return {
    title: title ? title.replace(/\s+/g, ' ').trim() : '',
    description: descContent ? descContent.trim() : '',
    canonical: canonHref ? absUrl(pageUrl, canonHref) : '',
  };
}

function extractLdBlocks(html) {
  const blocks = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const raw = m[1].trim();
    if (!raw) continue;
    try {
      blocks.push({ ok: true, value: JSON.parse(raw), raw });
    } catch (err) {
      blocks.push({ ok: false, error: String(err && err.message || err), raw: raw.slice(0, 200) });
    }
  }
  return blocks;
}

function flattenEvents(node, acc = []) {
  if (!node) return acc;
  if (Array.isArray(node)) {
    for (const item of node) flattenEvents(item, acc);
    return acc;
  }
  if (typeof node !== 'object') return acc;
  const type = node['@type'];
  const types = Array.isArray(type) ? type : type ? [type] : [];
  if (types.some(t => /(?:^|\/)(Event|MusicEvent|SportsEvent|TheaterEvent|ComedyEvent)$/i.test(String(t)))) {
    acc.push(node);
  }
  if (node['@graph']) flattenEvents(node['@graph'], acc);
  return acc;
}

function locationName(loc) {
  if (!loc) return '';
  if (typeof loc === 'string') return loc.trim();
  if (Array.isArray(loc)) return locationName(loc[0]);
  if (loc.name) return String(loc.name).trim();
  if (loc.address) {
    if (typeof loc.address === 'string') return loc.address.trim();
    const parts = [loc.address.streetAddress, loc.address.addressLocality, loc.address.addressRegion];
    return parts.filter(Boolean).join(', ');
  }
  return '';
}

function eventFieldsOk(ev) {
  const name = ev && ev.name ? String(ev.name).trim() : '';
  const startDate = ev && ev.startDate ? String(ev.startDate).trim() : '';
  const location = locationName(ev && ev.location);
  const missing = [];
  if (!name) missing.push('name');
  if (!startDate) missing.push('startDate');
  if (!location) missing.push('location');
  return { ok: missing.length === 0, name, startDate, location, missing };
}

function parseSitemapLocs(xml) {
  const locs = [];
  const re = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xml))) locs.push(m[1].trim());
  return locs;
}

function loadLiveData(scripts, extra = '') {
  const ctx = vm.createContext({ console });
  ctx.globalThis = ctx;
  // Evaluate files one at a time so a later `const CONCERTS` is not in
  // the temporal dead zone when ics.js checks typeof CONCERTS.
  for (const { name, text } of scripts) {
    vm.runInContext(text, ctx, { timeout: 5000, filename: name });
  }
  if (extra) vm.runInContext(extra, ctx, { timeout: 5000, filename: 'extra.js' });
  return ctx;
}

function upcomingConcerts(CONCERTS) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: ZONE });
  return (CONCERTS || []).filter(c => c && c.date && String(c.date) >= today);
}

function upcomingGames(GAMES) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: ZONE });
  return (GAMES || []).filter(g => g && g.date && String(g.date) >= today);
}

function upcomingSeasonal(SEASONAL) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: ZONE });
  return (SEASONAL || []).filter(e => {
    const start = e && (e.sort || e.date || '');
    const end = e && (e.end || start);
    return end && String(end) >= today;
  });
}

function rebuildConcertEvents(CONCERTS, GRICS, VENUES) {
  return upcomingConcerts(CONCERTS).map(c => ({
    '@context': 'https://schema.org',
    '@type': /^(Theater|Comedy|Musical|Live Show|Family Show)$/.test(c.genre) ? 'Event' : 'MusicEvent',
    name: c.artist,
    startDate: GRICS.startISO(c),
    location: {
      '@type': 'Place',
      name: c.venue,
      address: {
        '@type': 'PostalAddress',
        ...((VENUES && VENUES[c.venue]) ? { streetAddress: VENUES[c.venue] } : {}),
        addressLocality: 'Grand Rapids',
        addressRegion: 'MI',
        addressCountry: 'US',
      },
    },
    url: c.link,
  }));
}

function rebuildSportsEvents(GAMES, GRICS) {
  const hasVs = s => /^(vs\.|semifinal|championship|third-place|consolation)/i.test(s || '') || /\bvs\.\s/i.test(s || '');
  const gameTitle = g => hasVs(g.opponent) ? `${g.team} — ${g.opponent}` : `${g.team} vs. ${g.opponent}`;
  return upcomingGames(GAMES).map(g => {
    const ev = { artist: gameTitle(g), date: g.date, time: g.time, venue: g.venue, link: g.link };
    return {
      '@context': 'https://schema.org',
      '@type': 'SportsEvent',
      name: ev.artist,
      startDate: GRICS.startISO(ev),
      location: { '@type': 'Place', name: g.venue, address: { '@type': 'PostalAddress', addressLocality: 'Grand Rapids', addressRegion: 'MI', addressCountry: 'US' } },
      url: g.link,
    };
  });
}

function pickTicketSample(lists, n) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: ZONE });
  const rows = [];
  for (const { source, items } of lists) {
    for (const it of items) {
      const link = it.link && /^https?:\/\//i.test(it.link) ? it.link : '';
      if (!link) continue;
      const date = it.date || it.sort || '';
      if (date && String(date) < today) continue;
      rows.push({ source, title: it.artist || it.title || it.team || '(untitled)', venue: it.venue || it.location || '', date, link });
    }
  }
  rows.sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.title.localeCompare(b.title));
  const byHost = new Map();
  const seen = new Set();
  for (const row of rows) {
    const key = row.link.split('#')[0];
    if (seen.has(key)) continue;
    seen.add(key);
    const host = hostOf(row.link);
    if (!byHost.has(host)) byHost.set(host, []);
    byHost.get(host).push(row);
  }
  const hosts = [...byHost.keys()].sort();
  const picked = [];
  let i = 0;
  while (picked.length < n) {
    let added = false;
    for (const host of hosts) {
      const bucket = byHost.get(host);
      if (i < bucket.length) {
        picked.push(bucket[i]);
        added = true;
        if (picked.length >= n) break;
      }
    }
    if (!added) break;
    i++;
  }
  return picked;
}

function addResult(results, { check, target, level, status, detail }) {
  results.push({ check, target, level, status, detail });
}

async function fetchStamp(url, { timeoutMs, gapMs }) {
  const res = await fetchText(url + (url.includes('?') ? '&' : '?') + 'livecheck=' + Date.now(), { timeoutMs, gapMs });
  return { res, stamp: res.text ? extractStamp(res.text) : null };
}

// Keep retrying a URL until its HTML carries the expected ?v= stamp, or the deadline passes.
// Needed because Cloudflare can serve a new homepage while an older /privacy or /terms is still at the edge.
async function fetchUntilStamp(url, { expected, timeoutMs, gapMs, pollMs, deadline }) {
  let last = { res: null, stamp: null };
  while (Date.now() <= deadline) {
    last = await fetchStamp(url, { timeoutMs, gapMs });
    if (!expected || last.stamp === expected) return last;
    if (Date.now() + pollMs > deadline) break;
    await sleep(pollMs);
  }
  return last;
}

async function waitForStamp({ expected, base, now, timeoutMs, pollMs, pollTimeoutMs, gapMs, results }) {
  const started = Date.now();
  const deadline = started + pollTimeoutMs;
  const homeUrl = base + '/';
  if (now) {
    const last = await fetchStamp(homeUrl, { timeoutMs, gapMs });
    addResult(results, {
      check: 'deploy-stamp',
      target: homeUrl,
      level: 'info',
      status: last.stamp || 'missing',
      detail: `--now: skipped wait. Live ?v=${last.stamp || 'missing'} (HTTP ${last.res.status}). Repo ?v=${expected || 'missing'}.`,
    });
    return { ...last.res, stamp: last.stamp };
  }
  if (!expected) {
    addResult(results, {
      check: 'deploy-stamp',
      target: 'repo index.html',
      level: 'fail',
      status: 'missing',
      detail: 'Could not read a ?v= cache-bust stamp from the repo index.html.',
    });
    return { stamp: null, status: 0 };
  }
  const home = await fetchUntilStamp(homeUrl, { expected, timeoutMs, gapMs, pollMs, deadline });
  if (home.stamp !== expected) {
    addResult(results, {
      check: 'deploy-stamp',
      target: homeUrl,
      level: 'fail',
      status: home.stamp || (home.res && (home.res.error || String(home.res.status))) || 'missing',
      detail: `Timed out after ${pollTimeoutMs} ms waiting for live ?v=${expected}. Last seen: ${home.stamp || (home.res && (home.res.error || ('HTTP ' + home.res.status))) || 'missing'}.`,
    });
    return { ...(home.res || {}), stamp: home.stamp };
  }
  addResult(results, {
    check: 'deploy-stamp',
    target: homeUrl,
    level: 'pass',
    status: home.stamp,
    detail: `Live homepage ?v= matches repo stamp ${expected} after ${Date.now() - started} ms.`,
  });

  // Homepage can go live before every other HTML file does. Wait until each
  // checked page also serves the new stamp, so we don't score a stale /privacy.
  const stale = [];
  for (const page of PAGES) {
    const url = base + page.path;
    const got = await fetchUntilStamp(url, { expected, timeoutMs, gapMs, pollMs, deadline });
    if (got.stamp !== expected) stale.push(`${page.path} (last ?v=${got.stamp || 'missing'})`);
  }
  if (stale.length) {
    addResult(results, {
      check: 'deploy-settle',
      target: base,
      level: 'warn',
      status: 'stale-pages',
      detail: `Homepage stamp matched, but these pages still served an older body after ${Date.now() - started} ms: ${stale.join(', ')}. Per-page checks will keep retrying.`,
    });
  } else {
    addResult(results, {
      check: 'deploy-settle',
      target: base,
      level: 'pass',
      status: expected,
      detail: `All checked pages serve ?v=${expected} after ${Date.now() - started} ms.`,
    });
  }
  return { ...(home.res || {}), stamp: home.stamp };
}

function classifyTicket(res) {
  if (res.error === 'timeout') return { level: 'warn', detail: `timeout after ${res.ms} ms` };
  if (res.error) return { level: 'warn', detail: res.error };
  if (res.status === 404 || res.status === 410) return { level: 'fail', detail: `HTTP ${res.status}` };
  if (res.status === 403) return { level: 'warn', detail: 'HTTP 403' };
  if (res.status >= 200 && res.status < 400) return { level: 'pass', detail: `HTTP ${res.status}` };
  if (res.status >= 500 || res.status === 429) return { level: 'warn', detail: `HTTP ${res.status}` };
  return { level: 'warn', detail: `HTTP ${res.status}` };
}

function scriptMentionsJsonLd(js) {
  return /application\/ld\+json/.test(js) || /schema\.org/.test(js);
}

function redirectNote(res) {
  if (!res.redirects || !res.redirects.length) return `${res.ms} ms`;
  const hops = res.redirects.map(r => `${r.status} ${r.from} → ${r.to}`).join(', ');
  return `${res.ms} ms; followed ${hops}`;
}

async function checkPages(args, results, pageDocs, expectedStamp) {
  const deadline = Date.now() + (args.now ? Math.min(60000, args.pollTimeoutMs) : args.pollTimeoutMs);
  for (const page of PAGES) {
    const url = args.base + page.path;
    const got = await fetchUntilStamp(url, {
      expected: expectedStamp,
      timeoutMs: args.timeoutMs,
      gapMs: args.gapMs,
      pollMs: args.pollMs,
      deadline,
    });
    const res = got.res;
    pageDocs.set(page.name, res);
    if (!res || res.status !== 200) {
      addResult(results, {
        check: 'http-200',
        target: url,
        level: 'fail',
        status: (res && (res.error || String(res.status))) || 'missing',
        detail: res && res.error ? res.error : `HTTP ${res ? res.status : 0}`,
      });
      continue;
    }
    addResult(results, { check: 'http-200', target: url, level: 'pass', status: '200', detail: redirectNote(res) });

    // Also confirm the .html alias (same-site 308 → extensionless 200 is a pass).
    if (page.path !== '/') {
      const alias = args.base + page.path + '.html';
      const aliasRes = await fetchText(alias, { timeoutMs: args.timeoutMs, gapMs: args.gapMs });
      const aliasOk = aliasRes.status === 200 && (!(aliasRes.redirects || []).length || aliasRes.followedSameSite);
      if (aliasOk) {
        addResult(results, { check: 'http-redirect', target: alias, level: 'pass', status: '200', detail: redirectNote(aliasRes) });
      } else if (aliasRes.status >= 300 && aliasRes.status < 400) {
        addResult(results, { check: 'http-redirect', target: alias, level: 'fail', status: String(aliasRes.status), detail: `Redirect did not land on a same-site 200. ${redirectNote(aliasRes)}` });
      }
    }
    const meta = parseMeta(res.text, res.finalUrl || url);
    if (!meta.title) {
      addResult(results, { check: 'title', target: url, level: 'fail', status: 'missing', detail: 'No <title>.' });
    } else {
      addResult(results, { check: 'title', target: url, level: 'pass', status: 'present', detail: meta.title });
    }
    if (!meta.description) {
      addResult(results, { check: 'meta-description', target: url, level: 'fail', status: 'missing', detail: 'No meta name="description".' });
    } else {
      addResult(results, { check: 'meta-description', target: url, level: 'pass', status: 'present', detail: meta.description.slice(0, 160) });
    }
    if (!meta.canonical) {
      addResult(results, { check: 'canonical', target: url, level: 'fail', status: 'missing', detail: 'No rel="canonical".' });
    } else {
      addResult(results, { check: 'canonical', target: url, level: 'pass', status: 'present', detail: meta.canonical });
    }

    const ld = extractLdBlocks(res.text);
    const bad = ld.filter(b => !b.ok);
    for (const b of bad) {
      addResult(results, { check: 'json-ld-html', target: url, level: 'fail', status: 'invalid', detail: b.error });
    }
    const events = ld.filter(b => b.ok).flatMap(b => flattenEvents(b.value));
    if (events.length) {
      let missing = 0;
      for (const ev of events) {
        const fields = eventFieldsOk(ev);
        if (!fields.ok) missing++;
      }
      if (missing) {
        addResult(results, {
          check: 'json-ld-html',
          target: url,
          level: 'fail',
          status: `${events.length - missing}/${events.length} ok`,
          detail: `${missing} HTML JSON-LD Event block(s) missing name, startDate, or location.`,
        });
      } else {
        addResult(results, {
          check: 'json-ld-html',
          target: url,
          level: 'pass',
          status: `${events.length} events`,
          detail: 'HTML JSON-LD Event blocks parse and have name/startDate/location.',
        });
      }
    }
  }
}

// Submit-an-event: the Worker route answers the CORS preflight and refuses GET (read-only probes; nothing is submitted).
async function checkSubmitApi(args, results, pageDocs) {
  const url = args.base + '/api/submit-event';
  if (args.base !== DEFAULT_BASE) {
    addResult(results, { check: 'submit-api', target: url, level: 'info', status: 'skipped', detail: 'The /api route only exists on the production host.' });
    return;
  }
  const hdr = { origin: DEFAULT_BASE, 'user-agent': UA };
  try {
    const pre = await fetch(url, { method: 'OPTIONS', headers: { ...hdr, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' }, signal: AbortSignal.timeout(args.timeoutMs) });
    const acao = pre.headers.get('access-control-allow-origin');
    const okPre = pre.status === 204 && acao === DEFAULT_BASE;
    addResult(results, { check: 'submit-api-preflight', target: url, level: okPre ? 'pass' : 'fail', status: String(pre.status), detail: okPre ? 'OPTIONS from grhappenings.com gets 204 with a matching Access-Control-Allow-Origin.' : 'Expected 204 and ACAO ' + DEFAULT_BASE + '; got ' + pre.status + ' / ' + acao + '.' });
    const get = await fetch(url, { method: 'GET', headers: hdr, signal: AbortSignal.timeout(args.timeoutMs) });
    const okGet = get.status === 405;
    addResult(results, { check: 'submit-api-get', target: url, level: okGet ? 'pass' : 'fail', status: String(get.status), detail: okGet ? 'GET is refused with 405 (the queue cannot be listed).' : 'Expected 405 for GET; got ' + get.status + '.' });
  } catch (err) {
    addResult(results, { check: 'submit-api', target: url, level: 'fail', status: 'error', detail: String((err && err.message) || err) });
  }
  const page = pageDocs.get('submit');
  if (page && page.status === 200) {