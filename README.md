# GMV Returns & Fraud Operations MCP

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-gmvdotdev-returns-fraud-ops-mcp-fc78b0c2/badge.svg)](https://www.tensorblock.co/mcp/servers/github-gmvdotdev-returns-fraud-ops-mcp-fc78b0c2)

Six deterministic, read-only tools for Shopify and Shopify Plus teams. Model return costs, compare exchange incentives, generate merchant-supplied policy markup, prioritize manual reviews and estimate support savings.

[GMV tool page](https://gmv.dev/tools/gmv-returns-fraud-ops-mcp) · [Source](https://github.com/gmvdotdev/returns-fraud-ops-mcp) · [Chargeback Dispute MCP](https://gmv.dev/tools/gmv-chargeback-dispute-mcp)

- Registry ID `dev.gmv/returns-fraud-ops-mcp`
- npm package `@gmvdotdev/returns-fraud-ops-mcp`, binary `gmv-returns-fraud-ops-mcp`, version `1.0.0`
- MIT, Node.js 20+, ESM, stdio. The server reads arguments from the client, calculates locally and returns JSON. No store access, credentials, telemetry, external lookups or write actions.

Use the WISMO estimate with `wismo-returns-support-playbook` to scope a self-service trial. Keep any dispute evidence review separate from anomaly screening. A signal alone cannot establish intent.

## Run from a local checkout

From the package directory, install locked dependencies once. For an air-gapped installation, provision the npm cache first and add `--offline` to `npm ci`. Use absolute paths to the installed entry point in clients so startup never depends on a package download.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node bin/returns-fraud-ops-mcp.mjs --version
node bin/returns-fraud-ops-mcp.mjs --help
node bin/returns-fraud-ops-mcp.mjs
```

The last command waits for MCP requests on stdin. Replace `/absolute/path` below with the package directory.

### Claude Code

```sh
claude mcp add --transport stdio gmv-returns-fraud-ops-mcp -- node /absolute/path/bin/returns-fraud-ops-mcp.mjs
```

### Cursor, Claude Desktop and Windsurf

Merge this server entry into `.cursor/mcp.json`, `claude_desktop_config.json` or Windsurf's `mcp_config.json`. If the desktop app cannot locate Node, use its absolute executable path.

```json
{
  "mcpServers": {
    "gmv-returns-fraud-ops-mcp": {
      "command": "node",
      "args": ["/absolute/path/bin/returns-fraud-ops-mcp.mjs"]
    }
  }
}
```

### Codex

```sh
codex mcp add gmv-returns-fraud-ops-mcp -- node /absolute/path/bin/returns-fraud-ops-mcp.mjs
```

### VS Code

Use `.vscode/mcp.json`.

```json
{
  "servers": {
    "gmv-returns-fraud-ops-mcp": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/bin/returns-fraud-ops-mcp.mjs"]
    }
  }
}
```

### Docker

The image runs as `node`. For a fully offline build, pre-cache the pinned Node 22 Alpine base and place a local `.npm-cache.tar` containing the locked npm cache blobs (paths beginning `_cacache/content-v2/`) in the package directory. The build mounts this archive temporarily for offline `npm ci`. Without the archive, the build needs npm registry access. Runtime requires only stdio.

```sh
docker build -t gmv-returns-fraud-ops-mcp:1.0.0 .
docker run --rm -i --network=none gmv-returns-fraud-ops-mcp:1.0.0
```

## Tool contracts

Each result includes JSON text in `content` and the equivalent object in `structuredContent`. Invalid arguments return `isError: true` with `error.code` and `error.message`. Unknown fields are rejected. All tools declare read-only, non-destructive, idempotent and closed-world annotations.

Use one currency per calculation. Monetary inputs are **major units** with up to 12 whole digits and two decimals. Percentages are 0–100 with up to two decimals. Numbers and plain decimal strings are accepted. Counts are integers. Cost models use BigInt cents and basis points, round transaction fees and offer amounts to cents, and round expected values at each reporting boundary, with ties away from zero. Annual projections use unrounded monthly expectations. Unsafe JSON integer results fail explicitly.

### `calculate_bracketing_return_margin`

```json
{
  "orderValue": 100, "cogs": 40, "outboundShipping": 5, "processingFeePct": 3,
  "returnRatePct": 25, "bracketingSharePct": 50, "returnLabelCost": 6,
  "restockLabor": 2, "writeOffPct": 10, "monthlyOrders": 1000
}
```

The example leaves 3,375 cents per gross order after 1,825 cents of expected return drag. Each modeled return refunds the gross order, recovers sellable COGS, and consumes one reverse label. A bracketed order requires inspection of two sizes instead of one. Outbound shipping and card charges stay sunk. Use a representative refundable basket for partial-return cohorts. Breakeven is the initial contribution divided by loss per return, or `null` without a unique crossing in 0–100%. The recoverable EBITDA scenario cuts return incidence by **20% relative** at fixed sales and overhead. It excludes intervention costs.

### `calculate_exchange_vs_refund_ltv`

Supply `itemPrice`, replacement `cogs`, `exchangeShipping`, `retainedRepeatLtv`, `refundedRepeatLtv`, `exchangeAdoptionPct` and either `bonusCredit` (10 for a ten-unit bonus) or `bonusPct` (10 for 10%). Repeat LTV is incremental 12-month contribution excluding this order. Shared return costs cancel. The model values redeemed credit at face value.

Per-conversion advantage equals avoided refund less replacement, shipping and bonus, plus the repeat contribution difference. Adoption scales the per-return result. `breakevenBonusCreditCents` leaves zero advantage. `maxBonusCreditCents` preserves at least one cent when possible. If the exchange cannot earn a positive amount even at zero bonus, the cap is zero and the recommendation is `prefer_refund`.

### `generate_merchant_return_policy_jsonld`

Supply `applicableCountries` (uppercase ISO 3166-1 alpha-2 codes), an absolute HTTPS `policyUrl` and a `returnPolicyCategory`. Use `MerchantReturnFiniteReturnWindow` with `returnWindowDays` (1–3,650), `MerchantReturnUnlimitedWindow` without days, or `MerchantReturnNotPermitted` without days, methods or fees.

Optional `returnMethod` accepts one or more of `ReturnByMail`, `ReturnInStore` and `ReturnAtKiosk`. Optional `returnFees` accepts `FreeReturn`, `ReturnFeesCustomerResponsibility` or `ReturnShippingFees`. Only the last takes a positive `returnShippingFeesAmount`. Fixed charges including `restockingFeeAmount` require a supported uppercase ISO 4217 merchant currency in `currency`. The offline code lists are bundled with this release.

Use `jsonLd` as a policy object or place `script` once in the appropriate Shopify theme template. Check the published terms and Merchant Center settings first. The tool cannot verify the linked page, publish changes or guarantee eligibility.

### `score_serial_returner_anomalies`

Pass `csv` as UTF-8 text, `returnWindowDays` and a positive `highValueThreshold`. Use one row per unique order, including orders without returns. Supply a blank return date exactly when zero items returned. Dates use YYYY-MM-DD.

```csv
customer_id,order_id,order_date,return_date,items_ordered,items_returned,order_amount,return_reason,condition
a,1,2026-02-01,2026-03-01,2,1,120.00,"size, fit",worn
a,2,2026-02-10,,1,0,59.00,,
```

The RFC 4180 reader supports quoted commas, escaped quotes and multiline fields up to 5 MiB and 10,000 data records. Error numbers include the header as record one. Aliases follow first appearance within this file. Avoid real names, contact details and confidential notes, since the calling client may retain inputs.

- A return on at least 60% of three or more orders triggers a frequency signal.
- Two returns in the final three days through the supplied deadline, measured from order date, trigger a timing signal. Verify actual delivery dates manually.
- Two `worn`, `damaged` or `empty_box` observations trigger an inspection signal. Two partial returns with size, fit or bracketing language trigger a sizing signal.
- A single return meeting the threshold triggers value review. Exposure allocates order value evenly across items and rounds each returned portion to cents. Cohort exposure includes all tiers and does not measure proven loss.

Zero, one and multiple distinct signals map to `low`, `elevated` and `high`. Use the recommended controls for human review. Never use the score alone to deny refunds or accuse a customer.

### `model_restocking_fee_matrix`

Supply `orderValue`, `cogs`, `outboundShipping`, `returnRatePct`, `returnLabelCost`, `restockLabor`, `restockingFeePct`, `conversionLossPct`, `returnDeterrencePct`, `exchangeAdoptionPct` and `exchangeShipping`.

The comparison holds traffic fixed at 1,000 baseline orders. Free returns absorb label and labor. Paid refunds deduct either the actual label or a percentage of the order. Only the hybrid offers exchanges, which retain the sale and cost replacement shipping. Returned stock is fully recoverable. Conversion loss and return deterrence are relative reductions weighted by the share subject to positive fees. The highest retained contribution wins, with ties going to the first listed scenario. Calibrate sensitivities with your own data.

### `estimate_wismo_deflection_roi`

Supply `monthlyOrders`, `wismoTicketRatePct`, `returnInquiryRatePct`, `agentCostPerTicket`, `deflectionRatePct` and `monthlyPortalCost`. Optional `minutesPerTicket` defaults to six. Count distinct tracking and return inquiries to avoid double counting. Labor savings are the value of deflected work. Net ROI divides savings after monthly cost by that cost, or returns `null` for zero spend. Payback measures one monthly fee at a 30-day savings pace, with zero days for a free portal and `null` for positive spend with no savings.

## Verification

Run `npm test` in this package. [Evaluation cases](eval/cases.json) include complete synthetic inputs for every tool. From the GMV monorepo root, run `node scripts/qa-mcp.mjs --dir mcp-servers/returns-fraud-ops-mcp` to regenerate the [stdio proof](eval/mcp-proof.json). The harness builds and checks a temporary container with networking disabled.

[MIT license](LICENSE)
