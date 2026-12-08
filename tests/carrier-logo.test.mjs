import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptableImage,fallbackIcons,iconCandidates,rankIcons} from '../app/lib/carrier-logo.ts';

const page=`<head>
<link rel="icon" href="/favicon.ico">
<link rel="icon" type="image/png" sizes="32x32" href="/icons/32.png">
<link rel="apple-touch-icon" sizes="180x180" href="/icons/touch.png">
<link rel="mask-icon" href="/safari.svg" color="#000">
<link rel="stylesheet" href="/site.css">
<link rel='icon' type='image/svg+xml' href='https://cdn.example.com/logo.svg'>
<link rel="icon" href="data:image/png;base64,AAAA">
<link rel="icon" href="http://insecure.example.com/x.png">
</head>`;

test('finds every icon link, absolute and https only',()=>{
  const list=iconCandidates(page,'https://www.carrier.example/home');
  assert.deepEqual(list.map(i=>i.href),['https://www.carrier.example/favicon.ico','https://www.carrier.example/icons/32.png','https://www.carrier.example/icons/touch.png','https://www.carrier.example/safari.svg','https://cdn.example.com/logo.svg']);
});

test('ranks a full-colour SVG first, then the biggest bitmap; never the one-colour mask icon',()=>{
  const ranked=rankIcons(iconCandidates(page,'https://www.carrier.example/'));
  assert.equal(ranked[0].href,'https://cdn.example.com/logo.svg');
  assert.equal(ranked[1].href,'https://www.carrier.example/icons/touch.png');
  assert.equal(ranked.at(-1).href,'https://www.carrier.example/favicon.ico');
  assert.ok(!ranked.some(i=>i.rel.includes('mask-icon')));
});

test('falls back to the standard touch icon on the carrier domain',()=>{
  assert.deepEqual(fallbackIcons('carrier.example').map(i=>i.href),['https://carrier.example/apple-touch-icon.png','https://www.carrier.example/apple-touch-icon.png']);
});

test('only accepts real images of a sane size',()=>{
  assert.ok(acceptableImage('image/png',5000));
  assert.ok(acceptableImage('image/svg+xml; charset=utf-8',5000));
  assert.ok(!acceptableImage('text/html',5000));
  assert.ok(!acceptableImage('image/png',20));
  assert.ok(!acceptableImage('image/png',5_000_000));
});
