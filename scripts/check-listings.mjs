#!/usr/bin/env node
/**
 * Listing checker — reads concerts.js / sports.js / seasonal.js and fetches each
 * listing's own event/ticket URL in a 14-day window (today through +14 days, ET).
 *
 * Never edits listing data. Review-only: ok / changed / gone / unreachable.
 *
 * Usage:
 *   node scripts/check-listings.mjs
 *   node scripts/check-listings.mjs --today 2026-12-01 --days 14 --out-dir /tmp/listing-check
 *
 * Flags:
 *   --today YYYY-MM-DD   Window start (default: today in America/Detroit)
 *   --days N             Inclusive days after today (default 14)
 *   --out-dir DIR        Write report.md and report.json here
 *   --json PATH          JSON report path (overrides --out-dir)
 *   --md PATH            Markdown report path (overrides --out-dir)
 *   --timeout-ms N       Per-request timeout (default 15000)
 *   --gap-ms N           Min gap between requests to the same host (default 1100)
 *   --concurrency N      Parallel requests across different hosts (default 6)
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { loadData, ROOT } = require('./load-data.js');

const UA = 'Mozilla/5.0 (compatible; GRHappeningsLinkCheck/1.0; +https://grhappenings.com)';
const BLOCKED_HOSTS = /(^|\.)bandsintown\.com$|(^|\.)songkick\.com$/i;
const ZONE = 'America/Detroit';
const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];
const MONTHS_SHORT = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const WEEKDAYS = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const WEEKDAYS_SHORT = ['sun','mon','tue','wed','thu','fri','sat'];

const VENUE_ALIASES = {
  'grand rapids civic theatre': ['civic theatre', 'civic theater', 'grct'],
  'van andel arena': ['van andel', 'vaa'],
  'devos performance hall': ['devos hall', 'de vos performance hall', 'devos performance'],
  'founders brewing taproom': ['founders brewing', 'founders taproom', 'founders'],
  "billy's lounge": ['billys lounge', "billy’s lounge"],
  "mulligan's pub": ['mulligans pub', "mulligan’s pub"],
  'speakez lounge': ['speak ez', 'speakez'],
  'horrocks market': ['horrocks'],
  'speciation artisan ales': ['speciation'],
  'frederik meijer gardens & sculpture park': ['meijer gardens', 'frederik meijer gardens'],
  'glc live at 20 monroe': ['20 monroe', 'glc live'],
  'the intersection': ['intersection', 'the stache', 'elevation'],
  'the pyramid scheme': ['pyramid scheme'],
  'st cecilia music center': ['st. cecilia', 'scmc', 'saint cecilia', 'royce auditorium'],
  'fountain street church': ['fountain street'],
  'grand rapids symphony': ['gr symphony', 'devos performance'],
  'tip top deluxe bar & grill': ['tip top deluxe', 'tip top'],
  'midtown gr (at studio park)': ['midtown gr', 'studio park'],
  'lowell arts at sound check': ['lowell arts', 'sound check'],
  'grcc spectrum theater': ['spectrum theater', 'spectrum theatre'],
  'dog story theater': ['dog story'],
  'dr grins (at the b.o.b.)': ['dr. grins', 'dr grins', 'the b.o.b', 'the bob'],
  'wealthy theatre': ['wealthy theater', 'wealthy street theatre'],
  'calvin university chapel / covenant fine arts center': ['covenant fine arts', 'calvin chapel', 'calvin university'],
  'gvsu haas center for performing arts': ['haas center', 'gvsu'],
  'soaring eagle casino': ['soaring eagle'],
  'gun lake casino': ['gun lake'],
  'firekeepers casino': ['firekeepers'],
  'park theatre holland': ['park theatre', 'park theater'],
  "lMCU ballpark": [],
};

function parseArgs(argv) {
  const out = {
    today: null,
    days: 14,
    outDir: null,
    json: null,
    md: null,
    timeoutMs: 15000,
    gapMs: 1100,
    concurrency: 6,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--today') out.today = next();
    else if (a === '--days') out.days = Number(next());
    else if (a === '--out-dir') out.outDir = next();
    else if (a === '--json') out.json = next();
    else if (a === '--md') out.md = next();
    else if (a === '--timeout-ms') out.timeoutMs = Number(next());
    else if (a === '--gap-ms') out.gapMs = Number(next());
    else if (a === '--concurrency') out.concurrency = Number(next());
    else if (a === '--help' || a === '-h') {
      console.log('See the file header for usage. Never edits data.');
      process.exit(0);
    } else {
      console.error('Unknown flag:', a);
      process.exit(2);
    }
  }
  return out;
}

function todayET() {
  return new Date().toLocaleDateString('en-CA', { timeZone: ZONE });
}

function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

function parseParts(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  return { y, m, d, weekday: date.getUTCDay() };
}

function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/[^a-z0-9&:+.\' -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function venueNeedles(venue) {
  const n = normalize(venue).replace(/^the /, '');
  const set = new Set([n, n.replace(/^the /, '')]);
  if (VENUE_ALIASES[n]) VENUE_ALIASES[n].forEach(a => set.add(normalize(a)));
  // drop very short aliases later
  const streetless = n.replace(/,.*$/, '').trim();
  if (streetless) set.add(streetless);
  return [...set].filter(s => s.length >= 4);
}

function coreTitle(title) {
  return normalize(title)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleNeedles(title, venue) {
  const core = coreTitle(title);
  const venueN = normalize(venue || '');
  const set = new Set();
  if (core.length >= 4) set.add(core);
  const stop = new Set(['the','and','with','from','for','at','of','a','an','live','tour','band','show','presents','featuring','ft','vs','v','hosted','night','holiday','hits','party','college']);
  for (const part of core.split(/[:]| - | -- /)) {
    const p = part.trim();
    if (p.length >= 8 && !venueN.includes(p)) set.add(p);
  }
  const tokens = core.split(' ').filter(t => t.length >= 4 && !stop.has(t) && !venueN.includes(t));
  if (tokens.length >= 2) set.add(tokens.slice(0, 4).join(' '));
  for (const t of tokens) if (t.length >= 7) set.add(t);
  const vs = core.split(/\bvs\b|\bv\b/);
  if (vs.length === 2) {
    const a = vs[0].trim(), b = vs[1].trim();
    if (a.length >= 4 && !venueN.includes(a)) set.add(a);
    if (b.length >= 4 && !venueN.includes(b)) set.add(b);
  }
  return [...set].filter(Boolean);
}

function timeIsCheckable(time) {
  if (!time) return false;
  const t = time.trim();
  if (/time on |showtimes? on |tba|tbd|see (the )?(venue|ticket)/i.test(t)) return false;
  return /\d{1,2}\s*([:.]\s*\d{2})?\s*(a\.?m\.?|p\.?m\.?)/i.test(t) || /\b([01]?\d|2[0-3]):[0-5]\d\b/.test(t);
}

function parseTimes(time) {
  if (!timeIsCheckable(time)) return [];
  const out = [];
  const re = /(\d{1,2})\s*[:.]\s*(\d{2})\s*(a\.?m\.?|p\.?m\.?)?/gi;
  let m;
  const src = String(time);
  while ((m = re.exec(src))) {
    let h = Number(m[1]);
    const min = m[2];
    const ap = (m[3] || '').toLowerCase();
    if (ap.startsWith('p') && h < 12) h += 12;
    if (ap.startsWith('a') && h === 12) h = 0;
    out.push({ h, min, ap: ap.startsWith('p') ? 'pm' : ap.startsWith('a') ? 'am' : null, raw: m[0] });
  }
  if (!out.length) {
    const loose = src.match(/(\d{1,2})\s*(a\.?m\.?|p\.?m\.?)/i);
    if (loose) {
      let h = Number(loose[1]);
      const ap = loose[2].toLowerCase().startsWith('p') ? 'pm' : 'am';
      if (ap === 'pm' && h < 12) h += 12;
      if (ap === 'am' && h === 12) h = 0;
      out.push({ h, min: '00', ap, raw: loose[0] });
    }
  }
  return out;
}

function timeNeedles(time) {
  const times = parseTimes(time);
  const set = new Set();
  for (const t of times) {
    const h12 = ((t.h + 11) % 12) + 1;
    const h24 = String(t.h).padStart(2, '0');
    const min = t.min;
    set.add(`${h12}:${min}`);
    set.add(`${h12}:${min}`.replace(/^0/, ''));
    if (min === '00') {
      set.add(`${h12} pm`);
      set.add(`${h12} am`);
      set.add(`${h12}pm`);
      set.add(`${h12}am`);
      set.add(`${h12}:00`);
    }
    set.add(`${h12}:${min} pm`);
    set.add(`${h12}:${min} am`);
    set.add(`${h12}:${min}pm`);
    set.add(`${h12}:${min}am`);
    set.add(`${h12}:${min} p.m`);
    set.add(`${h12}:${min} a.m`);
    set.add(`${h24}:${min}`);
    set.add(`t${h24}:${min}`);
  }
  return [...set];
}

function dateNeedles(iso) {
  const { y, m, d, weekday } = parseParts(iso);
  const mon = MONTHS[m - 1];
  const monS = MONTHS_SHORT[m - 1];
  const day = String(d);
  const day2 = String(d).padStart(2, '0');
  const mon2 = String(m).padStart(2, '0');
  const yy = String(y).slice(2);
  const wd = WEEKDAYS[weekday];
  const wdS = WEEKDAYS_SHORT[weekday];
  const ord = d === 1 || d === 21 || d === 31 ? 'st' : d === 2 || d === 22 ? 'nd' : d === 3 || d === 23 ? 'rd' : 'th';
  return [
    `${y}-${mon2}-${day2}`,
    `${y}/${mon2}/${day2}`,
    `${mon2}/${day2}/${y}`,
    `${m}/${d}/${y}`,
    `${mon2}/${day2}/${yy}`,
    `${m}/${d}/${yy}`,
    `${mon2}-${day2}-${y}`,
    `${m}-${d}-${y}`,
    `${mon} ${d}, ${y}`,
    `${mon} ${d} ${y}`,
    `${mon} ${day2}, ${y}`,
    `${monS} ${d}, ${y}`,
    `${monS} ${d} ${y}`,
    `${monS}. ${d}, ${y}`,
    `${monS} ${day2}, ${y}`,
    `${mon} ${d}${ord}`,
    `${mon} ${d}${ord}, ${y}`,
    `${wd}, ${mon} ${d}`,
    `${wd}, ${monS} ${d}`,
    `${wdS}, ${monS} ${d}`,
    `${wdS} ${monS} ${d}`,
    `${d} ${mon} ${y}`,
    `${day2} ${monS} ${y}`,
    `${d} ${monS} ${y}`,
    `${monS} ${d}`,
    `${mon} ${d}`,
  ].map(normalize);
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function extractJsonLd(html) {
  const blocks = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const raw = m[1].replace(/^\s*<!--|-->\s*$/g, '').trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      flattenLd(parsed, blocks);
    } catch {
      try {
        flattenLd(JSON.parse(raw.replace(/,\s*([}\]])/g, '$1')), blocks);
      } catch { /* ignore broken ld+json */ }
    }
  }
  return blocks;
}

