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
  // Indie venue watchlist (Bill-approved 2026-12-24): venue-owned pages with on-site craft/maker market evidence.
  // Watch sources only; a person confirms any hit on the venue page before it is listed.
  { id: 'indie-city-built', name: 'City Built Brewing Company events (Squarespace JSON)', url: 'https://www.citybuiltbrewing.com/events?format=json', kind: 'squarespace-json', defaultCity: 'Grand Rapids', venueName: 'City Built Brewing Company', indie: true },
  { id: 'indie-downtown-market', name: 'Grand Rapids Downtown Market public events (Squarespace JSON)', url: 'https://www.downtownmarketgr.com/public-events?format=json', kind: 'squarespace-json', defaultCity: 'Grand Rapids', venueName: 'Grand Rapids Downtown Market', indie: true },
  { id: 'indie-fulton-street-market', name: 'Fulton Street Market events (Squarespace JSON)', url: 'https://www.fultonstreetmarket.org/events?format=json', kind: 'squarespace-json', defaultCity: 'Grand Rapids', venueName: 'Fulton Street Market', indie: true },
  { id: 'indie-studio-park', name: 'Studio Park Holiday Market (Arts Marketplace)', url: 'https://www.studioparkgr.com/holiday-market', kind: 'studio-park-market', defaultCity: 'Grand Rapids', venueName: 'Studio Park', indie: true },
  { id: 'indie-made-market', name: 'Made Market at the Goei Center', url: 'https://mademkt.com/markets/grand-rapids/', kind: 'made-market', defaultCity: 'Grand Rapids', venueName: 'Goei Center', indie: true },
  { id: 'indie-gram', name: 'Grand Rapids Art Museum Merchants + Makers page (JSON-LD)', url: 'https://www.artmuseumgr.org/events/merchants-makers-at-gram', kind: 'gram-jsonld', defaultCity: 'Grand Rapids', venueName: 'Grand Rapids Art Museum', indie: true },
  { id: 'indie-lowell-arts', name: 'Lowell Arts Artist Market', url: 'https://www.lowellarts.org/gallery-exhibits/artist-market', kind: 'lowell-arts-market', defaultCity: 'Lowell', venueName: 'Lowell Arts', indie: true },
];

