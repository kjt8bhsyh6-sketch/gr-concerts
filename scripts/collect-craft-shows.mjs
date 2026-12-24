#!/usr/bin/env node
/**
 * Phase 1 zero-AI Craft Shows collector pilot for GR Happenings.
 *
 * Fetches verified craft-specific public sources with an honest User-Agent,
 * parses structured events (JSON-LD, iCal, clean HTML), filters to the GRH
 * area (venues.js NEAR towns) and craft-show keywords (excluding classes/kids
 * programs), and computes a deterministic SHA-256 hash of each source's parsed
 * event list so unchanged sources cost 0 LLM tokens.
 *
 * Usage:
 *   node scripts/collect-craft-shows.mjs --dry-run
 *   node scripts/collect-craft-shows.mjs
 *   node scripts/collect-craft-shows.mjs --state scripts/craft-shows-state.json
 *
 * Never modifies craft-shows.js automatically; outputs candidate leads for
 * primary-source verification before any listing is published.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_STATE = path.join(ROOT, 'scripts', 'craft-shows-state.json');
const UA = 'GRHappeningsLinkCheck/1.0 (+https://grhappenings.com)';
const TIMEOUT_MS = 15000;
const GAP_MS = 600;

// Exact NEAR towns from venues.js (full GR Happenings search area)
const NEAR_TOWNS = [
  'Grand Rapids', 'Grandville', 'Walker', 'Wyoming', 'Kentwood', 'Ada',
  'Comstock Park', 'Rockford', 'Lowell', 'Allendale', 'Jenison', 'Hudsonville',
  'Cascade', 'East Grand Rapids', 'Byron Center', 'Caledonia', 'Holland',
  'Zeeland', 'Sparta', 'Cedar Springs', 'Belmont', 'Standale', 'Coopersville',
  'Grand Haven', 'Dorr', 'Saugatuck', 'Douglas', 'Fennville', 'Wayland',
  'Battle Creek', 'New Buffalo', 'Mt. Pleasant', 'Mount Pleasant',
];

const NEAR_RE = new RegExp(
  '\\b(' + NEAR_TOWNS.map(t => t.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('|') + ')\\b',
  'i'
);

const INCLUDE_RE = /\b(craft\s+(show|fair|sale|bazaar|market|expo)|arts?\s*(?:&|and)\s*crafts?|fine\s+art\s+fair|art\s+fair|holiday\s+bazaar|craft\s+bazaar|bazaar|vendor\s+(fair|market|show|expo)|makers?\s+market|artisan\s+market|handmade\s+market|holiday\s+market|spring\s+market|fall\s+market|vintage\s+market|harvest\s+fest)\b/i;

const EXCLUDE_RE = /\b(class|classes|workshop|workshops|lesson|lessons|kids?\s+craft|children'?s\s+craft|storytime|story\s+time|paint\s*(?:&|and)\s*sip|trivia|karaoke|comedy|open\s+mic|cooking|bridal\s+show|wedding\s+expo|bingo|poker|youth\s+camp|drop-in\s+craft|knitting\s+circle|crochet\s+club|diy\s+night)\b/i;

const AREA_RULES = [
  { area: 'Grandville & Wyoming', re: /\b(Grandville|Wyoming|Jenison|Standale|Byron Center)\b/i },
  { area: 'Holland & Lakeshore', re: /\b(Holland|Zeeland|Grand Haven|Saugatuck|Douglas|Fennville|New Buffalo|Battle Creek|Mt\.? Pleasant|Mount Pleasant)\b/i },
  { area: 'Nearby Kent County', re: /\b(Walker|Kentwood|Ada|Comstock Park|Rockford|Lowell|Allendale|Hudsonville|Cascade|Caledonia|Sparta|Cedar Springs|Belmont|Coopersville|Dorr|Wayland)\b/i },
  { area: 'Grand Rapids', re: /\b(Grand Rapids|East Grand Rapids)\b/i },
];

export const SOURCES = [
  { id: 'allevents-gr', name: 'AllEvents Grand Rapids /craft-shows', url: 'https://allevents.in/grand-rapids/craft-shows', kind: 'allevents-jsonld', defaultCity: 'Grand Rapids' },
  { id: 'allevents-grandville', name: 'AllEvents Grandville /craft-shows', url: 'https://allevents.in/grandville/craft-shows', kind: 'allevents-jsonld', defaultCity: 'Grandville' },
  { id: 'allevents-rockford', name: 'AllEvents Rockford /craft-shows', url: 'https://allevents.in/rockford-mi/craft-shows', kind: 'allevents-jsonld', defaultCity: 'Rockford' },
  { id: 'allevents-lowell', name: 'AllEvents Lowell /craft-shows', url: 'https://allevents.in/lowell/craft-shows', kind: 'allevents-jsonld', defaultCity: 'Lowell' },
  { id: 'allevents-hudsonville', name: 'AllEvents Hudsonville /craft-shows', url: 'https://allevents.in/hudsonville/craft-shows', kind: 'allevents-jsonld', defaultCity: 'Hudsonville' },
  { id: 'allevents-grand-haven', name: 'AllEvents Grand Haven /craft-shows', url: 'https://allevents.in/grand-haven/craft-shows', kind: 'allevents-jsonld', defaultCity: 'Grand Haven' },
  { id: 'fairsandfestivals-mi', name: 'FairsAndFestivals Michigan', url: 'https://www.fairsandfestivals.net/states/MI', kind: 'fairsandfestivals-mi', defaultCity: '' },
  { id: 'grandville-dda-ical', name: 'Grandville DDA iCal', url: 'https://downtowngrandville.com/?ical=1', kind: 'ical', defaultCity: 'Grandville' },
  { id: 'gps-harvestfest', name: 'Grandville Public Schools Harvest Fest', url: 'https://www.gpsbulldogs.org/apps/pages/harvestfest', kind: 'host-harvestfest', defaultCity: 'Grandville' },
  { id: 'vendorsmap-gr', name: 'VendorsMap Grand Rapids', url: 'https://vendorsmap.com/cities/grand-rapids', kind: 'vendorsmap', defaultCity: 'Grand Rapids' },
];

export function detroitToday(now = new Date()) {
  return now.toLocaleDateString('en-CA', { timeZone: 'America/Detroit' });
}

export function classifyArea(text) {
  const s = String(text || '');
  for (const r of AREA_RULES) {
    if (r.re.test(s)) return r.area;
  }
  return 'Grand Rapids';
}

export function isInGrhArea(text) {
  return NEAR_RE.test(String(text || ''));
}

export function isCraftShowTitle(title) {
  const t = String(title || '').trim();
  if (!t) return false;
  if (EXCLUDE_RE.test(t)) return false;
  return INCLUDE_RE.test(t);
}

function decodeHtml(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeHtml(String(html || '').replace(/<[^>]+>/g, ' '));
}

function normalizeDate(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (iso) return iso[1];
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  return '';
}

export function parseAllEventsJsonLd(html, source) {
  const items = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const arr = Array.isArray(data) ? data : (data['@graph'] ? data['@graph'] : [data]);
    for (const node of arr) {
      if (!node || typeof node !== 'object') continue;
      const type = String(node['@type'] || '');
      if (!/Event/i.test(type)) continue;
      const title = decodeHtml(node.name || '');
      const date = normalizeDate(node.startDate);
      const endDate = normalizeDate(node.endDate) || date;
      const loc = node.location && typeof node.location === 'object' ? node.location : {};
      const addr = loc.address && typeof loc.address === 'object' ? loc.address : {};
      const city = decodeHtml(addr.addressLocality || source.defaultCity || '');
      const street = decodeHtml(addr.streetAddress || '');
      const venueName = decodeHtml(loc.name || '');
      const venue = [venueName, street, city].filter(Boolean).join(', ');
      const url = typeof node.url === 'string' ? node.url.trim() : source.url;
      items.push({ title, date, endDate, venue, city, url, sourceId: source.id });
    }
  }
  return items;
}

const MONTHS = {
  jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
  apr: '04', april: '04', may: '05', jun: '06', june: '06',
  jul: '07', july: '07', aug: '08', august: '08', sep: '09', sept: '09', september: '09',
  oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12',
};

function parseMonthDayYear(text) {
  const m = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:\s*[-–]\s*(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s*)?(\d{1,2}))?,?\s+(\d{4})\b/i.exec(text);
  if (!m) return { date: '', endDate: '' };
  const mo = MONTHS[m[1].toLowerCase()];
  if (!mo) return { date: '', endDate: '' };
  const y = m[4];
  const d1 = String(m[2]).padStart(2, '0');
  const d2 = m[3] ? String(m[3]).padStart(2, '0') : d1;
  return { date: `${y}-${mo}-${d1}`, endDate: `${y}-${mo}-${d2}` };
}

export function parseFairsAndFestivalsMi(html, source) {
  const items = [];
  const blocks = String(html || '').split(/<div\s+class=["']event["'][^>]*>/i).slice(1);
  const seen = new Set();
  for (const blk of blocks) {
    const h4 = /<h4[^>]*>([\s\S]*?)<\/h4>/i.exec(blk);
    const title = h4 ? stripTags(h4[1]) : '';
    const linkM = /href=["']((?:https?:\/\/www\.fairsandfestivals\.net)?\/events\/details\/[^"']+)["']/i.exec(blk);
    const rawHref = linkM ? linkM[1] : '';
    const url = rawHref ? (rawHref.startsWith('http') ? rawHref : 'https://www.fairsandfestivals.net' + rawHref) : source.url;
    if (!title || seen.has(url)) continue;
    seen.add(url);
    const cityM = /<span\s+class=["']city["'][^>]*>([\s\S]*?)<\/span>/i.exec(blk);
    const city = cityM ? stripTags(cityM[1]) : '';
    const dateP = /<p\s+class=["']date["'][^>]*>([\s\S]*?)<\/p>/i.exec(blk);
    const dateText = dateP ? stripTags(dateP[1]) : stripTags(blk.slice(0, 800));
    let { date, endDate } = parseMonthDayYear(dateText);
    if (!date) ({ date, endDate } = parseMonthDayYear(stripTags(blk.slice(0, 1200))));
    const locM = /<td\s+class=["']location["'][^>]*>([\s\S]*?)<\/td>/i.exec(blk);
    const venue = locM ? stripTags(locM[1]) : (city ? city + ', MI' : '');
    items.push({ title, date, endDate, venue, city, url, sourceId: source.id });
  }
  return items;
}

export function parseIcal(text, source) {
  const unfolded = String(text || '').replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  const items = [];
  for (const blk of blocks) {
    const endIdx = blk.search(/END:VEVENT/i);
    const body = endIdx >= 0 ? blk.slice(0, endIdx) : blk;
    const field = (name) => {
      const re = new RegExp('^' + name + '(?:;[^:]*)?:(.*)$', 'im');
      const m = re.exec(body);
      return m ? m[1].replace(/\\,/g, ',').replace(/\\n/g, ' ').trim() : '';
    };
    const title = field('SUMMARY');
    const dtStart = field('DTSTART');
    const dm = /^(\d{4})(\d{2})(\d{2})/.exec(dtStart);
    const date = dm ? `${dm[1]}-${dm[2]}-${dm[3]}` : '';
    const venue = field('LOCATION') || source.defaultCity;
    const url = field('URL') || source.url;
    items.push({ title, date, endDate: date, venue, city: source.defaultCity, url, sourceId: source.id });
  }
  return items;
}

export function parseGpsHarvestFest(html, source) {
  const text = stripTags(html);
  const { date, endDate } = parseMonthDayYear(text);
  if (!date) return [];
  return [{
    title: 'Grandville Band Boosters Harvest Fest Craft Show',
    date,
    endDate,
    venue: 'Grandville High School, 4700 Canal Ave SW, Grandville',
    city: 'Grandville',
    url: source.url,
    sourceId: source.id,
  }];
}

export function parseVendorsMap(html, source) {
  const items = [];
  const re = /<a[^>]+href=["']((?:https?:\/\/vendorsmap\.com)?\/events\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  const seen = new Set();
  while ((m = re.exec(html)) !== null) {
    const rawHref = m[1];
    const url = rawHref.startsWith('http') ? rawHref : 'https://vendorsmap.com' + rawHref;
    const title = stripTags(m[2]);
    if (!title || title.length < 4 || seen.has(url)) continue;
    seen.add(url);
    const snippet = stripTags(html.slice(Math.max(0, m.index - 100), Math.min(html.length, m.index + m[0].length + 300)));
    const { date, endDate } = parseMonthDayYear(snippet);
    items.push({ title, date, endDate, venue: source.defaultCity + ', MI', city: source.defaultCity, url, sourceId: source.id });
  }
  return items;
}

export function parseSource(source, body) {
  switch (source.kind) {
    case 'allevents-jsonld': return parseAllEventsJsonLd(body, source);
    case 'fairsandfestivals-mi': return parseFairsAndFestivalsMi(body, source);
    case 'ical': return parseIcal(body, source);
    case 'host-harvestfest': return parseGpsHarvestFest(body, source);
    case 'vendorsmap': return parseVendorsMap(body, source);
    default: return [];
  }
}

export function filterItems(items, today) {
  return items.filter(it => {
    if (!it.title) return false;
    if (!it.date) return false;
    if (/dates?\s+not\s+announced/i.test(it.title)) return false;
    if (it.endDate && it.endDate < today) return false;
    if (!it.endDate && it.date < today) return false;
    const locText = [it.city, it.venue, it.title].filter(Boolean).join(' ');
    if (!isInGrhArea(locText)) return false;
    if (!isCraftShowTitle(it.title)) return false;
    return true;
  }).map(it => ({
    title: it.title,
    date: it.date || '',
    endDate: it.endDate || it.date || '',
    venue: it.venue || '',
    city: it.city || '',
    area: classifyArea([it.city, it.venue, it.title].join(' ')),
    url: it.url || '',
    sourceId: it.sourceId,
  }));
}

/**
 * Compute a deterministic SHA-256 hash over the parsed event list (NOT raw HTML),
 * avoiding false positives from CSRF tokens, timestamps, or random DOM IDs.
 */
