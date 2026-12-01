#!/usr/bin/env node
/**
 * Weekly venue enrichment queue — review only.
 *
 * For each entry in venues.js that is missing address, town, website, or tags,
 * fetch only that venue's official site and write proposals to
 * data/enrichment-queue.json plus a markdown review list.
 *
 * Never edits venues.js. Never downloads logos or photos. Never uses
 * Bandsintown, Songkick, Yelp, or other aggregators / ticket platforms
 * as a source.
 *
 * Official sites are taken from EDITING.md and from first-party links
 * already used on our listings. Venues with no official site are skipped.
 *
 * Usage:
 *   node scripts/enrich-venues.mjs
 *   node scripts/enrich-venues.mjs --md /tmp/queue.md --json /tmp/queue.json
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { loadData, ROOT } = require('./load-data.js');

const ZONE = 'America/Detroit';
const UA = 'Mozilla/5.0 (Linux; compatible; GRHappeningsVenueEnrich/1.0; +https://grhappenings.com) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DEFAULT_JSON = path.join(ROOT, 'data', 'enrichment-queue.json');
const DEFAULT_MD = path.join(ROOT, 'data', 'enrichment-queue.md');

const AGGREGATOR_HOSTS = [
  'ticketmaster.com', 'livenation.com', 'etix.com', 'ticketweb.com', 'eventbrite.com',
  'dice.fm', 'axs.com', 'seatgeek.com', 'bandsintown.com', 'songkick.com', 'yelp.com',
  'facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'ludus.com', 'evenue.net',
  'crowdwork.com', 'gofevo.com', 'churchcenter.com', 'localspins.com', 'runsignup.com',
  'google.com', 'googleapis.com', 'gstatic.com', 'wikipedia.org', 'wikidata.org',
  'youtube.com', 'youtu.be', 'linktr.ee', 'eventim.com', 'universe.com', 'posh.vip',
  'tixr.com', 'showclix.com', 'ticketleap.com', 'holdmyticket.com', 'eventgrind.com',
  'offspring.com', 'spotify.com', 'apple.com', 'amap.com',
  'mlb.com', 'milb.com', 'nba.com', 'nhl.com', 'nfl.com',
];

const TAG_RULES = [
  { tag: 'live-music', re: /\blive music\b|\bconcerts?\b|\blive shows?\b|\bmusic venue\b|\bperforming arts?\b|\bconcert series\b/i },
  { tag: 'comedy', re: /\bstand-?up\b|\bcomedy club\b|\bcomedians?\b|\bimprov\b|\bsketch comedy\b/i },
  { tag: 'theater', re: /\btheatre\b|\btheater\b|\bplays?\b|\bmusicals?\b|\bdrama\b|\bblack[- ]box\b/i },
  { tag: 'jazz', re: /\bjazz\b/i },
  { tag: 'brewery', re: /\bbrewery\b|\bbrewing\b|\btaproom\b|\bcraft beer\b/i },
  { tag: 'casino', re: /\bcasino\b|\bgaming floor\b/i },
  { tag: 'amphitheater', re: /\bamphitheatre\b|\bamphitheater\b/i },
  { tag: 'arena', re: /\barena\b|\bstadium\b|\bballpark\b/i },
  { tag: 'church', re: /\bchurch\b|\bcongregation\b|\bchapel\b/i },
  { tag: 'college', re: /\buniversity\b|\bcollege\b|\bcampus\b/i },
  { tag: 'museum', re: /\bmuseum\b|\bgardens?\b|\bsculpture park\b/i },
  { tag: 'market', re: /\bmarket\b|\bgrocery\b/i },
  { tag: 'bar', re: /\bbar & grill\b|\blounge\b|\bpub\b|\bnightclub\b|\bnightlife\b/i },
  { tag: 'festival', re: /\bfestival\b|\bparade\b/i },
];

function parseArgs(argv) {
  const out = {
    json: DEFAULT_JSON,
    md: DEFAULT_MD,
    timeoutMs: 15000,
    gapMs: 1200,
    concurrency: 1,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--json') out.json = next();
    else if (a === '--md') out.md = next();
    else if (a === '--timeout-ms') out.timeoutMs = +next();
    else if (a === '--gap-ms') out.gapMs = +next();
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error('unknown flag: ' + a);
  }
  return out;
}

function nowEt() {
  return new Date().toLocaleString('en-US', { timeZone: ZONE, hour12: true }) + ' ET';
}

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

function registrable(host) {
  const parts = String(host || '').split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const last2 = parts.slice(-2).join('.');
  const last3 = parts.slice(-3).join('.');
  if (/\.(co|com|org|net|edu|gov|ac)\.[a-z]{2}$/i.test(host)) return last3;
  return last2;
}

function isAggregator(urlOrHost) {
  const host = urlOrHost.includes('://') ? hostOf(urlOrHost) : String(urlOrHost || '').toLowerCase().replace(/^www\./, '');
  return AGGREGATOR_HOSTS.some(agg => host === agg || host.endsWith('.' + agg));
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

let lastFetchAt = 0;
async function fetchText(url, timeoutMs, gapMs) {
  const wait = lastFetchAt + gapMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastFetchAt = Date.now();
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ac.signal,
      headers: {
        'user-agent': UA,
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.7',
        'accept-language': 'en-US,en;q=0.8',
      },
    });
    const buf = Buffer.from(await res.arrayBuffer());
    // Never keep binary image/pdf bodies around as "evidence".
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (/image\/|audio\/|video\/|application\/pdf|application\/octet-stream/.test(ctype)) {
      return { url, finalUrl: res.url || url, status: res.status, ok: res.ok, text: '', ms: Date.now() - started, error: 'non-html content-type: ' + ctype, skippedBody: true };
    }
    const text = buf.slice(0, 1_500_000).toString('utf8');
    return { url, finalUrl: res.url || url, status: res.status, ok: res.ok, text, ms: Date.now() - started, error: null };
  } catch (err) {
    const timedOut = err && (err.name === 'AbortError' || /aborted|timeout/i.test(String(err)));
    return { url, finalUrl: url, status: 0, ok: false, text: '', ms: Date.now() - started, error: timedOut ? 'timeout' : String(err && err.message || err) };
  } finally {
    clearTimeout(t);
  }
}

function loadVenues() {
  const src = fs.readFileSync(path.join(ROOT, 'venues.js'), 'utf8');
  const ctx = vm.createContext({});
  vm.runInContext(src + '\n;globalThis.__v=VENUES;', ctx);
  return ctx.__v || {};
}

function parseTownFromAddress(address) {
  const s = String(address || '').trim();
  if (!s) return '';
  const m = s.match(/,\s*([^,]+),\s*MI(?:\s+\d{5}(?:-\d{4})?)?\s*$/i);
  if (m) return m[1].trim();
  const m2 = s.match(/,\s*([^,]+),\s*Michigan(?:\s+\d{5})?\s*$/i);
  return m2 ? m2[1].trim() : '';
}

function missingFields(address) {
  const missing = [];
  if (!String(address || '').trim()) missing.push('address');
  if (!parseTownFromAddress(address)) missing.push('town');
  missing.push('website', 'tags'); // venues.js only stores an address string today
  return missing;
}

function stripTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function snippetAround(text, needle, width = 160) {
  const t = String(text || '');
  const n = String(needle || '').trim();
  if (!n) return t.slice(0, width).trim();
  const i = t.toLowerCase().indexOf(n.toLowerCase());
  if (i < 0) return t.slice(0, width).trim();
  const start = Math.max(0, i - 40);
  const end = Math.min(t.length, i + n.length + width - 40);
  return (start ? '…' : '') + t.slice(start, end).trim() + (end < t.length ? '…' : '');
}

function extractLd(html) {
  const blocks = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try { blocks.push(JSON.parse(m[1])); } catch { /* ignore broken ld+json */ }
  }
  return blocks;
}

