/**
 * PumpFun bonding curve PDA reader.
 *
 * Reads the on-chain bonding curve state for a given mint via 1 Helius RPC call,
 * decodes the 89-byte account, and derives mcap/price/progress.
 *
 * @example
 *   import { readBondingCurve } from 'onchain-agent-toolkit';
 *   const state = await readBondingCurve(mint, HELIUS_RPC, { solPriceUsd: 220 });
 */

import { PublicKey } from '@solana/web3.js';

const PUMPFUN_PROGRAM = new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P');

const INITIAL_VSOL_LAMPORTS = 30_000_000_000n;
const GRADUATION_VSOL_LAMPORTS = 115_000_000_000n;
const TOKEN_DECIMALS = 6;
const SOL_DECIMALS = 9;

/**
 * Derive the bonding-curve PDA for a PumpFun mint.
 */
export function deriveBondingCurvePda(mint) {
  const mintPk = new PublicKey(mint);
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from('bonding-curve'), mintPk.toBuffer()],
    PUMPFUN_PROGRAM,
  );
  return pda;
}

/**
 * Decode a 89-byte bonding curve account into structured fields.
 */
export function decodeBondingCurveAccount(base64Data) {
  const buf = Buffer.from(base64Data, 'base64');
  if (buf.length < 49) return null;
  return {
    virtualTokenReserves: buf.readBigUInt64LE(8),
    virtualSolReserves: buf.readBigUInt64LE(16),
    realTokenReserves: buf.readBigUInt64LE(24),
    realSolReserves: buf.readBigUInt64LE(32),
    tokenTotalSupply: buf.readBigUInt64LE(40),
    complete: buf.readUInt8(48) === 1,
  };
}

async function rpcGetAccountInfo(rpcUrl, pubkeyBase58, timeoutMs = 4000) {
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'getAccountInfo',
    params: [pubkeyBase58, { encoding: 'base64', commitment: 'confirmed' }],
  });
  const r = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`RPC HTTP ${r.status}`);
  const data = await r.json();
  if (data.error) throw new Error(`RPC: ${JSON.stringify(data.error)}`);
  return data.result;
}

/**
 * Read the full bonding curve state for a PumpFun mint.
 *
 * @param {string} mint — token mint address (base58)
 * @param {string} rpcUrl — Helius (or any) Solana RPC endpoint
 * @param {object} opts
 * @param {number} opts.solPriceUsd — current SOL/USD price for mcap derivation
 * @returns {Promise<BondingCurveState | null>}
 */
export async function readBondingCurve(mint, rpcUrl, opts = {}) {
  const { solPriceUsd = 220 } = opts;
  const pda = deriveBondingCurvePda(mint);
  const accountInfo = await rpcGetAccountInfo(rpcUrl, pda.toBase58());
  if (!accountInfo || !accountInfo.value || !accountInfo.value.data) return null;

  const dataField = accountInfo.value.data;
  const base64 = Array.isArray(dataField) ? dataField[0] : null;
  if (!base64) return null;

  const bc = decodeBondingCurveAccount(base64);
  if (!bc) return null;

  const vSol = Number(bc.virtualSolReserves) / 10 ** SOL_DECIMALS;
  const vTok = Number(bc.virtualTokenReserves) / 10 ** TOKEN_DECIMALS;
  const supply = Number(bc.tokenTotalSupply) / 10 ** TOKEN_DECIMALS;
  if (vTok <= 0 || supply <= 0) return null;

  const priceSolPerToken = vSol / vTok;
  const mcapSol = priceSolPerToken * supply;

  const progressPct = Math.max(0, Math.min(100,
    ((Number(bc.virtualSolReserves) - Number(INITIAL_VSOL_LAMPORTS)) /
      (Number(GRADUATION_VSOL_LAMPORTS) - Number(INITIAL_VSOL_LAMPORTS))) * 100,
  ));

  return {
    mint,
    bondingCurvePda: pda.toBase58(),
    virtualSolReserves: Number(bc.virtualSolReserves),
    virtualTokenReserves: Number(bc.virtualTokenReserves),
    realSolReserves: Number(bc.realSolReserves),
    realTokenReserves: Number(bc.realTokenReserves),
    tokenTotalSupply: Number(bc.tokenTotalSupply),
    complete: bc.complete,
    priceSolPerToken,
    marketCapSol: mcapSol,
    marketCapUsd: mcapSol * solPriceUsd,
    bondingCurveProgressPct: progressPct,
  };
}