// Indie venue calendars mix markets with concerts, trivia, yoga, etc. Keep titles that name a
// market, makers, artisan, handmade, craft, vendor, bazaar, art fair, or pop-up, and drop classes,
// workshops, concerts, music, food-only, and resale events.
const INDIE_MARKET_RE = /\b(markets?|markt|makers?|artisans?|handmade|handcrafted|crafts?|crafters?|vendors?|bazaars?|art\s+fair|pop-?ups?)\b/i;
const INDIE_EXCLUDE_RE = /\b(class|classes|workshop|workshops|lesson|lessons|concert|live\s+music|music|band|dj|trivia|karaoke|comedy|open\s+mic|yoga|food\s+trucks?|food\s+pop-?ups?|farmers?'?\s+market|rummage|garage\s+sale|yard\s+sale|paint\s*(?:&|and)\s*sip|storytime|bingo|beer\s+(?:release|festival)|watch\s+party|culinary|cooking|tasting|reception)\b/i;

export function isIndieMarketTitle(title) {
  const t = String(title || '').trim();
  if (!t) return false;
  if (INDIE_EXCLUDE_RE.test(t)) return false;
  return INDIE_MARKET_RE.test(t);
}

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

const MONTH_WORD = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

/** "November 18 – December 23" with no year -> { sm, sd, em, ed } or null. */
function parseMonthDayRangeNoYear(text) {
  const re = new RegExp('\\b' + MONTH_WORD + '\\.?\\s+(\\d{1,2})\\s*[\u2013\u2014-]\\s*(?:' + MONTH_WORD + '\\.?\\s+)?(\\d{1,2})\\b(?!,?\\s+\\d{4})', 'i');
  const m = re.exec(String(text || ''));
  if (!m) return null;
  const sm = MONTHS[m[1].toLowerCase()];
  const em = m[3] ? MONTHS[m[3].toLowerCase()] : sm;
  if (!sm || !em) return null;
  return { sm, sd: String(m[2]).padStart(2, '0'), em, ed: String(m[4]).padStart(2, '0') };
}

/** "November 5, 2026 – January 16, 2027" -> { date, endDate }. */
function parseCrossMonthRange(text) {
  const re = new RegExp('\\b' + MONTH_WORD + '\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})\\s*[\u2013\u2014-]\\s*' + MONTH_WORD + '\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})\\b', 'i');
  const m = re.exec(String(text || ''));
  if (!m) return { date: '', endDate: '' };
  const a = MONTHS[m[1].toLowerCase()], b = MONTHS[m[4].toLowerCase()];
  if (!a || !b) return { date: '', endDate: '' };
  return {
    date: m[3] + '-' + a + '-' + String(m[2]).padStart(2, '0'),
    endDate: m[6] + '-' + b + '-' + String(m[5]).padStart(2, '0'),
  };
}

function addDaysIso(iso, days) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Year for a yearless month-day range, anchored on a date the page itself publishes
 * (Last-Modified, else the footer copyright year), never on "today", so the parsed
 * date does not drift when the calendar turns. Picks the candidate start closest to
 * the anchor; ties go to the later start.
 */
export function resolveYearlessRange(r, anchorDate) {
  const ay = Number(String(anchorDate).slice(0, 4));
  let best = null;
  for (const y of [ay - 1, ay, ay + 1]) {
    const crosses = r.em < r.sm || (r.em === r.sm && r.ed < r.sd);
    const date = y + '-' + r.sm + '-' + r.sd;
    const endDate = (crosses ? y + 1 : y) + '-' + r.em + '-' + r.ed;
    const dist = Math.abs(Date.parse(date + 'T12:00:00Z') - Date.parse(anchorDate + 'T12:00:00Z'));
    if (!best || dist < best.dist || (dist === best.dist && date > best.date)) best = { date, endDate, dist };
  }
  return { date: best.date, endDate: best.endDate };
}

function headerDate(headers, name) {
  const v = headers && typeof headers.get === 'function' ? headers.get(name) : null;
  const t = v ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10);
}

function detroitDateFromMs(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '';
  return new Date(n).toLocaleDateString('en-CA', { timeZone: 'America/Detroit' });
}

function squarespaceItems(data, source, listKey) {
  const out = [];
  const base = new URL(source.url).origin;
  for (const it of Array.isArray(data[listKey]) ? data[listKey] : []) {
    if (!it || typeof it !== 'object') continue;
    const title = decodeHtml(it.title || '');
    const date = detroitDateFromMs(it.startDate);
    const endDate = detroitDateFromMs(it.endDate) || date;
    if (!title || !date) continue;
    const full = typeof it.fullUrl === 'string' ? it.fullUrl : '';
    const url = full ? (full.startsWith('http') ? full : base + full) : source.url;
    const loc = it.location && typeof it.location === 'object' ? decodeHtml(it.location.addressTitle || '') : '';
    const venue = [loc || source.venueName, source.defaultCity].filter(Boolean).join(', ');
    out.push({ title, date, endDate, venue, city: source.defaultCity, url, sourceId: source.id });
  }
  return out;
}

/**
 * Squarespace events JSON (?format=json).
 * items = upcoming market-type events, plus multi-day market events that Squarespace moved to
 * "past" because they started earlier but are still running (e.g. Christkindl Markt on its last day).
 * watchDates = start dates of every event listed on the page (upcoming + past), before filtering.
 * A "past" multi-day market is kept only while its start date is still listed and it has not ended.
 */