function walk(node, acc = []) {
  if (!node) return acc;
  if (Array.isArray(node)) { for (const x of node) walk(x, acc); return acc; }
  if (typeof node === 'object') {
    acc.push(node);
    if (node['@graph']) walk(node['@graph'], acc);
  }
  return acc;
}

function formatAddress(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj.replace(/\s+/g, ' ').trim();
  const parts = [
    obj.streetAddress,
    obj.addressLocality,
    [obj.addressRegion, obj.postalCode].filter(Boolean).join(' '),
  ].filter(Boolean);
  return parts.join(', ').replace(/\s+/g, ' ').trim();
}

function extractFacts(html, pageUrl) {
  const text = stripTags(html);
  const facts = { website: '', address: '', town: '', tags: [], evidence: {} };
  const canon = (html.match(/<link[^>]+rel=["']canonical["'][^>]*>/i) || [])[0];
  const canonHref = canon && (canon.match(/href=["']([^"']+)["']/i) || [])[1];
  const ogUrl = (html.match(/<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)["']/i) || [])[1]
    || (html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:url["']/i) || [])[1];
  const origin = (() => { try { return new URL(pageUrl).origin + '/'; } catch { return pageUrl; } })();
  const siteCandidate = canonHref || ogUrl || origin;
  try {
    const u = new URL(siteCandidate, pageUrl);
    if (/^https?:$/i.test(u.protocol) && !isAggregator(u.href)) {
      facts.website = u.origin + '/';
      facts.evidence.website = canonHref
        ? `canonical: ${u.href}`
        : ogUrl ? `og:url: ${u.href}` : `official page origin: ${u.origin}`;
    }
  } catch { /* ignore */ }

  const nodes = extractLd(html).flatMap(b => walk(b));
  for (const node of nodes) {
    const addr = node.address || (node['@type'] && /PostalAddress/i.test(String(node['@type'])) ? node : null);
    if (addr && !facts.address) {
      const formatted = formatAddress(addr);
      if (formatted && /\d/.test(formatted)) {
        facts.address = formatted;
        facts.town = addr.addressLocality || parseTownFromAddress(formatted) || facts.town;
        facts.evidence.address = snippetAround(JSON.stringify(addr), addr.streetAddress || formatted, 180);
      }
    }
    if (node.addressLocality && !facts.town) facts.town = String(node.addressLocality).trim();
    if (node.url && !facts.website) {
      try {
        const u = new URL(node.url, pageUrl);
        if (/^https?:$/i.test(u.protocol) && !isAggregator(u.href)) {
          facts.website = u.origin + '/';
          facts.evidence.website = `JSON-LD url: ${u.href}`;
        }
      } catch { /* ignore */ }
    }
  }

  if (!facts.address) {
    const addrTag = (html.match(/<address[^>]*>([\s\S]*?)<\/address>/i) || [])[1];
    if (addrTag) {
      const formatted = stripTags(addrTag);
      if (/\d/.test(formatted) && /\bMI\b|Michigan/i.test(formatted)) {
        facts.address = formatted;
        facts.town = parseTownFromAddress(formatted) || facts.town;
        facts.evidence.address = snippetAround(formatted, formatted.slice(0, 40), 180);
      }
    }
  }

  if (!facts.town && facts.address) facts.town = parseTownFromAddress(facts.address);

  for (const rule of TAG_RULES) {
    if (rule.re.test(text)) {
      facts.tags.push(rule.tag);
      if (!facts.evidence.tags) facts.evidence.tags = snippetAround(text, rule.re.exec(text)[0], 160);
    }
  }
  return facts;
}

function normName(s) {
  return String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
}

function nameTokens(s) {
  const stop = new Set(['the', 'at', 'and', 'of', 'for', 'de', 'st', 'saint', 'a', 'an', 'in']);
  return normName(s).split(/\s+/).filter(w => w && !stop.has(w));
}

function acronymOf(s) {
  const words = nameTokens(s).filter(w => w.length > 1);
  if (words.length < 2) return '';
  return words.map(w => w[0]).join('');
}

function hostScore(venue, urlOrHost) {
  const host = (String(urlOrHost || '').includes('://') ? hostOf(urlOrHost) : String(urlOrHost || '')).replace(/^www\./, '');
  if (!host || isAggregator(host)) return 0;
  const tokens = nameTokens(venue);
  let score = 0;
  for (const tok of tokens) {
    if (tok.length >= 4 && host.includes(tok)) score += 3;
    else if (tok.length >= 5 && tok.endsWith('s') && host.includes(tok.slice(0, -1))) score += 2;
  }
  const ac = acronymOf(venue);
  const compact = host.replace(/\./g, '');
  if (ac.length >= 3 && (host.startsWith(ac) || compact.startsWith(ac))) score += 4;
  return score;
}

function parseEditingSites(venueNames) {
  const full = fs.readFileSync(path.join(ROOT, 'EDITING.md'), 'utf8');
  // Only the "Venues we cover" taxonomy, not later examples that mention a
  // venue as a show location (e.g. Nutcracker at DeVos linking to grballet.com).
  const startAt = full.search(/\*\*Venues we cover\*\*/);
  const endAt = startAt >= 0 ? full.indexOf('\n**', startAt + 10) : -1;
  const text = startAt >= 0 ? full.slice(startAt, endAt > startAt ? endAt : full.length) : full;
  const map = new Map();
  const urlRe = /https?:\/\/[^\s)\]>,;'"\`]+/g;
  const names = [...venueNames].sort((a, b) => b.length - a.length);
  let m;
  while ((m = urlRe.exec(text))) {
    const url = m[0].replace(/[.,;:]+$/, '');
    if (!/^https?:\/\/[a-z0-9.-]+/i.test(url)) continue;
    if (/[…]|\.\.\./.test(url)) continue;
    if (isAggregator(url)) continue;
    const before = text.slice(Math.max(0, m.index - 600), m.index);
    let best = null;
    let bestAt = -1;
    for (const name of names) {
      const i = before.toLowerCase().lastIndexOf(name.toLowerCase());
      if (i < 0) continue;
      if (i > bestAt || (i === bestAt && best && name.length > best.length)) {
        best = name;
        bestAt = i;
      }
    }
    if (!best) continue;
    if (!map.has(best)) map.set(best, []);
    map.get(best).push(url);
  }
  return map;
}

function bestOfficial(venue, urls) {
  const scored = (urls || []).filter(u => u && !isAggregator(u) && !/[…]|\.\.\./.test(u))
    .map(url => ({ url, score: hostScore(venue, url) + hostScore(aliasBase(venue), url) }))
    .sort((a, b) => b.score - a.score);
  return scored[0] || null;
}

function officialFromListings(data) {
  const perVenue = new Map();
  const add = (venue, link) => {
    if (!venue || !link || !/^https?:\/\//i.test(link) || isAggregator(link)) return;
    if (!perVenue.has(venue)) perVenue.set(venue, new Map());
    const host = registrable(hostOf(link));
    if (!host) return;
    const m = perVenue.get(venue);
    m.set(host, (m.get(host) || 0) + 1);
  };
  for (const c of data.CONCERTS || []) add(c.venue, c.link);
  for (const g of data.GAMES || []) add(g.venue, g.link);
  for (const e of data.SEASONAL || []) add(e.location || e.venue, e.link);
  const out = new Map();
  for (const [venue, hosts] of perVenue) {
    const scored = [...hosts.entries()].map(([host, n]) => ({
      host, n, score: hostScore(venue, host) + hostScore(aliasBase(venue), host),
    })).filter(x => x.score > 0).sort((a, b) => b.score - a.score || b.n - a.n);
    if (scored[0]) out.set(venue, 'https://' + scored[0].host + '/');
  }
  return out;
}

function resolveOfficialUrl(venue, editingMap, listingMap) {
  const fromEditing = bestOfficial(venue, editingMap.get(venue) || []);
  if (fromEditing) return { url: fromEditing.url, source: 'EDITING.md' };
  const base = aliasBase(venue);
  if (base !== venue) {
    const fromBase = bestOfficial(venue, editingMap.get(base) || []);
    if (fromBase) return { url: fromBase.url, source: 'EDITING.md' };
  }
  if (listingMap.has(venue)) return { url: listingMap.get(venue), source: 'listing-link' };
  if (base !== venue && listingMap.has(base)) return { url: listingMap.get(base), source: 'listing-link' };
  return null;
}

function aliasBase(name) {
  const at = /\(at ([^)]+)\)/i.exec(name || '');
  if (at) return at[1].trim();
  return String(name || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

function homepageFrom(officialUrl) {
  try {
    const u = new URL(officialUrl);
    return u.origin + '/';
  } catch {
    return officialUrl;
  }
}

function renderMarkdown(doc) {
  const lines = [];
  lines.push('# Venue enrichment queue (review only)');
  lines.push('');
  lines.push(`Generated ${doc.generatedAt}. This file is a review list. **It does not edit \`venues.js\`.**`);
  lines.push('');
  lines.push('`venues.js` today stores only a street-address string per venue. Website and tags are therefore missing for every entry. Approved items would be added later as a schema change, never automatically.');
  lines.push('');
  lines.push('Sources are limited to each venue\'s official site (from EDITING.md or first-party listing links). Bandsintown, Songkick, Yelp, ticket platforms, and other aggregators are skipped. Logos and photos are not saved.');
  lines.push('');
  lines.push(`**Counts:** venues scanned ${doc.venuesScanned} · missing at least one field ${doc.missingCount} · official sites fetched ${doc.sitesFetched} · proposals ${doc.proposals.length} · skipped ${doc.skipped.length}.`);
  lines.push('');
  lines.push('## Proposals');
  lines.push('');
  if (!doc.proposals.length) {
    lines.push('_No proposals this run._');
    lines.push('');
  } else {
    const byVenue = new Map();
    for (const p of doc.proposals) {
      if (!byVenue.has(p.venue)) byVenue.set(p.venue, []);
      byVenue.get(p.venue).push(p);
    }
    for (const [venue, items] of byVenue) {
      lines.push(`### ${venue}`);
      lines.push('');
      for (const p of items) {
        const current = p.current == null || p.current === '' ? '_none_' : '`' + String(p.current) + '`';
        const proposed = Array.isArray(p.proposed) ? p.proposed.join(', ') : p.proposed;
        lines.push(`- **${p.field}:** ${current} → \`${proposed}\``);
        lines.push(`  - Source: ${p.sourceUrl}`);
        if (p.evidence) lines.push(`  - Evidence: “${p.evidence.replace(/\n/g, ' ')}”`);
      }
      lines.push('');
    }
  }
  lines.push('## Skipped');
  lines.push('');
  if (!doc.skipped.length) {
    lines.push('_None._');
    lines.push('');
  } else {
    for (const s of doc.skipped) {
      lines.push(`- **${s.venue}:** ${s.reason}`);
    }
    lines.push('');
  }
  lines.push('Weekly cadence is time-based (Monday review queue), because there is no single event that means “the directory needs a pass.”');
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write('Usage: node scripts/enrich-venues.mjs [--md PATH] [--json PATH]\n');
    return;
  }
  const venues = loadVenues();
  const names = Object.keys(venues);
  const data = loadData();
  const editingMap = parseEditingSites(names);
  const listingMap = officialFromListings(data);

  const proposals = [];
  const skipped = [];
  const fetchedByUrl = new Map();
  let sitesFetched = 0;
  let missingCount = 0;

  for (const name of names) {
    const address = venues[name];
    const missing = missingFields(address);
    if (!missing.length) continue;
    missingCount++;
    const official = resolveOfficialUrl(name, editingMap, listingMap);
    if (!official) {
      skipped.push({ venue: name, reason: 'no official site in EDITING.md or first-party listing links' });
      continue;
    }
    if (isAggregator(official.url)) {
      skipped.push({ venue: name, reason: `resolved URL was an aggregator or ticket platform (${hostOf(official.url)})` });
      continue;
    }
    const fetchUrl = official.url;
    let page = fetchedByUrl.get(fetchUrl);
    if (!page) {
      page = await fetchText(fetchUrl, args.timeoutMs, args.gapMs);
      fetchedByUrl.set(fetchUrl, page);
      sitesFetched++;
      // If a deep calendar path 404s, try the homepage once.
      if (!page.ok && homepageFrom(fetchUrl) !== fetchUrl) {
        const home = await fetchText(homepageFrom(fetchUrl), args.timeoutMs, args.gapMs);
        fetchedByUrl.set(fetchUrl, home);
        page = home;
      }
    }
    if (!page.ok || !page.text) {
      skipped.push({ venue: name, reason: `official site not readable (${page.error || 'HTTP ' + page.status}) at ${page.finalUrl || fetchUrl}` });
      continue;
    }
    if (isAggregator(page.finalUrl)) {
      skipped.push({ venue: name, reason: `official URL redirected to an aggregator (${hostOf(page.finalUrl)})` });
      continue;
    }
    const facts = extractFacts(page.text, page.finalUrl || fetchUrl);
    const sourceUrl = page.finalUrl || fetchUrl;

    if (missing.includes('address') && facts.address) {
      proposals.push({
        venue: name,
        field: 'address',
        current: address || null,
        proposed: facts.address,
        sourceUrl,
        evidence: facts.evidence.address || '',
        officialSource: official.source,
        status: 'pending',
      });
    }
    if (missing.includes('town') && facts.town) {
      proposals.push({
        venue: name,
        field: 'town',
        current: parseTownFromAddress(address) || null,
        proposed: facts.town,
        sourceUrl,
        evidence: facts.evidence.address || facts.town,
        officialSource: official.source,
        status: 'pending',
      });
    }
    if (missing.includes('website') && facts.website) {
      proposals.push({
        venue: name,
        field: 'website',
        current: null,
        proposed: facts.website,
        sourceUrl,
        evidence: facts.evidence.website || facts.website,
        officialSource: official.source,
        status: 'pending',
      });
    } else if (missing.includes('website') && !facts.website) {
      // Still propose the official origin we already trust, with the fetch as evidence.
      const home = homepageFrom(sourceUrl);
      if (!isAggregator(home)) {
        proposals.push({
          venue: name,
          field: 'website',
          current: null,
          proposed: home,
          sourceUrl,
          evidence: `Fetched official page (${official.source}): ${sourceUrl}`,
          officialSource: official.source,
          status: 'pending',
        });
      }
    }
    if (missing.includes('tags') && facts.tags.length) {
      proposals.push({
        venue: name,
        field: 'tags',
        current: null,
        proposed: facts.tags,
        sourceUrl,
        evidence: facts.evidence.tags || facts.tags.join(', '),
        officialSource: official.source,
        status: 'pending',
      });
    }
  }

  const commit = (() => {
    try {
      return fs.readFileSync(path.join(ROOT, '.git', 'HEAD'), 'utf8').trim();
    } catch { return ''; }
  })();

  const doc = {
    generatedAt: nowEt(),
    zone: ZONE,
    neverEditsVenuesJs: true,
    venuesScanned: names.length,
    missingCount,
    sitesFetched,
    proposals,
    skipped,
    ua: UA,
    timeoutMs: args.timeoutMs,
    gapMs: args.gapMs,
  };

  fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true });
  fs.writeFileSync(args.json, JSON.stringify(doc, null, 2));
  const md = renderMarkdown(doc);
  fs.mkdirSync(path.dirname(path.resolve(args.md)), { recursive: true });
  fs.writeFileSync(args.md, md);
  process.stdout.write(md);
  console.error(`done: scanned=${names.length} missing=${missingCount} fetched=${sitesFetched} proposals=${proposals.length} skipped=${skipped.length}`);
  console.error('wrote', args.json);
  console.error('wrote', args.md);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
