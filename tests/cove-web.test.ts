import assert from 'node:assert/strict';
import test from 'node:test';
import {webRequest, webSources} from '../app/lib/cove-web';

test('Cove searches the web for public, current facts, not for the owner\'s own data', () => {
  for (const ask of ['search online for the Mercury agent appointment requirements', 'Google Telnyx toll-free porting time',
    'what is the phone number for Progressive commercial underwriting', 'latest news on California home insurance', 'how much does E&O insurance cost for a new agent',
    'look it up on the web']) assert.equal(webRequest(ask), true, ask);
  for (const ask of ['who should I call first?', 'what are the latest emails in my inbox', 'what’s on my calendar this week',
    'how much does Ana pay in my clients list', 'draft a text to Dan']) assert.equal(webRequest(ask), false, ask);
});

test('only https pages the answer cited are linked, once each and without tracking parameters', () => {
  const sources = webSources({output: [{type: 'web_search_call'}, {type: 'message', content: [{annotations: [
    {type: 'url_citation', url: 'https://www.telnyx.example/porting?utm_source=openai#x', title: 'Porting | Telnyx'},
    {type: 'url_citation', url: 'https://www.telnyx.example/porting?utm_source=openai', title: 'dup'},
    {type: 'url_citation', url: 'http://insecure.example/', title: 'insecure'},
    {type: 'url_citation', url: 'javascript:alert(1)', title: 'bad'},
    {type: 'file_citation', url: 'https://file.example/'},
  ]}]}]});
  assert.deepEqual(sources, [{label: 'Porting | Telnyx', detail: 'telnyx.example', href: 'https://www.telnyx.example/porting'}]);
  assert.deepEqual(webSources(null), []);
});