export function parseSquarespaceJson(body, source) {
  const data = JSON.parse(String(body || ''));
  if (!data || typeof data !== 'object' || (!Array.isArray(data.upcoming) && !Array.isArray(data.past))) {
    throw new Error(source.id + ': Squarespace JSON has no upcoming/past event lists');
  }
  const upcoming = squarespaceItems(data, source, 'upcoming');
  const past = squarespaceItems(data, source, 'past');
  const items = upcoming.filter(it => isIndieMarketTitle(it.title));
  const seen = new Set(items.map(it => it.url + '|' + it.date));
  for (const it of past) {
    if (!isIndieMarketTitle(it.title)) continue;
    if (!it.endDate || it.endDate <= it.date) continue;
    const k = it.url + '|' + it.date;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({ ...it, listedAsPast: true });
  }
  return { items, watchDates: [...upcoming, ...past].map(it => it.date) };
}

export function parseStudioParkMarket(html, source, meta = {}) {
  const text = stripTags(html);
  if (!/The Holiday Market\s+Presented by Arts Marketplace/i.test(text) || !/handmade|handcrafted/i.test(text)) return [];
  let date = '', endDate = '';
  const range = parseMonthDayRangeNoYear(text);
  if (range) {
    const copy = /\u00a9\s*(20\d{2})\s+Studio C/i.exec(text);
    const anchor = (copy ? copy[1] + '-12-31' : '') || meta.lastModifiedDate;
    if (!anchor) return [];
    ({ date, endDate } = resolveYearlessRange(range, anchor));
  } else {
    ({ date, endDate } = parseMonthDayYear(text));
  }
  if (!date) return [];
  return [{
    title: 'Studio Park Holiday Market presented by Arts Marketplace',
    date, endDate,
    venue: 'Studio Park, 123 Ionia Ave SW, Grand Rapids',
    city: 'Grand Rapids', url: source.url, sourceId: source.id,
  }];
}

export function parseMadeMarket(html, source) {
  const h = String(html || '');
  const titleTag = decodeHtml((/<title>([^<]*)<\/title>/i.exec(h) || [])[1] || '');
  if (!/grand rapids/i.test(titleTag)) return [];
  const dm = /<h5[^>]*>\s*([^<]*\d{4}[^<]*)<\/h5>/i.exec(h);
  const { date, endDate } = parseMonthDayYear(dm ? stripTags(dm[1]) : '');
  if (!date) return [];
  const hm = /<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(h);
  const heading = hm ? stripTags(hm[1]).replace(/\s+/g, ' ').trim() : '';
  if (!/market/i.test(heading)) return [];
  return [{
    title: 'Made Market ' + heading,
    date, endDate,
    venue: (/Goei Center/i.test(h) ? 'Goei Center, 818 Butterworth St SW, ' : '') + 'Grand Rapids',
    city: 'Grand Rapids', url: source.url, sourceId: source.id,
  }];
}

export function parseGramJsonLd(html, source) {
  const want = source.url.replace(/\/$/, '');
  // The page keeps the merchants-makers-at-gram URL, but the event name can change
  // (live 2026-12-24: "Create & Collaborate at GRAM", described as an "Artist and Maker Market").
  const makerMarket = /maker/i.test(want) && /\b(makers?|merchants|artisan|handmade|craft)\b/i.test(stripTags(html));
  return parseAllEventsJsonLd(html, source)
    .filter(it => String(it.url || '').replace(/\/$/, '') === want)
    .map(it => ({ ...it, city: it.city || source.defaultCity, venueMarketPage: makerMarket }));
}

