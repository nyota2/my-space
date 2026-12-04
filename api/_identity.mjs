// Anonymous identity. The phone keeps a random secret; the server only sees a hash of it.
// From that hash we make a friendly random name, so nobody knows who is posting.
import crypto from 'node:crypto';
import { AppError } from './_lib.mjs';

const SALT = process.env.IDENTITY_SALT || 'my-space-dev-salt';

const ADJECTIVES = ['Quiet', 'Brave', 'Gentle', 'Bright', 'Calm', 'Kind', 'Strong', 'Hopeful', 'Steady', 'Wise',
  'Bold', 'Warm', 'Golden', 'Silver', 'Clear', 'Rising', 'Free', 'True', 'Soft', 'Proud'];
const NOUNS = ['Lily', 'Msasa', 'Baobab', 'Jacaranda', 'River', 'Sparrow', 'Star', 'Moon', 'Rose', 'Dove',
  'Marula', 'Protea', 'Aloe', 'Sunbird', 'Willow', 'Pearl', 'Ember', 'Rain', 'Meadow', 'Flame'];

export function identify(key) {
  if (typeof key !== 'string' || !/^[a-f0-9]{32,128}$/.test(key)) throw new AppError('bad_identity', 400);
  const hash = crypto.createHmac('sha256', SALT).update(key).digest('hex');
  const n = parseInt(hash.slice(0, 8), 16);
  const alias = `${ADJECTIVES[n % ADJECTIVES.length]} ${NOUNS[Math.floor(n / 20) % NOUNS.length]} ${100 + (Math.floor(n / 400) % 900)}`;
  return { hash, alias };
}

export const newId = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
