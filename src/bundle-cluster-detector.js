/**
 * Bundle cluster detector — spots coordinated snipes.
 *
 * Pattern: N wallets execute their first buy within the same 1-2 slots after
 * mint creation, often funded from a common source ~1 minute earlier.
 * Common rug indicator.
 */

async function rpc(rpcUrl, method, params, timeoutMs = 5000) {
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
 * @param {string} mint
 * @param {string} rpcUrl
 * @param {object} opts
 * @param {number} opts.minSize — min wallets in same window to flag (default 4)
 * @param {number} opts.windowMs — slot window (default 2000ms ≈ 5 slots)
 * @returns {Promise<BundleResult>}
 */
export async function detectBundleCluster(mint, rpcUrl, opts = {}) {
  const { minSize = 4, windowMs = 2000 } = opts;

  // Pull first 100 sigs touching the mint (oldest first)
  const sigs = await rpc(rpcUrl, 'getSignaturesForAddress', [
    mint, { limit: 100 },
  ]);

  if (!sigs || sigs.length < minSize) {
    return { detected: false, bundleSize: 0, wallets: [] };
  }

  // Sort oldest → newest by blockTime
  const sorted = sigs
    .filter((s) => s.blockTime)
    .sort((a, b) => a.blockTime - b.blockTime);

  // Find earliest cluster of >= minSize signatures within windowMs
  let bestCluster = [];
  for (let i = 0; i < sorted.length; i++) {
    const cluster = [sorted[i]];
    for (let j = i + 1; j < sorted.length; j++) {
      if ((sorted[j].blockTime - sorted[i].blockTime) * 1000 <= windowMs) {
        cluster.push(sorted[j]);
      } else break;
    }
    if (cluster.length > bestCluster.length) bestCluster = cluster;
    if (bestCluster.length >= minSize * 2) break; // shortcut
  }

  if (bestCluster.length < minSize) {
    return { detected: false, bundleSize: bestCluster.length, wallets: [] };
  }

  // Resolve fee payers for each tx in the cluster
  const txs = await Promise.all(bestCluster.map((s) =>
    rpc(rpcUrl, 'getTransaction', [s.signature, {
      maxSupportedTransactionVersion: 0,
      encoding: 'jsonParsed',
    }]).catch(() => null),
  ));

  const wallets = [];
  for (const tx of txs) {
    const fee = tx?.transaction?.message?.accountKeys?.[0]?.pubkey;
    if (fee && !wallets.includes(fee)) wallets.push(fee);
  }

  return {
    detected: wallets.length >= minSize,
    bundleSize: wallets.length,
    firstSlot: bestCluster[0].slot,
    lastSlot: bestCluster[bestCluster.length - 1].slot,
    wallets,
  };
}
