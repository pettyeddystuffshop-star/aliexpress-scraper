// AliExpress discovery feed for the pet product research hub.
// Searches each sub-collection keyword on the omkarcloud AliExpress Scraper API (RapidAPI),
// keeps relevant products rated 4.4+, picks the best US shipping option and appends rows
// to the "AliExpress" tab of the Research Hub Google Sheet.
//
// Rules (from the Master Blueprint):
//   - US warehouse (ship_from = United States) preferred; ranked first.
//   - Shipping must cost under $10 (free preferred). The API's free_shipping filter is NOT used.
//   - Delivery gate is 5-8 days; rows outside it are kept but flagged.
//   - New-shopper prices and missing fields are flagged UNVERIFIED. Confirm on the product page.
//
// Usage:
//   RAPIDAPI_KEY=<key> node integration/aliexpress-omkar.js --dry-run      (prints rows, no sheet)
//   RAPIDAPI_KEY=<key> SHEET_ID=<id> node integration/aliexpress-omkar.js  (appends to the sheet)
// Needs Node 18+. Sheet mode also needs `npm install googleapis` and service-account.json.

const HOST = 'aliexpress-scraper-api1.p.rapidapi.com';
const KEY = process.env.RAPIDAPI_KEY;
const DRY_RUN = process.argv.includes('--dry-run');
const PER_KEYWORD = Number(process.env.PER_KEYWORD || 3); // products checked per keyword
const MAX_SHIPPING = 10; // USD, exclusive
const MIN_RATING = 4.4;
const MAX_DAYS = 8;

// Sub-collection -> search keyword and a title pattern that must match.
// The most-orders sort can rank off-topic items first (a fountain in a feeder search).
const KEYWORDS = [
  ['Smart Litter Boxes', 'smart cat litter box', /litter/i],
  ['Cat Trees', 'cat tree', /cat tree|tower|condo/i],
  ['Dog Beds', 'orthopedic dog bed', /bed/i],
  ['GPS Tracking Devices', 'pet gps tracker', /gps|tracker/i],
  ['Grooming Tools', 'pet grooming kit', /groom|clipper|trimmer|brush|scissor/i],
  ['Smart Feeders', 'automatic pet feeder', /feeder/i, /fountain|water/i],
  ['Smart Fountains', 'pet water fountain', /fountain/i],
  ['Interactive Toys', 'interactive cat toy', /toy|wand/i],
];

if (!KEY) {
  console.error('Set RAPIDAPI_KEY first.');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One retry on 5xx or a network error: the API returns an occasional 500 that clears on retry.
async function call(path, params) {
  const url = `https://${HOST}/${path}?${new URLSearchParams({ country_code: 'US', ...params })}`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'x-rapidapi-key': KEY, 'x-rapidapi-host': HOST } });
      if (r.ok) return r.json();
      if (r.status < 500 || attempt === 2) throw new Error(`${path} ${r.status}`);
    } catch (e) {
      if (attempt === 2) throw e;
    }
    await sleep(3000);
  }
}

// Best option: under $10 with delivery days listed, US warehouse first, then fastest.
function pickShipping(options = []) {
  const valid = options
    .map((o) => ({ ...o, cost: o.is_free ? 0 : o.price }))
    .filter((o) => o.cost != null && o.cost < MAX_SHIPPING && o.max_delivery_days != null);
  valid.sort(
    (a, b) =>
      (b.ship_from === 'United States') - (a.ship_from === 'United States') ||
      a.max_delivery_days - b.max_delivery_days ||
      a.cost - b.cost
  );
  return valid[0] || null;
}

function toRow(collection, p) {
  const ship = pickShipping(p.shipping?.options);
  const flags = [];
  if (p.pricing?.is_new_shopper_price) flags.push('NEW-SHOPPER PRICE');
  if (!ship) flags.push('NO SHIPPING UNDER $10 WITH DAYS');
  if (ship && ship.max_delivery_days > MAX_DAYS) flags.push(`DELIVERY ${ship.max_delivery_days}D > ${MAX_DAYS}`);
  if (p.store?.positive_rate_percent == null) flags.push('NO STORE RATING');
  const status = flags.length ? `UNVERIFIED: ${flags.join('; ')}` : 'OK';
  return [
    collection,
    p.title,
    `https://www.aliexpress.us/item/${p.id}.html`,
    p.pricing?.sale_price ?? '',
    p.pricing?.original_price ?? '',
    ship ? ship.cost : '',
    ship ? ship.ship_from : '',
    ship ? `${ship.min_delivery_days}-${ship.max_delivery_days}` : '',
    p.rating ?? '',
    p.orders_count ?? '',
    p.store?.positive_rate_percent ?? '',
    status,
    new Date().toISOString(),
  ];
}

const HEADER = [
  'Sub-collection', 'Title', 'Link', 'Sale price (USD)', 'Original price (USD)', 'Shipping (USD)',
  'Ships from', 'Delivery days', 'Rating', 'Orders', 'Store positive %', 'Status', 'Collected at',
];

async function collect() {
  const rows = [];
  for (const [collection, query, mustMatch, mustNotMatch] of KEYWORDS) {
    const search = await call('search', { query, sort_by: 'most_orders', four_star_and_up: 'true' });
    // four_star_and_up is not strict, so the rating floor is applied here too.
    const picks = (search.results || [])
      .filter((r) => mustMatch.test(r.title) && !(mustNotMatch && mustNotMatch.test(r.title)))
      .filter((r) => (r.rating || 0) >= MIN_RATING)
      .slice(0, PER_KEYWORD);
    for (const hit of picks) {
      try {
        rows.push(toRow(collection, await call('product', { product: hit.id })));
      } catch (e) {
        console.error(`skip ${hit.id}: ${e.message}`);
      }
    }
  }
  // US warehouse rows first within each sub-collection.
  rows.sort((a, b) => a[0].localeCompare(b[0]) || (b[6] === 'United States') - (a[6] === 'United States'));
  return rows;
}

(async () => {
  const rows = await collect();
  if (DRY_RUN) {
    console.log([HEADER, ...rows].map((r) => r.map((c) => JSON.stringify(c)).join(',')).join('\n'));
    return;
  }
  const { google } = require('googleapis');
  const auth = new google.auth.GoogleAuth({
    keyFile: 'service-account.json',
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const sheets = google.sheets({ version: 'v4', auth });
  await sheets.spreadsheets.values.append({
    spreadsheetId: process.env.SHEET_ID,
    range: 'AliExpress!A1',
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: rows },
  });
  console.log(`Appended ${rows.length} rows.`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
