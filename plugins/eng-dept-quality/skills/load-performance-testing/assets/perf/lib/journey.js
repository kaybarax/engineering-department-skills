import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { BASE_URL } from './config.js';

// Replace paths, mix and data with the real traffic. Varied data avoids measuring only the cache.
const items = new SharedArray('items', () => JSON.parse(open('../data/items.json')));
if (items.length === 0) throw new Error('perf/data/items.json is empty');

const headers = __ENV.PERF_AUTH_TOKEN ? { authorization: `Bearer ${__ENV.PERF_AUTH_TOKEN}` } : {};

export function readJourney() {
  const item = items[Math.floor(Math.random() * items.length)];
  const res = http.get(`${BASE_URL}${item.path}`, { headers, tags: { name: item.name } });
  check(res, {
    'status is expected': (r) => r.status === (item.status || 200),
    'body is not empty': (r) => Boolean(r.body && r.body.length > 0),
  });
}
