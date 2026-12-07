import test from 'node:test';
import assert from 'node:assert/strict';
import {rebaseProfile} from '../app/lib/profile-merge.ts';

test('a stale window does not undo a setting it never touched', () => {
  const base = {agencyName: 'Pacifica', carrierPortals: {natgen: 'https://old.example'}};
  const current = {agencyName: 'Pacifica', carrierPortals: {natgen: 'https://new.example'}};
  const incoming = {agencyName: 'Pacifica Legal', carrierPortals: {natgen: 'https://old.example'}};
  const merged = rebaseProfile(current, incoming, base);
  assert.equal(merged.carrierPortals.natgen, 'https://new.example');
  assert.equal(merged.agencyName, 'Pacifica Legal');
});

test('a window that changed a setting wins, and no base keeps old behavior', () => {
  const base = {carrierPortals: {natgen: 'https://old.example'}};
  const current = {carrierPortals: {natgen: 'https://old.example'}};
  const incoming = {carrierPortals: {natgen: 'https://new.example'}};
  assert.equal(rebaseProfile(current, incoming, base).carrierPortals.natgen, 'https://new.example');
  assert.deepEqual(rebaseProfile(current, incoming, null), incoming);
});
