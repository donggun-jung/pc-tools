// Scenario tests for pc-tools/site/app.js with a minimal DOM stub (no jsdom needed).
// usage (repo root): node tests/site-app.test.js            — exits 1 on any FAIL
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const APP = process.argv[2] || path.join(__dirname, '..', 'site', 'app.js');
const src = fs.readFileSync(APP, 'utf8');
// The page script as it was before the sha256 field existed (what the server runs until the next deploy).
const OLD_SRC = fs.readFileSync(path.join(__dirname, 'fixtures', 'app-before-sha256.js'), 'utf8');
// Any HTML-parsing write (innerHTML, outerHTML, insertAdjacentHTML) fails the scenario: text goes in as text only.
let htmlWrites = 0;

function makeNode(tag) {
  return {
    tag, className: '', children: [], attrs: {}, _text: '', href: '', open: false,
    set textContent(v) { this._text = String(v); this.children = []; },
    get textContent() { return this._text + this.children.map(c => c.textContent).join(''); },
    appendChild(c) { if (c.isFrag) { this.children.push(...c.children); } else { this.children.push(c); } return c; },
    setAttribute(k, v) { this.attrs[k] = v; },
    all() { return [this].concat(...this.children.map(c => c.all ? c.all() : [])); },
    set innerHTML(v) { htmlWrites++; }, get innerHTML() { return ''; },
    set outerHTML(v) { htmlWrites++; }, get outerHTML() { return ''; },
    insertAdjacentHTML() { htmlWrites++; },
  };
}

function run(name, responses, check, script) {
  const boxes = { windows: makeNode('div'), mac: makeNode('div') };
  const counts = { windows: makeNode('span'), mac: makeNode('span') };
  const document = {
    createElement: makeNode,
    createDocumentFragment() { const f = makeNode('#frag'); f.isFrag = true; return f; },
    createTextNode(t) { const n = makeNode('#text'); n._text = t; return n; },
    querySelector(sel) {
      let m = sel.match(/data-platform="(\w+)"/); if (m) return boxes[m[1]];
      m = sel.match(/data-count="(\w+)"/); if (m) return counts[m[1]];
      return null;
    },
  };
  const fetch = (url) => {
    const r = responses[url.indexOf('raw.githubusercontent') >= 0 ? 'remote' : 'local'];
    if (r === 'fail') return Promise.reject(new Error('net'));
    return Promise.resolve({ ok: true, json: () => (typeof r === 'string' ? Promise.reject(new SyntaxError('bad json')) : Promise.resolve(r)) });
  };
  const ctx = { document, fetch, URL, setTimeout, clearTimeout, AbortController, console, Promise, JSON };
  vm.createContext(ctx);
  htmlWrites = 0;
  vm.runInContext(script || src, ctx);
  return new Promise(res => setTimeout(res, 50)).then(() => {
    const ok = check(boxes, counts) && htmlWrites === 0;
    console.log((ok ? 'PASS ' : 'FAIL ') + name);
    if (!ok) process.exitCode = 1;
  });
}

const good = JSON.parse(fs.readFileSync(APP.replace(/app\.js$/, 'catalog.json'), 'utf8'));
const tool = good.tools[0];
const links = box => box.all().filter(n => n.tag === 'a').map(n => n.href);
const hasCard = box => box.all().some(n => n.className === 'card');

