# Research hub integration

`aliexpress-omkar.js` is the AliExpress discovery feed (Set-up Guide, Step 4b). It searches each pet sub-collection on the omkarcloud AliExpress Scraper API, keeps relevant products rated 4.4+, picks the best US shipping option and appends rows to the `AliExpress` tab of the Research Hub sheet.

## Rules it applies

- US warehouse (`ship_from` = United States) is preferred and ranked first.
- Shipping must cost under $10. Free is preferred, but the API's `free_shipping` filter is not used because it is unreliable.
- Delivery over 8 days, new-shopper prices, and missing store ratings are flagged `UNVERIFIED`. Confirm the regular price and shipping on the product page before the 3x margin check.
- A 500 error is retried once.

## Run

```
RAPIDAPI_KEY=<key> node integration/aliexpress-omkar.js --dry-run
RAPIDAPI_KEY=<key> SHEET_ID=<id> node integration/aliexpress-omkar.js
```

Sheet mode needs Node 18+, `npm install googleapis` and `service-account.json`. In GitHub Actions, store `RAPIDAPI_KEY`, `SHEET_ID` and the service account JSON as repository secrets. `PER_KEYWORD` (default 3) sets how many products are checked per keyword: 8 searches + 24 product calls = 32 calls per run, about 960 a month if run daily.