function flattenLd(node, out) {
  if (!node) return;
  if (Array.isArray(node)) { node.forEach(n => flattenLd(n, out)); return; }
  if (typeof node !== 'object') return;
  if (node['@graph']) flattenLd(node['@graph'], out);
  out.push(node);
}

function ldIsEvent(node) {
  const t = node['@type'] || node.type;
  const types = (Array.isArray(t) ? t : [t]).map(x => String(x || '').toLowerCase());
  return types.some(x => /event|musicfestival|screeningevent|theatreevent|sports?event|comedyevent|danceevent|festival/.test(x));
}

function isoDateOf(value) {
  if (!value) return null;
  const s = String(value).trim();
  const m = s.match(/(\d{4}-\d{2}-\d{2})(T([0-9:.]+)(Z|[+-]\d{2}:?\d{2})?)?/);
  if (!m) return null;
  // Date-only values are calendar dates, not UTC midnights.
  if (!m[2]) return m[1];
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return m[1];
  return d.toLocaleDateString('en-CA', { timeZone: ZONE });
}

function isoTimeOf(value) {
  if (!value) return null;
  const s = String(value).trim();
  if (!/T\d/.test(s)) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    const m = s.match(/T(\d{2}):(\d{2})/);
    return m ? { h: Number(m[1]), min: m[2] } : null;
  }
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const h = Number(parts.find(p => p.type === 'hour').value);
  const min = parts.find(p => p.type === 'minute').value;
  return { h, min };
}

