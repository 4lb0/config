/*
 * Decodificador de QR de exportación de Google Authenticator
 * (otpauth-migration://offline?data=<protobuf base64>).
 *
 * Funciona en el navegador (window.AuthBackupDecoder) y en Node
 * (module.exports) para poder testearlo sin cámara.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.AuthBackupDecoder = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const ALGORITHMS = { 0: 'SHA1', 1: 'SHA1', 2: 'SHA256', 3: 'MD5', 4: 'SHA512' };
  const DIGITS = { 0: 6, 1: 6, 2: 8 };
  const TYPES = { 0: 'totp', 1: 'hotp', 2: 'totp' };

  function DecodeError(message) {
    const err = new Error(message);
    err.name = 'DecodeError';
    return err;
  }

  function base32Encode(bytes) {
    let value = 0;
    let bits = 0;
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      value = (value << 8) | bytes[i];
      bits += 8;
      while (bits >= 5) {
        out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
      value &= bits === 0 ? 0 : (1 << bits) - 1;
    }
    if (bits > 0) {
      out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return out;
  }

  function decodeBase64(raw) {
    // URLSearchParams convierte '+' sin escapar en espacio; base64 nunca
    // contiene espacios, así que se puede revertir sin riesgo.
    let b64 = String(raw).trim().replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
    b64 = b64.replace(/[^A-Za-z0-9+/=]/g, '');
    if (!b64) throw DecodeError('El QR no tiene datos.');
    b64 += '='.repeat((4 - (b64.length % 4)) % 4);
    let binary;
    try {
      binary = atob(b64);
    } catch (e) {
      throw DecodeError('Base64 inválido en el QR.');
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function readVarint(buf, pos) {
    let result = 0;
    let shift = 0;
    while (pos < buf.length) {
      const b = buf[pos++];
      result += (b & 0x7f) * Math.pow(2, shift);
      if ((b & 0x80) === 0) return { value: result, next: pos };
      shift += 7;
      if (shift > 63) throw DecodeError('Varint demasiado largo.');
    }
    throw DecodeError('Varint truncado.');
  }

  function readField(buf, pos) {
    const tag = readVarint(buf, pos);
    pos = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value & 7;
    if (wire === 0) {
      const v = readVarint(buf, pos);
      return { field, wire, value: v.value, next: v.next };
    }
    if (wire === 1) {
      if (pos + 8 > buf.length) throw DecodeError('Campo de 64 bits truncado.');
      return { field, wire, value: buf.subarray(pos, pos + 8), next: pos + 8 };
    }
    if (wire === 2) {
      const len = readVarint(buf, pos);
      const end = len.next + len.value;
      if (end > buf.length) throw DecodeError('Campo de longitud truncado.');
      return { field, wire, value: buf.subarray(len.next, end), next: end };
    }
    if (wire === 5) {
      if (pos + 4 > buf.length) throw DecodeError('Campo de 32 bits truncado.');
      return { field, wire, value: buf.subarray(pos, pos + 4), next: pos + 4 };
    }
    throw DecodeError('Tipo de campo protobuf no soportado (' + wire + ').');
  }

  function utf8(bytes) {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(bytes);
    }
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    try {
      return decodeURIComponent(escape(out));
    } catch (e) {
      return out;
    }
  }

  function parseOtpParameters(buf) {
    let secretBytes = new Uint8Array(0);
    let name = '';
    let issuer = '';
    let algorithmCode = 0;
    let digitsCode = 0;
    let typeCode = 0;
    let counter = 0;
    let pos = 0;
    while (pos < buf.length) {
      const f = readField(buf, pos);
      pos = f.next;
      if (f.field === 1 && f.wire === 2) secretBytes = f.value;
      else if (f.field === 2 && f.wire === 2) name = utf8(f.value);
      else if (f.field === 3 && f.wire === 2) issuer = utf8(f.value);
      else if (f.field === 4 && f.wire === 0) algorithmCode = f.value;
      else if (f.field === 5 && f.wire === 0) digitsCode = f.value;
      else if (f.field === 6 && f.wire === 0) typeCode = f.value;
      else if (f.field === 7 && f.wire === 0) counter = f.value;
    }
    if (!secretBytes.length) throw DecodeError('Una cuenta del QR no tiene secreto.');
    const account = {
      issuer: issuer.trim(),
      name: name.trim(),
      secret: base32Encode(secretBytes),
      algorithm: ALGORITHMS[algorithmCode] || 'SHA1',
      digits: DIGITS[digitsCode] || 6,
      type: TYPES[typeCode] || 'totp',
      counter: typeCode === 1 ? counter : 0,
    };
    account.otpauth_uri = buildOtpauthUri(account);
    return account;
  }

  function buildOtpauthUri(account) {
    const issuer = account.issuer || '';
    let label = account.name || '';
    if (issuer && label !== issuer && !label.startsWith(issuer + ':')) {
      label = issuer + ':' + label;
    }
    if (!label) label = issuer || 'Cuenta';
    const params = [];
    params.push(['secret', account.secret]);
    if (issuer) params.push(['issuer', issuer]);
    params.push(['algorithm', account.algorithm]);
    params.push(['digits', String(account.digits)]);
    if (account.type === 'hotp') {
      params.push(['counter', String(account.counter || 0)]);
    }
    const query = params
      .map(function (kv) {
        return encodeURIComponent(kv[0]) + '=' + encodeURIComponent(kv[1]);
      })
      .join('&');
    return 'otpauth://' + account.type + '/' + encodeURIComponent(label) + '?' + query;
  }

  function parseMigrationPayload(buf) {
    let version = 0;
    let batchSize = 0;
    let batchIndex = 0;
    let batchId = 0;
    const accounts = [];
    let pos = 0;
    while (pos < buf.length) {
      const f = readField(buf, pos);
      pos = f.next;
      if (f.field === 1 && f.wire === 2) accounts.push(parseOtpParameters(f.value));
      else if (f.field === 2 && f.wire === 0) version = f.value;
      else if (f.field === 3 && f.wire === 0) batchSize = f.value;
      else if (f.field === 4 && f.wire === 0) batchIndex = f.value;
      else if (f.field === 5 && f.wire === 0) batchId = f.value;
    }
    if (!accounts.length) throw DecodeError('El QR no contiene cuentas.');
    return {
      version: version,
      batch_size: batchSize,
      batch_index: batchIndex,
      batch_id: batchId,
      accounts: accounts,
    };
  }

  function decodeMigrationUri(uri) {
    if (typeof uri !== 'string') throw DecodeError('QR inválido.');
    const trimmed = uri.trim();
    if (!/^otpauth-migration:\/\//i.test(trimmed)) {
      throw DecodeError('Este QR no es una exportación de Google Authenticator.');
    }
    const q = trimmed.indexOf('?');
    if (q === -1) throw DecodeError('El QR no tiene el parámetro data.');
    let params;
    try {
      params = new URLSearchParams(trimmed.slice(q + 1));
    } catch (e) {
      throw DecodeError('No se pudo leer el QR.');
    }
    const data = params.get('data');
    if (!data) throw DecodeError('El QR no tiene datos.');
    const bytes = decodeBase64(data);
    const payload = parseMigrationPayload(bytes);
    payload.uri = trimmed;
    return payload;
  }

  return {
    decodeMigrationUri: decodeMigrationUri,
    parseMigrationPayload: parseMigrationPayload,
    parseOtpParameters: parseOtpParameters,
    base32Encode: base32Encode,
    decodeBase64: decodeBase64,
    buildOtpauthUri: buildOtpauthUri,
  };
});