export function parseLowellArtsMarket(html, source) {
  const text = stripTags(String(html || '').replace(/&ndash;|&#8211;|&#x2013;/gi, '–').replace(/&mdash;|&#8212;|&#x2014;/gi, '—'));
  const idx = text.search(/Market Dates/i);
  if (!/Artist Market/i.test(text) || idx < 0) return [];
  const after = text.slice(idx, idx + 200);
  let { date, endDate } = parseCrossMonthRange(after);
  if (!date) ({ date, endDate } = parseMonthDayYear(after));
  if (!date) return [];
  return [{
    title: 'Lowell Arts Artist Market',
    date, endDate,
    venue: 'Lowell Arts, Lowell',
    city: 'Lowell', url: source.url, sourceId: source.id,
  }];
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

export function parseSource(source, body, meta = {}) {
  switch (source.kind) {
    case 'allevents-jsonld': return parseAllEventsJsonLd(body, source);
    case 'fairsandfestivals-mi': return parseFairsAndFestivalsMi(body, source);
    case 'ical': return parseIcal(body, source);
    case 'host-harvestfest': return parseGpsHarvestFest(body, source);
    case 'vendorsmap': return parseVendorsMap(body, source);
    case 'studio-park-market': return parseStudioParkMarket(body, source, meta);
    case 'made-market': return parseMadeMarket(body, source);
    case 'gram-jsonld': return parseGramJsonLd(body, source);
    case 'lowell-arts-market': return parseLowellArtsMarket(body, source);
    default: return [];
  }
}

/**
 * Parse any source into { items, watchDates?, structural }.
 * structural=false means an indie venue page no longer has the format its parser expects
 * (redesign, error page); the run reports that source as failed instead of hashing an empty list.
 */
export function parseSourceResult(source, body, meta = {}) {
  if (source.kind === 'squarespace-json') {
    return { ...parseSquarespaceJson(body, source), structural: true };
  }
  const items = parseSource(source, body, meta);
  return { items, structural: !source.indie || indiePageRecognized(source, body) };
}

function indiePageRecognized(source, body) {
  const h = String(body || '');
  switch (source.kind) {
    case 'studio-park-market': return /holiday\s+market/i.test(h);
    case 'made-market': return /<title>[^<]*made market/i.test(h);
    case 'gram-jsonld': return /application\/ld\+json/i.test(h);
    case 'lowell-arts-market': return /artist\s+market/i.test(h);
    default: return true;
  }
}

export function filterItems(items, today, watchDates = null) {
  return items.filter(it => {
    if (!it.title) return false;
    if (!it.date) return false;
    if (/dates?\s+not\s+announced/i.test(it.title)) return false;
    if (it.endDate && it.endDate < today) return false;
    if (!it.endDate && it.date < today) return false;
    const locText = [it.city, it.venue, it.title].filter(Boolean).join(' ');
    if (!isInGrhArea(locText)) return false;
    if (String(it.sourceId || '').startsWith('indie-')) {
      if (!it.venueMarketPage && !isIndieMarketTitle(it.title)) return false;
      if (it.venueMarketPage && INDIE_EXCLUDE_RE.test(it.title)) return false;
      if (it.listedAsPast) {
        if (!(it.endDate >= today)) return false;
        if (watchDates && watchDates.size) {
          const stillListed = [it.date, addDaysIso(it.date, -1), addDaysIso(it.date, 1)].some(d => watchDates.has(d));
          if (!stillListed) return false;
        }
      }
    } else if (!isCraftShowTitle(it.title)) {
      return false;
    }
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
    return { status: res.status, notModified: false, body, etag, lastModified, headers: res.headers };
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

    let parsed;
    try {
      parsed = parseSourceResult(src, fetched.body, { lastModifiedDate: headerDate(fetched.headers, 'last-modified') });
    } catch (err) {
      parsed = { items: [], structural: false, parseError: String(err && err.message || err) };
    }
    if (!parsed.structural) {
      results.push({
        id: src.id, url: src.url, status: fetched.status,
        error: parsed.parseError || 'page format not recognized (parser found no expected structure)',
        changed: false, hash: prev?.hash || null, totalParsed: 0, upcomingCount: 0,
      });
      continue;
    }
    const rawItems = parsed.items;
    const watchDates = parsed.watchDates ? new Set(parsed.watchDates) : null;
    const filtered = filterItems(rawItems, today, watchDates);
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
