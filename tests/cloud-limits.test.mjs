import test from 'node:test';
import assert from 'node:assert/strict';
import { reserveCloudRequest } from '../src/cloud-limits.js';
const storage = () => { let value = null; return { getItem: () => value, setItem: (_, next) => { value = next; } }; };
test('cloud burst limit persists and expires after a minute', () => {
 const s = storage(); for (let i=0;i<6;i++) reserveCloudRequest(s, 100000);
 assert.throws(() => reserveCloudRequest(s, 100001), /wait a minute/);
 assert.doesNotThrow(() => reserveCloudRequest(s, 160001));
});
test('daily limit and input size bound cloud usage', () => {
 const s = storage(); for (let i=0;i<60;i++) reserveCloudRequest(s, 100000+i*61000);
 assert.throws(() => reserveCloudRequest(s, 4000000), /tomorrow/);
 assert.doesNotThrow(() => reserveCloudRequest(s, 90000000));
 assert.throws(() => reserveCloudRequest(storage(), 100000, 24001), /shorten/);
});