function expandStreet(s) {
  return normalize(s)
    .replace(/\bst\b/g, 'street')
    .replace(/\bave\b/g, 'avenue')
    .replace(/\brd\b/g, 'road')
    .replace(/\bdr\b/g, 'drive')
    .replace(/\bblvd\b/g, 'boulevard')
    .replace(/\bnw\b|\bsw\b|\bne\b|\bse\b/g, ' ');
}

function venueSimilar(listingVenue, pageVenue) {
  if (!listingVenue || !pageVenue) return false;
  const needles = venueNeedles(listingVenue);
  const page = normalize(pageVenue);
  const pageX = expandStreet(pageVenue);
  if (needles.some(n => page.includes(n) || pageX.includes(expandStreet(n)))) return true;
  const a = expandStreet(String(listingVenue).replace(/\([^)]*\)/g, ' ').split(',')[0]);
  const tokens = a.split(' ').filter(t => t.length >= 3 && !['the','and','at'].includes(t));
  const key = tokens.slice(0, 2);
  return key.length >= 2 && key.every(t => pageX.includes(t) || page.includes(t));
}

function weekdayMentioned(text, isoDate) {
  const { weekday } = parseParts(isoDate);
  const wd = WEEKDAYS[weekday];
  const wds = WEEKDAYS_SHORT[weekday];
  const re = new RegExp(`\\b(every\\s+)?${wd}s?\\b|\\b${wds}s?\\b`, 'i');
  return re.test(text);
}

function pageHasDateTokens(text) {
  return /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}\b/.test(text)
    || /\b(jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.?\s+\d{1,2}\b/.test(text)
    || /\b\d{4}-\d{2}-\d{2}\b/.test(text)
    || /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/.test(text);
}

function ldLocationName(node) {
  const loc = node.location;
  if (!loc) return '';
  if (typeof loc === 'string') return loc;
  if (Array.isArray(loc)) return loc.map(ldLocationName).filter(Boolean).join(' ');
  const bits = [loc.name, loc.alternateName];
  if (loc.address) {
    if (typeof loc.address === 'string') bits.push(loc.address);
    else bits.push(loc.address.streetAddress, loc.address.addressLocality, loc.address.name);
  }
  return bits.filter(Boolean).join(' ');
}

