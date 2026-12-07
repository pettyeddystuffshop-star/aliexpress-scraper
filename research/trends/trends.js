// Weekly Google Trends collector for the Research Hub (Set-up Guide, Step 3).
// Usage:  SHEET_ID=<id> GOOGLE_APPLICATION_CREDENTIALS=service-account.json node trends.js
//         node trends.js --dry-run     (prints rows, writes nothing)
const googleTrends = require('google-trends-api');
const { google } = require('googleapis');
const KEYWORDS = require('./keywords.json');

const DRY_RUN = process.argv.includes('--dry-run');
const PAUSE_MS = 6000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const avg = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const DAY = 864e5;

// Trends is unofficial and rate-limited: retry with growing pauses.
async function series(keyword, days) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const raw = await googleTrends.interestOverTime({
        keyword, geo: 'US', startTime: new Date(Date.now() - days * DAY) });
      const pts = JSON.parse(raw).default.timelineData.filter(p => !p.isPartial);
      if (!pts.length) throw new Error('empty series');
      return pts.map(p => p.value[0]);
    } catch (e) {
      if (attempt === 4) throw e;
      await sleep(attempt * 30000);
    }
  }
}

// Rough signal only (low-volume terms are noisy): years since demand became established: the first week the 26-week rolling
// median reached half its 5-year high. A median ignores short spikes, so a
// one-off surge does not make an old product look new.
function trendAge(fiveYear) {
  const med = a => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
  const roll = [];
  for (let i = 25; i < fiveYear.length; i++) roll.push(med(fiveYear.slice(i - 25, i + 1)));
  const top = Math.max(...roll);
  if (!top) return 'too little data';
  const first = roll.findIndex(v => v >= top / 2) + 25;
  const years = (fiveYear.length - first) / (fiveYear.length / 5);
  return years >= 4.4 ? '4.5y+' : `${years.toFixed(1)}y`;
}

(async () => {
  const pulledAt = new Date().toISOString().slice(0, 10);
  const rows = [];
  const failures = [];
  for (const [subCollection, words] of Object.entries(KEYWORDS)) {
    for (const keyword of words) {
      try {
        const pts = await series(keyword, 365);        // weekly points, 12 months
        await sleep(PAUSE_MS);
        const five = await series(keyword, 5 * 365);   // weekly points, 5 years
        const last4 = avg(pts.slice(-4)), prior4 = avg(pts.slice(-8, -4));
        const q = pts.slice(-13);                       // about 90 days
        rows.push([keyword, subCollection, pulledAt, Number(avg(pts).toFixed(1)),
          prior4 ? Number((last4 / prior4).toFixed(2)) : '',
          Number((q[q.length - 1] - q[0]).toFixed(1)), trendAge(five)]);
      } catch (e) {
        failures.push(`${keyword}: ${e.message || e}`);
      }
      await sleep(PAUSE_MS);
    }
  }

  console.table(rows.map(r => ({ keyword: r[0], sub: r[1], avg_12m: r[3],
    last30_vs_prior30: r[4], slope_90d: r[5], trend_age: r[6] })));
  if (failures.length) console.error('Failed keywords:\n' + failures.join('\n'));

  if (!DRY_RUN && rows.length) {
    if (!process.env.SHEET_ID) throw new Error('SHEET_ID is not set');
    const auth = new google.auth.GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
    const sheets = google.sheets({ version: 'v4', auth });
    await sheets.spreadsheets.values.append({
      spreadsheetId: process.env.SHEET_ID, range: 'Trends!A1',
      valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS',
      requestBody: { values: rows } });
    console.log(`Appended ${rows.length} rows to Trends.`);
  }
  // Fail the run if more than a quarter of keywords failed, so it shows red in Actions.
  const total = Object.values(KEYWORDS).flat().length;
  if (failures.length > total / 4) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
