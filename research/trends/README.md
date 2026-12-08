# Research Hub: weekly Google Trends collector

Pulls 12-month and 5-year US search interest for the keywords in `keywords.json`
(two per sub-collection) and appends one row per keyword to the **Trends** tab of
the Google Sheet "Research Hub – Pet Catalog".

Columns: keyword, sub_collection, pulled_at, avg_12m, last30_vs_prior30 (last 4
complete weeks vs the 4 before), slope_90d (change over the last 13 weeks),
trend_age (rough: years since demand became established).

- Test without writing: `npm ci && node trends.js --dry-run`
- Runs every Monday from `.github/workflows/trends.yml`, or by hand from the Actions tab.
- Needs two repository secrets: `SHEET_ID` and `GCP_SA_KEY` (the whole service
  account JSON). Never commit the key file.
- To change keywords, edit `keywords.json`.