export function hashEventList(items) {
  const canonical = items
    .map(it => [it.title, it.date, it.venue, it.url].map(v => String(v || '').trim().toLowerCase()).join('|'))
    .sort();
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function fetchSource(source, prevState, fetchImpl = fetch) {
  const headers = { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,text/calendar,*/*;q=0.8' };
  if (prevState?.etag) headers['If-None-Match'] = prevState.etag;
  if (prevState?.lastModified) headers['If-Modified-Since'] = prevState.lastModified;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(source.url, { headers, redirect: 'follow', signal: ctrl.signal });
    const etag = res.headers.get('etag') || prevState?.etag || null;
    const lastModified = res.headers.get('last-modified') || prevState?.lastModified || null;
    if (res.status === 304) {
      return { status: 304, notModified: true, body: '', etag, lastModified };
    }
    const body = res.ok ? await res.text() : '';
    return { status: res.status, notModified: false, body, etag, lastModified };
  } catch (err) {
    return { status: 0, error: String(err && err.message || err), notModified: false, body: '', etag: prevState?.etag || null, lastModified: prevState?.lastModified || null };
  } finally {
    clearTimeout(timer);
  }
}

export async function runCollector(opts = {}) {
  const dryRun = !!opts.dryRun;
  const statePath = opts.statePath || DEFAULT_STATE;
  const today = opts.today || detroitToday();
  let state = { version: 1, updatedAt: null, sources: {} };
  let rawState = null;
  try {
    rawState = fs.readFileSync(statePath, 'utf8');
  } catch (err) {
    // Only a missing state file starts fresh. Any other read error stops the run.
    if (!err || err.code !== 'ENOENT') {
      throw new Error('Could not read collector state file ' + statePath + ': ' + String(err && err.message || err) + '. Left unchanged.');
    }
  }
  if (rawState !== null) {
    try {
      state = JSON.parse(rawState);
    } catch (err) {
      throw new Error('Collector state file ' + statePath + ' is not valid JSON (' + String(err && err.message || err) + '). Left unchanged; fix or restore it before running again.');
    }
    if (!state || typeof state !== 'object' || Array.isArray(state) || (state.sources != null && (typeof state.sources !== 'object' || Array.isArray(state.sources)))) {
      throw new Error('Collector state file ' + statePath + ' has an unexpected shape. Left unchanged; fix or restore it before running again.');
    }
  }
  state.sources = state.sources || {};

  const results = [];
  const allUpcoming = [];
  const newlyDiscovered = [];
  let changedSources = 0;

  for (let i = 0; i < SOURCES.length; i++) {
    const src = SOURCES[i];
    if (i > 0) await sleep(GAP_MS);
    const prev = state.sources[src.id] || null;
    const fetched = await fetchSource(src, prev, opts.fetchImpl || fetch);

    if (fetched.notModified && prev) {
      results.push({
        id: src.id, url: src.url, status: 304, changed: false,
        hash: prev.hash, totalParsed: prev.totalParsed ?? 0, upcomingCount: (prev.items || []).length,
      });
      allUpcoming.push(...(prev.items || []));
      continue;
    }

    if (fetched.status < 200 || fetched.status >= 300) {
      results.push({
        id: src.id, url: src.url, status: fetched.status, error: fetched.error || `HTTP ${fetched.status}`,
        changed: false, hash: prev?.hash || null, totalParsed: 0, upcomingCount: 0,
      });
      continue;
    }

    const rawItems = parseSource(src, fetched.body);
    const filtered = filterItems(rawItems, today);
    const hash = hashEventList(filtered);
    const changed = !prev || prev.hash !== hash;
    if (changed) changedSources++;

    const prevKeys = new Set((prev?.items || []).map(it => `${it.title}|${it.date}|${it.url}`.toLowerCase()));
    const added = filtered.filter(it => !prevKeys.has(`${it.title}|${it.date}|${it.url}`.toLowerCase()));
    if (changed && added.length) newlyDiscovered.push(...added);

    allUpcoming.push(...filtered);
    results.push({
      id: src.id,
      url: src.url,
      status: fetched.status,
      changed,
      hash,
      prevHash: prev?.hash || null,
      totalParsed: rawItems.length,
      upcomingCount: filtered.length,
      addedCount: added.length,
    });

    state.sources[src.id] = {
      url: src.url,
      hash,
      etag: fetched.etag,
      lastModified: fetched.lastModified,
      totalParsed: rawItems.length,
      items: filtered,
      checkedAt: new Date().toISOString(),
    };
  }

  state.updatedAt = new Date().toISOString();
  if (!dryRun) {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
  }

  const failedSources = results.filter(r => r.error).length;
  return {
    today,
    dryRun,
    sourcesChecked: results.length,
    failedSources,
    succeededSources: results.length - failedSources,
    allSourcesFailed: results.length > 0 && failedSources === results.length,
    changedSources,
    unchangedSources: results.length - changedSources,
    totalUpcomingMatches: allUpcoming.length,
    newlyDiscoveredCount: newlyDiscovered.length,
    sources: results,
    upcoming: allUpcoming,
    newlyDiscovered,
  };
}

function parseArgs(argv) {
  const out = { dryRun: false, statePath: DEFAULT_STATE };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dry-run') out.dryRun = true;
    else if (argv[i] === '--state' && argv[i + 1]) out.statePath = path.resolve(argv[++i]);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  let summary;
  try {
    summary = await runCollector(opts);
  } catch (err) {
    console.error(String(err && err.message || err));
    process.exit(1);
  }
  console.log(JSON.stringify(summary, null, 2));
  // A run where every source failed is a failure, so a scheduled run does not look green.
  if (summary.allSourcesFailed) {
    console.error('All ' + summary.sourcesChecked + ' craft-show sources failed; exiting non-zero.');
    process.exitCode = 1;
  }
}