function looksLikeChallenge(html, status) {
  const h = String(html || '').slice(0, 8000).toLowerCase();
  if (status === 403) return true;
  return (
    /just a moment(?:\.\.\.|…)?\s*\|?\s*cloudflare/.test(h) ||
    /cf-browser-verification|challenge-platform|cdn-cgi\/challenge/i.test(html || '') ||
    /enable javascript and cookies to continue/.test(h) ||
    /attention required.*cloudflare/.test(h) ||
    /checking your browser before/.test(h) ||
    /verify you are human/.test(h) ||
    /access denied|request unsuccessful/i.test(h) && /akamai|incapsula|cloudflare|imperva/.test(h)
  );
}

function looksLikeGoneMessage(text) {
  const t = normalize(text);
  return (
    /\bevent (not found|was not found|no longer (available|exists)|has been (removed|deleted|cancelled|canceled))\b/.test(t) ||
    /\b(this event (has been cancelled|is no longer available|could not be found|doesn't exist|does not exist))\b/.test(t) ||
    /\bpage not found\b/.test(t) ||
    /\bwe (couldn't|could not|can't) find (this|that|the) event\b/.test(t) ||
    /\blisting (has been )?removed\b/.test(t) ||
    /\b404\b/.test(t) && /\b(not found|doesn't exist)\b/.test(t)
  );
}

function isDedicatedEventUrl(url) {
  try {
    const u = new URL(url);
    const p = u.pathname.toLowerCase();
    const h = u.hostname.replace(/^www\./, '');
    if (/ticketmaster\.com|livenation\.com/.test(h) && /\/event\//.test(p)) return true;
    if (/etix\.com/.test(h) && /\/ticket\//.test(p)) return true;
    if (/ticketweb\.com/.test(h) && /\/event\//.test(p)) return true;
    if (/eventbrite\.com/.test(h) && /\/e\//.test(p)) return true;
    if (/evenue\.net/.test(h) && /\/events?\//.test(p)) return true;
    if (/gofevo\.com/.test(h)) return true;
    if (/crowdwork\.com/.test(h) && /\/shows?\//.test(p)) return true;
    if (/\/events?\/\d+/.test(p) || /\/event\/[a-z0-9-]{8,}/.test(p)) return true;
    return false;
  } catch {
    return false;
  }
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); }
  catch { return ''; }
}

function containsAny(haystack, needles) {
  for (const n of needles) {
    if (n && haystack.includes(n)) return n;
  }
  return null;
}

function timesMatchLd(expectedTimes, ldTime) {
  if (!ldTime || !expectedTimes.length) return null;
  return expectedTimes.some(t => t.h === ldTime.h && t.min === ldTime.min);
}

function pickListings(data, today, end) {
  const items = [];
  for (const c of data.CONCERTS || []) {
    if (c.date >= today && c.date <= end) {
      items.push({
        corridor: 'concerts',
        id: `concerts|${c.date}|${c.venue}|${c.artist}`,
        title: c.artist,
        venue: c.venue,
        date: c.date,
        end: c.date,
        time: c.time || '',
        link: c.link,
        genre: c.genre || '',
      });
    }
  }
  for (const g of data.GAMES || []) {
    if (g.date >= today && g.date <= end) {
      items.push({
        corridor: 'sports',
        id: `sports|${g.date}|${g.team}|${g.opponent}`,
        title: `${g.team} vs ${g.opponent}`,
        venue: g.venue,
        date: g.date,
        end: g.date,
        time: g.time || '',
        link: g.link,
        genre: g.sport || 'Sports',
      });
    }
  }
  for (const e of data.SEASONAL || []) {
    const start = e.sort || e.date || '';
    const last = e.end || start;
    if (start && last && start <= end && last >= today) {
      items.push({
        corridor: 'seasonal',
        id: `seasonal|${start}|${e.location}|${e.name}`,
        title: e.name,
        venue: e.location,
        date: start,
        end: last,
        time: e.when || '',
        link: e.link,
        genre: e.type || 'Seasonal',
        dateRange: true,
        when: e.when || '',
      });
    }
  }
  items.sort((a, b) => (a.date + a.corridor + a.title).localeCompare(b.date + b.corridor + b.title));
  return items;
}

function classify(item, fetchResult) {
  const differs = [];
  const warnings = [];
  const { status, okHttp, error, body, finalUrl, ms, skipped } = fetchResult;

  if (skipped) {
    return { status: 'unreachable', differs: [skipped], warnings, httpStatus: status, finalUrl, ms, error };
  }
  if (error === 'timeout') {
    return { status: 'unreachable', differs: ['timeout'], warnings, httpStatus: status, finalUrl, ms, error };
  }
  if (error && !status) {
    return { status: 'unreachable', differs: [`network: ${error}`], warnings, httpStatus: status, finalUrl, ms, error };
  }
  if (status === 404 || status === 410) {
    return { status: 'gone', differs: [`HTTP ${status}`], warnings, httpStatus: status, finalUrl, ms, error };
  }
  if (status === 403 || status === 401 || status === 407 || status === 429 || status === 408) {
    return { status: 'unreachable', differs: [`HTTP ${status}`], warnings, httpStatus: status, finalUrl, ms, error };
  }
  if (status && status >= 500) {
    return { status: 'unreachable', differs: [`HTTP ${status}`], warnings, httpStatus: status, finalUrl, ms, error };
  }
  if (status && status >= 400) {
    return { status: 'unreachable', differs: [`HTTP ${status}`], warnings, httpStatus: status, finalUrl, ms, error };
  }
  if (!okHttp || !body) {
    return { status: 'unreachable', differs: [error || 'empty body'], warnings, httpStatus: status, finalUrl, ms, error };
  }

  if (finalUrl && BLOCKED_HOSTS.test(hostOf(finalUrl))) {
    return {
      status: 'unreachable',
      differs: [`redirected to blocked host ${hostOf(finalUrl)} (no Bandsintown/Songkick fetches)`],
      warnings, httpStatus: status, finalUrl, ms, error,
    };
  }

  if (looksLikeChallenge(body, status)) {
    return { status: 'unreachable', differs: ['bot/challenge or access wall'], warnings, httpStatus: status, finalUrl, ms, error };
  }

  const text = normalize(stripHtml(body));
  const rawLower = body.toLowerCase();
  const ld = extractJsonLd(body).filter(ldIsEvent);
  const dateNeed = item.dateRange
    ? [...dateNeedles(item.date), ...(item.end && item.end !== item.date ? dateNeedles(item.end) : [])]
    : dateNeedles(item.date);
  // Also accept ISO timestamps in the raw HTML, converted to ET dates.
  const isoStamps = [...body.matchAll(/\b(\d{4}-\d{2}-\d{2}T[0-9:.+-Z]+)/g)].map(m => isoDateOf(m[1])).filter(Boolean);
  const venueNeed = venueNeedles(item.venue);
  const titleNeed = titleNeedles(item.title, item.venue);
  const checkTime = !item.dateRange && timeIsCheckable(item.time);
  const expectedTimes = checkTime ? parseTimes(item.time) : [];
  const timeNeed = checkTime ? timeNeedles(item.time).map(normalize) : [];

  const expectedDates = item.dateRange ? null : new Set([item.date, ...(item.end ? [item.end] : [])]);
  const dateFromStamp = isoStamps.find(d => !expectedDates || expectedDates.has(d) || (item.dateRange && d >= item.date && d <= item.end));
  const dateHit = containsAny(text, dateNeed) || containsAny(normalize(rawLower), dateNeed) || dateFromStamp || null;
  const venueHit = containsAny(text, venueNeed);
  const titleHit = containsAny(text, titleNeed);
  const timeHit = checkTime ? containsAny(text, timeNeed) : 'skipped';

  // JSON-LD comparison (stronger signal)
  let ldDate = null, ldTime = null, ldVenue = '', ldStatus = '', ldName = '', ldRawStart = '';
  for (const ev of ld) {
    const rawStart = ev.startDate || ev.doorTime;
    const d = isoDateOf(rawStart);
    const nm = normalize(ev.name || '');
    const titleish = !titleNeed.length || titleNeed.some(n => nm.includes(n) || n.includes(nm)) || !nm;
    if (d && (d === item.date || (item.dateRange && d >= item.date && d <= item.end) || titleish)) {
      if (!ldDate) { ldDate = d; ldRawStart = String(rawStart || ''); }
      if (!ldTime) ldTime = isoTimeOf(rawStart);
      if (!ldVenue) ldVenue = normalize(ldLocationName(ev));
      if (!ldStatus) ldStatus = String(ev.eventStatus || ev.eventAttendanceMode || '');
      if (!ldName) ldName = ev.name || '';
    }
  }
  // If nothing matched by title, still take a single event object
  if (!ldDate && ld.length === 1) {
    const ev = ld[0];
    const rawStart = ev.startDate || ev.doorTime;
    ldDate = isoDateOf(rawStart);
    ldRawStart = String(rawStart || '');
    ldTime = isoTimeOf(rawStart);
    ldVenue = normalize(ldLocationName(ev));
    ldStatus = String(ev.eventStatus || '');
    ldName = ev.name || '';
  }

  if (ldStatus && /cancelled|canceled|postponed|rescheduled|movedonline/i.test(ldStatus)) {
    differs.push(`eventStatus: ${ldStatus}`);
  }
  if (ldDate) {
    const dateOk = item.dateRange ? (ldDate >= item.date && ldDate <= item.end) : ldDate === item.date;
    if (!dateOk) differs.push(`date on source is ${ldDate} (listing has ${item.date}${item.dateRange ? '–' + item.end : ''})`);
  }
  function timeAgrees() {
    if (timesMatchLd(expectedTimes, ldTime)) return true;
    // Some venues stamp local clock time with a +00:00 / Z offset. If the
    // naive clock in the string matches the listing, do not treat it as a change.
    const naive = String(ldRawStart).match(/T(\d{2}):(\d{2})/);
    if (naive && timesMatchLd(expectedTimes, { h: Number(naive[1]), min: naive[2] })) return true;
    return false;
  }
  if (checkTime && ldTime && expectedTimes.length && !timeAgrees()) {
    const shown = `${String(ldTime.h).padStart(2,'0')}:${ldTime.min}`;
    if (!timeHit) differs.push(`time on source looks like ${shown} (listing has ${item.time})`);
  }
  if (ldVenue && !venueSimilar(item.venue, ldVenue) && !venueHit) {
    differs.push(`venue on source looks like "${ldVenue}" (listing has "${item.venue}")`);
  }

  const cancelledText = /\b(cancelled|canceled|postponed|sold out — event (removed|cancelled))\b/.test(text) &&
    (titleHit || (ldStatus && /cancel|postpon/i.test(ldStatus)));
  if (cancelledText && !differs.some(d => /eventStatus|cancelled|canceled|postponed/i.test(d))) {
    differs.push('page text indicates cancelled/postponed');
  }

  const goneMsg = looksLikeGoneMessage(stripHtml(body).slice(0, 4000));
  const dedicated = isDedicatedEventUrl(item.link) || isDedicatedEventUrl(finalUrl || '');

  if (goneMsg && !dateHit && !titleHit && !ldDate) {
    return {
      status: 'gone',
      differs: ['event missing or not-found message on page'],
      warnings, httpStatus: status, finalUrl, ms, error,
      evidence: { dateHit, timeHit, venueHit, titleHit, ldDate, ldName, dedicated },
    };
  }

  // Strong mismatches already recorded from JSON-LD / status
  if (differs.length) {
    return {
      status: 'changed',
      differs,
      warnings, httpStatus: status, finalUrl, ms, error,
      evidence: { dateHit, timeHit, venueHit, titleHit, ldDate, ldName, ldStatus, dedicated },
    };
  }

  const dateOk = !!(dateHit || (ldDate && (item.dateRange ? ldDate >= item.date && ldDate <= item.end : ldDate === item.date)));
  const venueOk = !!(venueHit || venueSimilar(item.venue, ldVenue));
  const titleOk = !!(titleHit || (ldName && titleNeed.some(n => normalize(ldName).includes(n))));
  const recurringOk = !!(!item.dateRange && titleOk && venueOk && weekdayMentioned(text, item.date));
  const timeOk = !checkTime || !!timeHit || (ldTime && timeAgrees());

  if (checkTime && dateOk && (venueOk || titleOk) && !timeOk) {
    warnings.push('time not found in HTML/JSON-LD (not marked changed; page may render time in script or an image)');
  }

  // Seasonal: name + (date range or venue) is enough
  if (item.dateRange && titleOk && (dateOk || venueOk)) {  // seasonal overlap is enough with name + venue or dates
    return { status: 'ok', differs: [], warnings, httpStatus: status, finalUrl, ms, error,
      evidence: { dateHit, timeHit, venueHit, titleHit, ldDate, ldName, dedicated } };
  }

  if ((dateOk || recurringOk) && (venueOk || titleOk) && (timeOk || !checkTime)) {
    if (!venueOk) warnings.push('venue string not found; title/date matched');
    return { status: 'ok', differs: [], warnings, httpStatus: status, finalUrl, ms, error,
      evidence: { dateHit, timeHit, venueHit, titleHit, ldDate, ldName, dedicated } };
  }

  if (titleOk && !dateOk && !recurringOk && !ldDate) {
    // Title (and often venue or time) matched; the date is missing from the
    // HTML. That is usually a script-rendered page, not a confirmed change.
    if (venueOk && timeOk) {
      warnings.push('date not found in HTML; title, venue, and time matched');
      return {
        status: 'ok',
        differs: [],
        warnings, httpStatus: status, finalUrl, ms, error,
        evidence: { dateHit, timeHit, venueHit, titleHit, ldDate, ldName, dedicated },
      };
    }
    return {
      status: 'unreachable',
      differs: ['event name found, but the date was not in the HTML (likely script-rendered; not treated as gone)'],
      warnings, httpStatus: status, finalUrl, ms, error,
      evidence: { dateHit, timeHit, venueHit, titleHit, ldDate, ldName, dedicated },
    };
  }

  if (dateOk && !titleOk && !venueOk) {
    // A date string on a general marketing page is a weak signal (headers,
    // datepickers, other events). Do not call that "changed" or "gone".
    if (dedicated) {
      return {
        status: 'unreachable',
        differs: ['dedicated event URL loaded, but the event name and venue were not found (not treated as gone)'],
        warnings, httpStatus: status, finalUrl, ms, error,
        evidence: { dateHit, timeHit, venueHit, titleHit, ldDate, ldName, dedicated },
      };
    }
    return {
      status: 'unreachable',
      differs: ['a date string appeared, but this event name/venue was not found (not treated as gone)'],
      warnings, httpStatus: status, finalUrl, ms, error,
      evidence: { dateHit, timeHit, venueHit, titleHit, ldDate, ldName, dedicated },
    };
  }

  // Thin or unparseable body: do not treat as gone
  const substantial = text.length > 400;
  if (!substantial || /<div id="root"|id="app"|__next|ng-app/.test(body) && text.length < 800) {
    return {
      status: 'unreachable',
      differs: ['page body was too thin or script-rendered to verify'],
      warnings, httpStatus: status, finalUrl, ms, error,
      evidence: { dateHit, timeHit, venueHit, titleHit, textLength: text.length, dedicated },
    };
  }

  if (dedicated && !dateOk && !titleOk) {
    return {
      status: 'gone',
      differs: ['dedicated event URL loaded, but the event date and name were not found'],
      warnings, httpStatus: status, finalUrl, ms, error,
      evidence: { dateHit, timeHit, venueHit, titleHit, textLength: text.length, dedicated },
    };
  }

  return {
    status: 'unreachable',
    differs: ['could not confirm date, time, or venue from the page (not treated as gone)'],
    warnings, httpStatus: status, finalUrl, ms, error,
    evidence: { dateHit, timeHit, venueHit, titleHit, textLength: text.length, dedicated },
  };
}

function createLimiter(gapMs, concurrency) {
  const lastAt = new Map();
  const queues = new Map();
  let active = 0;
  const waiters = [];

  function hostKey(url) {
    return hostOf(url) || 'unknown';
  }

  function acquireSlot() {
    if (active < concurrency) { active++; return Promise.resolve(); }
    return new Promise(resolve => waiters.push(resolve));
  }
  function releaseSlot() {
    const next = waiters.shift();
    if (next) next();
    else active--;
  }

  async function schedule(url, fn) {
    const host = hostKey(url);
    const prev = queues.get(host) || Promise.resolve();
    let releaseHost;
    const mine = new Promise(r => { releaseHost = r; });
    queues.set(host, prev.then(() => mine));
    await prev;
    await acquireSlot();
    const wait = (lastAt.get(host) || 0) + gapMs - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    try {
      lastAt.set(host, Date.now());
      return await fn();
    } finally {
      lastAt.set(host, Date.now());
      releaseHost();
      releaseSlot();
    }
  }
  return { schedule };
}

async function fetchPage(url, timeoutMs) {
  const started = Date.now();
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: ac.signal,
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.8',
        'Cache-Control': 'no-cache',
      },
    });
    const buf = await res.arrayBuffer();
    const slice = buf.byteLength > 1_500_000 ? buf.slice(0, 1_500_000) : buf;
    const body = new TextDecoder('utf-8', { fatal: false }).decode(slice);
    return {
      status: res.status,
      okHttp: res.ok,
      finalUrl: res.url || url,
      body,
      ms: Date.now() - started,
      error: null,
      skipped: null,
    };
  } catch (err) {
    const name = err && (err.name || '');
    const msg = err && (err.message || String(err));
    const isTimeout = name === 'AbortError' || /timeout|aborted/i.test(msg);
    return {
      status: null,
      okHttp: false,
      finalUrl: url,
      body: '',
      ms: Date.now() - started,
      error: isTimeout ? 'timeout' : msg,
      skipped: null,
    };
  } finally {
    clearTimeout(t);
  }
}

function toReportRow(item, result) {
  return {
    corridor: item.corridor,
    title: item.title,
    venue: item.venue,
    date: item.date,
    end: item.end !== item.date ? item.end : undefined,
    time: item.time,
    link: item.link,
    status: result.status,
    differs: result.differs || [],
    warnings: result.warnings || [],
    httpStatus: result.httpStatus ?? null,
    finalUrl: result.finalUrl || item.link,
    ms: result.ms ?? null,
    error: result.error || null,
    evidence: result.evidence || null,
  };
}

function mdEscape(s) {
  return String(s || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function renderMarkdown(meta, rows) {
  const counts = { ok: 0, changed: 0, gone: 0, unreachable: 0 };
  for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
  const order = ['changed', 'gone', 'unreachable', 'ok'];
  const grouped = Object.fromEntries(order.map(s => [s, rows.filter(r => r.status === s)]));
  let md = '';
  md += `# Listing check — ${meta.today}\n\n`;
  md += `Window: **${meta.today}** through **${meta.end}** (today + ${meta.days} days, America/Detroit).\n\n`;
  md += `Source data at commit \`${meta.commit}\` (\`concerts.js\`, \`sports.js\`, \`seasonal.js\`). `;
  md += `The script **never edits** listing data. Held / changed / gone items are for human review — they must not be auto-removed.\n\n`;
  md += `Checked: **${meta.checkedAt}** ET. User-Agent: \`${UA}\`. Timeout ${meta.timeoutMs} ms, gap ${meta.gapMs} ms per host.\n\n`;
  md += `## Counts\n\n`;
  md += `| Status | Count |\n| --- | ---: |\n`;
  md += `| ok | ${counts.ok} |\n| changed | ${counts.changed} |\n| gone | ${counts.gone} |\n| unreachable | ${counts.unreachable} |\n| **total** | **${rows.length}** |\n\n`;
  md += `Unreachable means 403, timeout, challenge wall, or a page we could not parse. It is **not** treated as gone.\n\n`;

  const sectionIntro = {
    changed: 'Page loaded, but date, time, venue, or event status does not match the listing (or the event name is present without the listed date). Hold for Bill — do not auto-remove.',
    gone: 'HTTP 404/410, or the event is missing from a dedicated event URL / an explicit not-found message. Hold for Bill — confirm on the primary, then remove only after yes.',
    unreachable: 'Could not verify (blocked, timed out, or unreadable). Leave the listing as-is until a later check or a manual open of the URL.',
    ok: 'Listed date (and time when checkable) and venue or event name still appear on the source page.',
  };

  for (const status of order) {
    const list = grouped[status];
    md += `## ${status} (${list.length})\n\n`;
    md += `${sectionIntro[status]}\n\n`;
    if (!list.length) { md += `_None._\n\n`; continue; }
    md += `| Corridor | Date | Event | Venue | Time | Source | Detail |\n`;
    md += `| --- | --- | --- | --- | --- | --- | --- |\n`;
    for (const r of list) {
      const detail = [...(r.differs || []), ...(r.warnings || []).map(w => `warning: ${w}`), r.httpStatus ? `HTTP ${r.httpStatus}` : '']
        .filter(Boolean).join('; ');
      const date = r.end ? `${r.date}–${r.end}` : r.date;
      md += `| ${r.corridor} | ${date} | ${mdEscape(r.title)} | ${mdEscape(r.venue)} | ${mdEscape(r.time)} | ${r.link} | ${mdEscape(detail)} |\n`;
    }
    md += `\n`;
  }
  md += `---\n\nJSON companion: \`${path.basename(meta.jsonPath || 'report.json')}\`\n`;
  return md;
}

async function main() {
  const args = parseArgs(process.argv);
  const today = args.today || todayET();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    console.error('Invalid --today, expected YYYY-MM-DD');
    process.exit(2);
  }
  const end = addDays(today, args.days);
  const data = loadData();
  const items = pickListings(data, today, end);

  let commit = 'unknown';
  try {
    const { execSync } = require('node:child_process');
    commit = execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch { /* not a git checkout */ }

  const limiter = createLimiter(args.gapMs, args.concurrency);
  let done = 0;
  const rows = await Promise.all(items.map(item => limiter.schedule(item.link, async () => {
    let fetchResult;
    const host = hostOf(item.link);
    if (!item.link) {
      fetchResult = { status: null, okHttp: false, finalUrl: '', body: '', ms: 0, error: null, skipped: 'missing link' };
    } else if (BLOCKED_HOSTS.test(host)) {
      fetchResult = { status: null, okHttp: false, finalUrl: item.link, body: '', ms: 0, error: null,
        skipped: `skipped blocked host ${host} (no Bandsintown/Songkick fetches)` };
    } else {
      fetchResult = await fetchPage(item.link, args.timeoutMs);
    }
    const result = classify(item, fetchResult);
    done++;
    const n = done;
    if (n === 1 || n === items.length || n % 20 === 0) {
      process.stderr.write(`checked ${n}/${items.length} (${item.title.slice(0, 40)}) → ${result.status}\n`);
    }
    return toReportRow(item, result);
  })));

  rows.sort((a, b) => {
    const order = { changed: 0, gone: 1, unreachable: 2, ok: 3 };
    return (order[a.status] - order[b.status]) || a.date.localeCompare(b.date) || a.title.localeCompare(b.title);
  });

  const counts = { ok: 0, changed: 0, gone: 0, unreachable: 0 };
  for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;

  const checkedAt = new Date().toLocaleString('en-US', { timeZone: ZONE, hour12: true }) + ' ET';
  const outDir = args.outDir || null;
  const jsonPath = args.json || (outDir ? path.join(outDir, 'report.json') : null);
  const mdPath = args.md || (outDir ? path.join(outDir, 'report.md') : null);
  const meta = {
    today, end, days: args.days, commit, checkedAt,
    timeoutMs: args.timeoutMs, gapMs: args.gapMs, concurrency: args.concurrency,
    ua: UA, total: rows.length, counts, jsonPath, mdPath,
  };
  const jsonDoc = { meta: { ...meta, neverEditsData: true, zone: ZONE }, listings: rows };

  if (jsonPath) {
    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, JSON.stringify(jsonDoc, null, 2));
  }
  const md = renderMarkdown(meta, rows);
  if (mdPath) {
    fs.mkdirSync(path.dirname(mdPath), { recursive: true });
    fs.writeFileSync(mdPath, md);
  }
  if (!jsonPath && !mdPath) process.stdout.write(md);

  console.error(`done: ok=${counts.ok} changed=${counts.changed} gone=${counts.gone} unreachable=${counts.unreachable} total=${rows.length}`);
  if (jsonPath) console.error('wrote', jsonPath);
  if (mdPath) console.error('wrote', mdPath);
}

export { pickListings, classify, toReportRow, parseArgs };

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
