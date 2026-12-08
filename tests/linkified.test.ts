import assert from 'node:assert/strict';
import test from 'node:test';
import {linkParts} from '../app/components/Linkified';

test('web addresses in plain text become links; punctuation and other text stay text', () => {
  assert.deepEqual(linkParts('Join https://teams.microsoft.com/meet/2245?p=jbZ. Thanks'), [
    'Join ', {href: 'https://teams.microsoft.com/meet/2245?p=jbZ', label: 'https://teams.microsoft.com/meet/2245?p=jbZ'}, '. Thanks']);
  assert.deepEqual(linkParts('(see http://example.test/a)'), ['(see ', {href: 'http://example.test/a', label: 'http://example.test/a'}, ')']);
  assert.deepEqual(linkParts('javascript:alert(1) and ftp://x'), ['javascript:alert(1) and ftp://x']);
  assert.deepEqual(linkParts(''), []);
});

test('links inside an email always open in the browser, never inside the message frame', async () => {
  const {mailHtml} = await import('../app/lib/connected/service');
  const out = mailHtml('<a href="https://carrier.test/policy" target="_self">Policy</a><a target=_top href="https://x.test">X</a><script>bad()</script>')!;
  assert.doesNotMatch(out, /target/i);
  assert.doesNotMatch(out, /script/i);
  assert.match(out, /href="https:\/\/carrier\.test\/policy"/);
});
