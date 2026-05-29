/**
 * Holder concentration stats — top-N holder analysis with PumpFun PDA exclusion.
 *
 * Without excluding the PumpFun bonding-curve PDA, every fresh mint shows
 * 99% concentrated in one wallet (the BC itself), which is meaningless noise.
 * This module strips that and reports real human-holder concentration.
 */

const PUMPFUN_PROGRAM = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';

async function rpc(rpcUrl, method, params, timeoutMs = 4000) {
  const r = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await r.json();
  if (data.error) throw new Error(`RPC ${method}: ${JSON.stringify(data.error)}`);
  return data.result;
}

/**
 * Compute holder concentration for a token.
 *
 * @param {string} mint
 * @param {string} rpcUrl
 * @param {object} opts
 * @param {boolean} opts.excludePumpFunPda — skip the BC PDA from the top1 calc
 * @returns {Promise<HolderStats|null>}
 */
export async function holderStats(mint, rpcUrl, opts = {}) {
  const { excludePumpFunPda = true } = opts;

  const [largest, supply] = await Promise.all([
    rpc(rpcUrl, 'getTokenLargestAccounts', [mint]),
    rpc(rpcUrl, 'getTokenSupply', [mint]),
  ]);

  const supplyUi = supply?.value?.uiAmount;
  const accounts = largest?.value || [];
  if (!supplyUi || !accounts.length) return null;

  let filtered = accounts;
  if (excludePumpFunPda) {
    // Resolve owners for top 5 to find/exclude the BC PDA owner
    const topAddrs = accounts.slice(0, 5).map((a) => a.address);
    const owners = await Promise.all(topAddrs.map((addr) =>
      rpc(rpcUrl, 'getAccountInfo', [addr, { encoding: 'jsonParsed' }])
        .then((r) => r?.value?.data?.parsed?.info?.owner)
        .catch(() => null),
    ));
    filtered = accounts.filter((acct, i) => {
      if (i >= 5) return true;
      return owners[i] !== PUMPFUN_PROGRAM;
    });
  }

  if (!filtered.length) return null;
  const top1 = filtered[0];
  const top1Pct = (parseFloat(top1.uiAmount || 0) / supplyUi) * 100;
  const top10Pct = filtered.slice(0, 10).reduce(
    (sum, h) => sum + (parseFloat(h.uiAmount || 0) / supplyUi) * 100, 0);

  return {
    top1_pct: round(top1Pct, 2),
    top1_address: top1.address,
    top10_pct: round(top10Pct, 2),
    holder_count_top: filtered.length,
  };
}

function round(v, d = 2) {
  return Math.round(v * Math.pow(10, d)) / Math.pow(10, d);
}