(async () => {
  await run('local ok, remote {} keeps the list', { local: good, remote: {} },
    b => hasCard(b.windows) && links(b.windows).includes(tool.download));
  await run('local ok, remote invalid json keeps the list', { local: good, remote: 'x' },
    b => hasCard(b.windows));
  await run('local fail, remote ok renders remote', { local: 'fail', remote: good },
    b => hasCard(b.windows));
  await run('both fail shows the error with a Releases link', { local: 'fail', remote: 'fail' },
    b => !hasCard(b.windows) && /불러오지 못했습니다/.test(b.windows.textContent) && links(b.windows)[0] === 'https://github.com/donggun-jung/pc-tools/releases');
  const pct = JSON.parse(JSON.stringify(good)); pct.tools[0].download = 'https://github.com/donggun-jung/pc-tools/releases/download/x/bad%';
  await run('download ending with % does not crash', { local: good, remote: pct },
    b => hasCard(b.windows) && b.windows.all().some(n => n.className === 'btnm' && n.textContent === 'bad%'));
  const trav = JSON.parse(JSON.stringify(good));
  trav.tools[0].download = 'https://github.com/donggun-jung/pc-tools/../../evil/repo/releases/download/x.zip';
  trav.tools[0].source = 'https://github.com/donggun-jung/pc-tools/%2e%2e/%2E%2E/evil/repo';
  trav.tools[0].checksum = 'https://github.com.evil.example/donggun-jung/pc-tools/x';
  await run('path traversal and look-alike hosts are dropped', { local: trav, remote: 'fail' },
    b => hasCard(b.windows) && links(b.windows).length === 0);
  const wide = JSON.parse(JSON.stringify(good));
  wide.tools[0].download = 'https://github.com/donggun-jung/pc-tools/files/123/MonitorSaver.zip';
  wide.tools[0].checksum = 'https://github.com/donggun-jung/pc-tools/issues/1';
  wide.tools[0].source = 'https://github.com/donggun-jung/pc-tools/releases/download/x/y.zip';
  await run('links outside their allowed repo path (files/, issues/, source → release) are dropped', { local: wide, remote: 'fail' },
    b => hasCard(b.windows) && links(b.windows).length === 0);
  await run('catalog links (release download, checksum, source tree) are kept', { local: good, remote: 'fail' },
    b => { const l = links(b.windows); return [tool.download, tool.checksum, tool.source].every(u => l.includes(u)); });
  const plat = { tools: [{ name: 'X', platform: 'linux' }] };
  await run('unknown platform only → treated as unusable, local list kept', { local: good, remote: plat },
    b => hasCard(b.windows));
  // sha256: shown (value + PowerShell command) only when it is 64 lowercase hex characters.
  const byClass = (box, cls) => box.all().filter(n => n.className === cls);
  const SHA_RE = /^[0-9a-f]{64}$/;
  await run('catalog sha256 fields are 64 lowercase hex characters (when present)', { local: good, remote: 'fail' },
    () => good.tools.every(t => t.sha256 === undefined || (typeof t.sha256 === 'string' && SHA_RE.test(t.sha256))));
  const withSha = JSON.parse(JSON.stringify(good)); withSha.tools[0].sha256 = 'ab'.repeat(32);
  await run('valid sha256 shows the value and the PowerShell command', { local: withSha, remote: 'fail' },
    b => { const v = byClass(b.windows, 'hashv'), c = byClass(b.windows, 'hashc'), f = tool.download.split('/').pop();
      return v.length === 1 && v[0].textContent === 'ab'.repeat(32)
        && c.length === 1 && c[0].textContent === "Get-FileHash -LiteralPath '.\\" + f + "' -Algorithm SHA256"
        && links(b.windows).includes(tool.checksum); });
  const noSha = JSON.parse(JSON.stringify(good)); delete noSha.tools[0].sha256;
  await run('no sha256 field → no value block, .sha256 link still shown', { local: noSha, remote: 'fail' },
    b => hasCard(b.windows) && byClass(b.windows, 'hash').length === 0 && links(b.windows).includes(tool.checksum));
  for (const [label, bad] of [['uppercase', 'AB'.repeat(32)], ['63 chars', 'a'.repeat(63)], ['65 chars', 'a'.repeat(65)],
    ['with prefix', 'sha256:' + 'a'.repeat(64)], ['64 non-hex letters', 'g'.repeat(64)], ['mixed non-hex', 'z' + 'a'.repeat(63)], ['number', 12345], ['array', ['a'.repeat(64)]]]) {
    const c = JSON.parse(JSON.stringify(good)); c.tools[0].sha256 = bad;
    await run('malformed sha256 (' + label + ') is not shown', { local: c, remote: 'fail' },
      b => hasCard(b.windows) && byClass(b.windows, 'hash').length === 0 && links(b.windows).includes(tool.checksum));
  }
  const html = JSON.parse(JSON.stringify(good)); html.tools[0].sha256 = '<img src=x onerror=alert(1)>' + 'a'.repeat(36);
  await run('sha256 containing HTML is not shown', { local: html, remote: 'fail' },
    b => hasCard(b.windows) && byClass(b.windows, 'hash').length === 0 && !/<img/.test(b.windows.textContent));
  const noDl = JSON.parse(JSON.stringify(withSha)); noDl.tools[0].download = 'https://example.com/x.zip';
  await run('sha256 without a usable download link is not shown', { local: noDl, remote: 'fail' },
    b => hasCard(b.windows) && byClass(b.windows, 'hash').length === 0);
  const mac = JSON.parse(JSON.stringify(withSha)); mac.tools[0].platform = 'mac';
  await run('mac tool shows the value without the PowerShell command', { local: mac, remote: 'fail' },
    b => byClass(b.mac, 'hashv').length === 1 && byClass(b.mac, 'hashc').length === 0);
  // The command line is shown only for a plain zip name from the URL path; otherwise the value stays and the command goes.
  const dlBase = tool.download;
  for (const [label, url] of [['semicolon', dlBase + ';'], ['encoded newline', dlBase + '%0Arm'], ['single quote', dlBase.replace(/\.zip$/, "'x.zip")],
    ['backtick', dlBase.replace(/\.zip$/, '`x.zip')], ['query', dlBase + '?x=1'], ['fragment', dlBase + '#/other.zip'],
    ['encoded space', dlBase.replace(/\.zip$/, '%20x.zip')], ['not a zip', dlBase + '.exe'], ['dot first', dlBase.replace(/MonitorSaver-3\.1\.zip$/, '.hidden.zip')]]) {
    const c = JSON.parse(JSON.stringify(withSha)); c.tools[0].download = url;
    await run('download URL with ' + label + ' → command hidden, value and .sha256 link shown', { local: c, remote: 'fail' },
      b => byClass(b.windows, 'hashv').length === 1 && byClass(b.windows, 'hashc').length === 0 && links(b.windows).includes(tool.checksum));
  }
  await run('button file name unchanged by the command rule', { local: withSha, remote: 'fail' },
    b => byClass(b.windows, 'btnm').map(n => n.textContent).join() === dlBase.split('/').pop() && links(b.windows).includes(dlBase));
  await run('old page script + new catalog: card, download and .sha256 links as before, no value block', { local: good, remote: good },
    b => hasCard(b.windows) && links(b.windows).includes(tool.download) && links(b.windows).includes(tool.checksum)
      && byClass(b.windows, 'hash').length === 0, OLD_SRC);
  const htmlCheck = JSON.parse(JSON.stringify(withSha)); htmlCheck.tools[0].summary = '<b>x</b>';
  await run('HTML in text fields stays text (no HTML-parsing writes)', { local: htmlCheck, remote: 'fail' },
    b => b.windows.all().some(n => n.className === 'sum' && n.textContent === '<b>x</b>'));
  await run('counts reflect platforms', { local: good, remote: 'fail' },
    (b, c) => c.windows.textContent === '1' && c.mac.textContent === '0' && /아직 없습니다/.test(b.mac.textContent));
})();
