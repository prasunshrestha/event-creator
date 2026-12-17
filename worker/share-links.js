import {Buffer} from 'node:buffer';
import {buildCalendar} from '../calendar.js';
import {expiredShareLink, invalidShareLink, isShareToken, maxShareTokenLength, sharedEvent, shareLifetime} from '../share.js';

const encoder = new TextEncoder();
const ivSize = 12;
const tagSize = 16;
const unavailable = {status:503, body:{error:'Sharing is temporarily unavailable.'}};
const invalid = {status:404, body:{error:invalidShareLink}};
const expired = {status:410, body:{error:expiredShareLink}};

async function importKey(secret) {
  if (typeof secret !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(secret)) return null;
  return crypto.subtle.importKey('raw', Buffer.from(secret, 'base64url'), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

function encryptionParams(iv, stamp) {
  return {name:'AES-GCM', iv, additionalData:encoder.encode(`patro-share-v1:${stamp}`)};
}

export async function createSharedEvent(body, secret, now = Date.now()) {
  const content = sharedEvent(body);
  const bytes = encoder.encode(JSON.stringify(content));
  const stamp = (now + shareLifetime).toString(36);
  if (stamp.length + 1 + Math.ceil((ivSize + bytes.length + tagSize) * 4 / 3) > maxShareTokenLength) {
    return {status:413, body:{error:'Shorten the event details to share a link.'}};
  }
  buildCalendar(content.event, content.createdAt, content.uid);
  const key = await importKey(secret);
  if (!key) return unavailable;

  const iv = crypto.getRandomValues(new Uint8Array(ivSize));
  const ciphertext = await crypto.subtle.encrypt(encryptionParams(iv, stamp), key, bytes);
  const encrypted = Buffer.concat([iv, Buffer.from(ciphertext)]).toString('base64url');
  return {status:201, body:{token:`${stamp}.${encrypted}`}};
}

export async function openSharedEvent(token, secret, clock = Date.now) {
  if (!isShareToken(token)) return invalid;
  const [stamp, encrypted] = token.split('.');
  const expiresAt = Number.parseInt(stamp, 36);
  if (!Number.isSafeInteger(expiresAt)) return invalid;
  if (clock() >= expiresAt) return expired;

  const key = await importKey(secret);
  if (!key) return unavailable;
  try {
    const bytes = Buffer.from(encrypted, 'base64url');
    if (bytes.toString('base64url') !== encrypted) return invalid;
    const iv = bytes.subarray(0, ivSize);
    const cleartext = await crypto.subtle.decrypt(encryptionParams(iv, stamp), key, bytes.subarray(ivSize));
    const content = sharedEvent(JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(cleartext)));
    const checkedAt = clock();
    if (checkedAt >= expiresAt) return expired;
    return {status:200, body:{...content, expiresIn:expiresAt - checkedAt}};
  } catch {
    return invalid;
  }
}
