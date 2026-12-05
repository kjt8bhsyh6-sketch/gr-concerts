// eventLd offers: url from the listing link; price only when already on the listing.
// Run: node scripts/test-event-ld.js
const test = require('node:test');
const assert = require('node:assert/strict');
const ics = require('../ics.js');

const base = { artist: 'Test Band', venue: 'The Intersection', date: '2026-12-20', time: '8:00 PM', genre: 'Rock', link: 'https://example.com/tickets' };

test('offers.url comes from the listing link, with no invented price', () => {
  const offers = ics.eventLd(base, '').offers;
  assert.equal(offers['@type'], 'Offer');
  assert.equal(offers.url, 'https://example.com/tickets');
  assert.equal('price' in offers, false);
  assert.equal('priceCurrency' in offers, false);
  assert.equal('availability' in offers, false);
});

test('price and priceCurrency are included only from a structured price', () => {
  const offers = ics.eventLd({ ...base, price: 25 }, '').offers;
  assert.equal(offers.url, 'https://example.com/tickets');
  assert.equal(offers.price, 25);
  assert.equal(offers.priceCurrency, 'USD');
  assert.equal('availability' in offers, false);
});

test('free:true is price 0; prose in the title is not a price', () => {
  const free = ics.eventLd({ ...base, free: true }, '').offers;
  assert.equal(free.price, 0);
  assert.equal(free.priceCurrency, 'USD');
  const prose = ics.eventLd({ ...base, artist: 'Jam (free, 21+)' }, '').offers;
  assert.equal('price' in prose, false);
});

test('offers is omitted when there is no ticket/event URL and no price', () => {
  const { link, ...noLink } = base;
  const ld = ics.eventLd(noLink, '');
  assert.equal('offers' in ld, false);
});

test('invalid price strings are not invented into offers.price', () => {
  const offers = ics.eventLd({ ...base, price: 'from $20' }, '').offers;
  assert.equal(offers.url, 'https://example.com/tickets');
  assert.equal('price' in offers, false);
});
