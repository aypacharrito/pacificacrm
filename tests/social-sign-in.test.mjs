import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createSocialSignIn, socialRedirect} from '../desktop/social-sign-in.mjs';

const appOrigin = 'https://pacificacrm.com';
const panel = {visible:true, bounds:{x:80, y:150, width:800, height:500}};

function harness() {
  const views = [], attached = new Set();
  const host = {
    webContents:{session:{}, getZoomFactor:()=>1.25},
    isDestroyed:()=>false, getContentSize:()=>[1200,800],
    contentView:{addChildView:view=>attached.add(view), removeChildView:view=>attached.delete(view)}
  };
  class View {
    constructor({webPreferences}) {
      views.push(this);
      this.options = webPreferences;
      this.webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler:fn=>{ this.popup = fn; },
        loadURL:url=>{ this.start = url; return new Promise(()=>{}); },
        isDestroyed:()=>!!this.closed,
        close:()=>{ this.closed=true; this.webContents.emit('destroyed'); }
      });
    }
    setBounds(box) { this.box = box; }
    navigate(url, event='will-redirect') {
      let blocked = false;
      this.webContents.emit(event, {url,isMainFrame:true,preventDefault(){blocked=true;}}, url);
      return !blocked;
    }
  }
  const auth = createSocialSignIn({getWindow:()=>host, WebContentsView:View, appOrigin});
  return {auth, host, views, attached};
}

test('a stalled Instagram verification stays below the toolbar and closes without a page response', async()=>{
  const {auth, host, views, attached} = harness();
  const result = auth.start('Instagram');
  const [view] = views;
  assert.equal(view.start, appOrigin + '/api/instagram/connect');
  assert.equal(view.options.session, host.webContents.session);
  assert.equal(view.options.preload, undefined);
  assert.equal(view.options.sandbox, true);
  assert.equal(view.options.nodeIntegration, false);
  assert.equal(view.popup().action, 'deny');
  assert.equal(view.navigate('https://www.instagram.com/oauth/authorize'), true);
  assert.equal(view.navigate('https://www.instagram.com/challenge/', 'will-navigate'), true);
  assert.equal(attached.size, 0);
  auth.bounds(panel);
  assert.deepEqual(view.box, {x:100,y:188,width:1000,height:612});
  assert.ok(attached.has(view));
  auth.bounds({visible:false});
  assert.equal(attached.size, 0);
  auth.bounds(panel);
  auth.cancel();
  assert.equal(await result, 'cancelled');
  assert.equal(attached.size, 0);
  assert.equal(view.closed, true);
  auth.bounds(panel);
  assert.equal(attached.size, 0);
});

test('sign-in returns a status only, with no second dashboard or external redirect', async()=>{
  const {auth, views, attached} = harness();
  for (const provider of ['instagram','tiktok']) {
    for (const outcome of ['connected','denied','failed']) {
      const result = auth.start(provider);
      auth.bounds(panel);
      const view = views.at(-1);
      assert.equal(view.navigate('https://www.' + provider + '.com/'), true);
      assert.equal(view.navigate(appOrigin + '/api/' + provider + '/callback', 'will-navigate'), true);
      assert.equal(view.navigate(appOrigin + '/dashboard?' + provider + '=' + outcome), false);
      assert.equal(await result, outcome);
      assert.equal(attached.size, 0);
      assert.ok(view.closed);
    }
  }
});

test('Escape, load failure and late events from a previous session are safe', async()=>{
  const {auth, views} = harness();
  const first = auth.start('Instagram');
  assert.equal(await auth.start('Instagram'), 'failed');
  views[0].webContents.emit('before-input-event', {preventDefault(){}}, {type:'keyDown',key:'Escape'});
  assert.equal(await first, 'cancelled');
  const retry = auth.start('Instagram');
  views[0].webContents.emit('render-process-gone');
  assert.ok(!views[1].closed);
  views[1].webContents.emit('did-fail-load', {}, -2, '', '', true);
  assert.equal(await retry, 'failed');
});

test('only the selected provider and its Pacifica callback can load', async()=>{
  const {auth, views} = harness();
  assert.equal(await auth.start('https://www.instagram.com/'), 'failed');
  assert.equal(views.length, 0);
  for (const destination of ['https://instagram.com.example.test/', 'http://instagram.com/',
    'https://www.tiktok.com/', appOrigin+'/api/tiktok/callback', appOrigin+'/dashboard/settings']) {
    const result = auth.start('Instagram');
    assert.equal(views.at(-1).navigate(destination), false);
    assert.equal(await result, 'failed');
  }
  assert.equal(socialRedirect('https://www.instagram.com/oauth/authorize'), true);
  assert.equal(socialRedirect('https://tiktok.com/'), true);
  assert.equal(socialRedirect('https://accounts.google.com/'), false);
  assert.equal(socialRedirect(appOrigin+'/dashboard'), false);
});
