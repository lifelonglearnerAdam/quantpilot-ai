# Professional data connectors

QuantPilot exposes connector readiness through `GET /api/market-research/data-coverage`.
The response never contains API key values. A configured key is not enough to make a feed
signal-ready: schema, entitlement, timestamp, latency, and historical replay checks must pass first.

| Feed | Server configuration | Current behavior |
|---|---|---|
| Databento Level-2 / trades | `DATABENTO_API_KEY` | Shows `license_required` until configured, then `configured`; not signal-ready until adapter acceptance tests pass. |
| Finnhub transcripts / licensed news | `FINNHUB_API_KEY` | Same fail-closed behavior; no paywall bypass or unlicensed full-text storage. |
| Copernicus earth observation | `COPERNICUS_CLIENT_ID`, `COPERNICUS_CLIENT_SECRET` | Requires both values; imagery must be versioned and time-aligned before research use. |
| MarineTraffic AIS | `MARINETRAFFIC_API_KEY` | Requires a commercial API entitlement; website map scraping is not supported. |

Public source catalog entries include SEC EDGAR, NASA/NOAA/USGS, and FINRA aggregate data.
They are marked `public_source`, which means they can be inspected and cited. It does not mean
that every dataset is already normalized into a factor.

Broker or institution-private order flow remains `private_unavailable`. It can only be changed
after a contracted broker supplies a documented API and explicitly authorizes the intended use.
