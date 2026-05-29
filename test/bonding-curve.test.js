/**
 * Smoke test: bonding curve PDA derivation + decoder are self-consistent.
 * Run: node --test test/bonding-curve.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert';

import {
  deriveBondingCurvePda,
  decodeBondingCurveAccount,
} from '../src/bonding-curve-reader.js';

test('PDA derivation is deterministic', () => {
  const mint = '5jCwU8oCy5BLkqTGD38QSRu5E7yeDcoi7vhDzNoKpump';
  const a = deriveBondingCurvePda(mint).toBase58();
  const b = deriveBondingCurvePda(mint).toBase58();
  assert.strictEqual(a, b);
  assert.strictEqual(typeof a, 'string');
  assert.ok(a.length >= 32 && a.length <= 44);
});

test('decoder rejects under-sized buffer', () => {
  const tooShort = Buffer.alloc(20).toString('base64');
  assert.strictEqual(decodeBondingCurveAccount(tooShort), null);
});

test('decoder reads u64 LE correctly', () => {
  const buf = Buffer.alloc(49);
  buf.writeBigUInt64LE(0n, 0);              // discriminator
  buf.writeBigUInt64LE(1_073_000_000_000_000n, 8);   // virtual_token_reserves
  buf.writeBigUInt64LE(30_000_000_000n, 16);          // virtual_sol_reserves
  buf.writeBigUInt64LE(0n, 24);
  buf.writeBigUInt64LE(0n, 32);
  buf.writeBigUInt64LE(1_000_000_000_000_000n, 40); // total supply
  buf.writeUInt8(0, 48);                              // not complete

  const decoded = decodeBondingCurveAccount(buf.toString('base64'));
  assert.strictEqual(decoded.virtualTokenReserves, 1_073_000_000_000_000n);
  assert.strictEqual(decoded.virtualSolReserves, 30_000_000_000n);
  assert.strictEqual(decoded.tokenTotalSupply, 1_000_000_000_000_000n);
  assert.strictEqual(decoded.complete, false);
});
