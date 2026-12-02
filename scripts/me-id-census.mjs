#!/usr/bin/env node
// Read-only census of every ME ID on the chain: how many exist, and how many are active.
//
// Why: the README says the kill switch can't be shown on testnet because suspending an ME ID
// takes the global DAO or the KYC issuer, and that every testnet ME ID is active. That second
// half is a claim about the chain, so it is measured here and recorded, not asserted.
//
//   node scripts/me-id-census.mjs            # print
//   node scripts/me-id-census.mjs --record   # also write runs/testnet-me-id-census-<date>.json
import { writeFileSync } from "node:fs";

const REST = process.env.ME_REST ?? "https://beta-hub-1317.explorer-testnet.me";

async function get(url, tries = 5) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (i + 1 >= tries) throw e;
      await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
    }
  }
}

const infos = [];
let key = "";
let total = null;
do {
  const q = new URLSearchParams({ "pagination.limit": "200", "pagination.count_total": "true" });
  if (key) q.set("pagination.key", key);
  const page = await get(`${REST}/metaearth/did/did_infos?${q}`);
  infos.push(...page.infos);
  total ??= Number(page.pagination?.total ?? NaN);
  key = page.pagination?.next_key ?? "";
} while (key);

const count = (f) => infos.reduce((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {});
const latest = await get(`${REST}/cosmos/base/tendermint/v1beta1/blocks/latest`);
const out = {
  chain_id: latest.block.header.chain_id,
  height: Number(latest.block.header.height),
  time: latest.block.header.time,
  source: `${REST}/metaearth/did/did_infos`,
  me_ids: infos.length,
  reported_total: total,
  by_status: count((x) => x.status),
  by_kyc_level: count((x) => x.kycLevel),
  not_active: infos.filter((x) => x.status !== "DID_STATUS_ACTIVE").map((x) => ({ did: x.did, status: x.status })),
};
if (out.me_ids !== out.reported_total) {
  console.error(`paged ${out.me_ids} ME IDs but the chain reports ${out.reported_total}: not a full census`);
  process.exit(1);
}
console.log(JSON.stringify(out, null, 1));
if (process.argv.includes("--record")) {
  const f = `runs/testnet-me-id-census-${out.time.slice(0, 10)}.json`;
  writeFileSync(f, JSON.stringify(out, null, 1) + "\n");
  console.error(`wrote ${f}`);
}
