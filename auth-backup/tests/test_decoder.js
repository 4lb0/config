'use strict';

const assert = require('assert');
const decoder = require('../decoder.js');

function varint(n) {
  const out = [];
  while (true) {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) {
      b |= 0x80;
      out.push(b);
    } else {
      out.push(b);
      break;
    }
  }
  return Buffer.from(out);
}

function fVarint(field, value) {
  return Buffer.concat([varint((field << 3) | 0), varint(value)]);
}

function fBytes(field, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  return Buffer.concat([varint((field << 3) | 2), varint(buf.length), buf]);
}

function account(opts) {
  const o = Object.assign({
    secret: Buffer.from('12345678901234567890'),
    name: 'user@example.com',
    issuer: 'Google',
    algorithm: 1,
    digits: 1,
    type: 2,
    counter: 0,
  }, opts || {});
  const parts = [
    fBytes(1, o.secret),
    fBytes(2, o.name),
    fBytes(3, o.issuer),
    fVarint(4, o.algorithm),
    fVarint(5, o.digits),
    fVarint(6, o.type),
  ];
  if (o.type === 1) parts.push(fVarint(7, o.counter));
  return Buffer.concat(parts);
}

function payload(accounts, opts) {
  const o = Object.assign({ batchSize: 2, batchIndex: 1, batchId: 777, version: 1 }, opts || {});
  return Buffer.concat([
    ...accounts.map((a) => fBytes(1, a)),
    fVarint(2, o.version),
    fVarint(3, o.batchSize),
    fVarint(4, o.batchIndex),
    fVarint(5, o.batchId),
  ]);
}

function uri(p) {
  return 'otpauth-migration://offline?data=' + encodeURIComponent(p.toString('base64'));
}

const p1 = payload([account(), account({ name: 'other@example.com', issuer: 'GitHub', secret: Buffer.from('abcdefghij') })]);
const decoded = decoder.decodeMigrationUri(uri(p1));
assert.strictEqual(decoded.version, 1);
assert.strictEqual(decoded.batch_size, 2);
assert.strictEqual(decoded.batch_index, 1);
assert.strictEqual(decoded.batch_id, 777);
assert.strictEqual(decoded.accounts.length, 2);
assert.strictEqual(decoded.accounts[0].issuer, 'Google');
assert.strictEqual(decoded.accounts[0].secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
assert.strictEqual(decoded.accounts[0].algorithm, 'SHA1');
assert.strictEqual(decoded.accounts[0].digits, 6);
assert.strictEqual(decoded.accounts[0].otpauth_uri.startsWith('otpauth://totp/Google%3Auser%40example.com?'), true);
assert.strictEqual(decoded.accounts[1].issuer, 'GitHub');

const p2 = payload([account({ type: 1, counter: 42, algorithm: 2, digits: 2, issuer: '', name: 'ops' })], { batchSize: 1, batchIndex: 0 });
const d2 = decoder.decodeMigrationUri(uri(p2));
assert.strictEqual(d2.accounts[0].type, 'hotp');
assert.strictEqual(d2.accounts[0].counter, 42);
assert.strictEqual(d2.accounts[0].algorithm, 'SHA256');
assert.strictEqual(d2.accounts[0].digits, 8);
assert.strictEqual(d2.accounts[0].otpauth_uri.includes('counter=42'), true);
assert.strictEqual(d2.accounts[0].otpauth_uri.startsWith('otpauth://hotp/ops?'), true);

assert.throws(() => decoder.decodeMigrationUri('https://example.com'), /no es una exportación/);
assert.throws(() => decoder.decodeMigrationUri('otpauth-migration://offline?data='), /no tiene datos/);

console.log('decoder.js OK');
