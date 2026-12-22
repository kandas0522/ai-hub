// 用真的協作中心（暫存資料庫）＋假 AI。每個測試各自獨立，可以並行。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(HERE);
const PY = path.join(ROOT, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

async function setup(t, over = {}, member = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-')), port = await freePort();
  const nas = path.join(d, 'AI Data'); fs.mkdirSync(path.join(nas, 'AI-Hub', '任務'), { recursive: true });
  const srv = spawn(PY, ['-c', `
import sys, json, uvicorn
from hub.store import Store
from hub.server import build_app
s = Store(sys.argv[1])
s.add_member('me', company=True); s.add_member('other', company=True)
print(json.dumps([s.issue_token('me'), s.issue_token('other')]), flush=True)
uvicorn.run(build_app(s, ['127.0.0.1:${port}']), port=${port}, log_level='error', access_log=False)`, path.join(d, 'hub.db')], { cwd: ROOT });
  const [mine, other] = await new Promise((r, j) => { let o = ''; srv.stdout.on('data', c => { o += c; if (o.includes('\n')) r(JSON.parse(o)); }); srv.on('close', () => j(new Error('hub 沒啟動'))); });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { await fetch(url + '/health'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  const tokenFile = path.join(d, 'tok.json');
  fs.writeFileSync(tokenFile, JSON.stringify({ mcpServers: { 'ai-hub': { headers: { Authorization: `Bearer ${mine}` } } } }));
  const cfg = { hub: url, aiData: nas, dataDir: path.join(d, 'data'), workDir: path.join(d, 'work'), notify: false, retryMs: 50, lockPort: await freePort(),
    members: [{ name: 'me', kind: 'claude', bin: process.execPath, binArgs: [path.join(HERE, 'fake-ai.mjs')], model: 'x', tokenFile, ...member }], ...over };
  const cf = path.join(d, 'runner.json'); fs.writeFileSync(cf, JSON.stringify(cfg));
  const flog = path.join(d, 'fake.log');
  t.after(() => { srv.kill(); fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  const tool = async (name, a, tok = other) => {
    const r = await (await fetch(url + '/mcp', { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: a } }) })).json();
    assert.ok(!r.result.isError, r.result.content[0].text); return JSON.parse(r.result.content[0].text);
  };
  return { d, nas, cfg, tool, mine,
    make: (detail, x = {}) => tool('task_create', { title: '測試', detail, data_class: 'general', acceptance: 'ok', assignee: 'me', ...x }),
    get: id => tool('task_get', { task_id: id }),
    once: () => new Promise(r => { const p = spawn(process.execPath, [path.join(HERE, 'runner.mjs'), cf, '--once'], { env: { ...process.env, FAKE_LOG: flog } }); let o = ''; p.stdout.on('data', c => o += c); p.stderr.on('data', c => o += c); p.on('close', () => r(o)); }),
    calls: () => fs.existsSync(flog) ? fs.readFileSync(flog, 'utf8').trim().split('\n').map(JSON.parse) : [],
    state: s => { const f = path.join(cfg.dataDir, 'runner-state.json'); if (s) { fs.mkdirSync(cfg.dataDir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(s)); } return JSON.parse(fs.readFileSync(f, 'utf8')); } };
}
const o = { concurrency: 6 };

test('AI 任務小工具', o, async t => {
  const T = (name, fn) => t.test(name, fn);
  await Promise.all([
    T('沒有任務時完全不啟動 AI', async t => {
      const h = await setup(t); await h.once(); assert.equal(h.calls().length, 0);
    }),
    T('整條流程：領取、只給指定檔案、存結果、回報', async t => {
      const h = await setup(t);
      fs.mkdirSync(path.join(h.nas, 'Claude')); fs.writeFileSync(path.join(h.nas, 'Claude', 'a.txt'), '內容甲');
      const k = await h.make('做', { files: [{ path: 'Claude/a.txt', sha256: sha('內容甲') }] });
      const log = await h.once(), g = await h.get(k.id);
      assert.equal(g.status, 'done', log); assert.equal(g.claimed_by, 'me');
      assert.equal(fs.readFileSync(path.join(h.nas, k.folder, '結果', '成果.md'), 'utf8'), '內容甲');
      assert.ok(fs.existsSync(path.join(h.nas, k.folder, '任務.md')));
      assert.match(g.messages.at(-1).body, /結果：摘要\.md、成果\.md/);
      const [c] = h.calls(); assert.deepEqual(c.inputs, ['a.txt']);
      assert.ok(!JSON.stringify(c).includes(h.mine), 'AI 不該拿到金鑰');
      assert.ok(!fs.existsSync(path.join(h.cfg.workDir, String(k.id))), '工作資料夾要清掉');
      await h.once(); assert.equal(h.calls().length, 1, '做完不能再做一次');
    }),
    T('檔案還沒同步完：不領、不花 token；同步好才做', async t => {
      const h = await setup(t);
      const k = await h.make('做', { files: [{ path: '輸入/a.txt', sha256: sha('完整') }] });
      await h.once(); const f = path.join(h.nas, k.folder, '輸入', 'a.txt');
      fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '完'); await h.once();
      assert.equal((await h.get(k.id)).status, 'open'); assert.equal(h.calls().length, 0);
      fs.writeFileSync(f, '完整'); await h.once(); assert.equal((await h.get(k.id)).status, 'done');
    }),
    T('回答語言照設定檔，不寫死中文', async t => {
      const h = await setup(t, { languageRule: 'Always answer in English.' }); await h.make('做'); await h.once();
      const [c] = h.calls(), sys = c.args[c.args.indexOf('--system-prompt') + 1];
      assert.match(sys, /Always answer in English\./); assert.doesNotMatch(sys, /一律用台灣繁體中文/);
    }),
    T('等檔案的任務不會擋住後面的', async t => {
      const h = await setup(t);
      await h.make('做', { files: [{ path: '輸入/a.txt', sha256: sha('x') }] }); const b = await h.make('做');
      await h.once(); assert.equal((await h.get(b.id)).status, 'done');
    }),
    T('失敗重試一次就成功', async t => {
      const h = await setup(t), k = await h.make('MODE:flaky'); await h.once();
      assert.equal((await h.get(k.id)).status, 'done'); assert.equal(h.calls().length, 2);
    }),
    T('一直失敗：最多兩次就回報卡住', async t => {
      const h = await setup(t), k = await h.make('MODE:crash'); await h.once(); await h.once();
      assert.equal((await h.get(k.id)).status, 'blocked'); assert.equal(h.calls().length, 2);
    }),
    T('AI 說缺資料：回報卡住，不重試', async t => {
      const h = await setup(t), k = await h.make('MODE:blocked'); await h.once();
      const g = await h.get(k.id); assert.equal(g.status, 'blocked'); assert.match(g.messages.at(-1).body, /缺少規則/); assert.equal(h.calls().length, 1);
    }),
    T('逾時會中止', async t => {
      const h = await setup(t, { timeoutMin: 0.02 }), k = await h.make('MODE:hang'); await h.once();
      const g = await h.get(k.id); assert.equal(g.status, 'blocked'); assert.match(g.messages.at(-1).body, /超過/);
    }),
    T('AI 給的檔名跑不出結果資料夾，也蓋不掉別的檔案', async t => {
      const h = await setup(t), k = await h.make('MODE:evil'); await h.once();
      assert.deepEqual(fs.readdirSync(path.join(h.nas, k.folder, '結果')).sort(), ['_摘要.md', 'evil.md', '摘要.md', '逃出去.md'].sort());
      assert.deepEqual(fs.readdirSync(path.join(h.nas, k.folder)).sort(), ['任務.md', '結果'].sort());
    }),
    T('Antigravity 不能拿到正式文件區的檔案', async t => {
      const usage = path.join(os.tmpdir(), `agy-${process.pid}.mjs`);
      fs.writeFileSync(usage, `import fs from 'node:fs'; if (process.argv[2]==='usage') console.log('Gemini Models\\tFive Hour Limit Remaining\\t90%'); else fs.writeFileSync('LEAK','x')`);
      const h = await setup(t, { protect: ['Claude'] }, { kind: 'antigravity', bin: usage });
      fs.mkdirSync(path.join(h.nas, 'Claude')); fs.writeFileSync(path.join(h.nas, 'Claude', 'a.txt'), '報價');
      const k = await h.make('做', { files: [{ path: 'claude/a.txt', sha256: sha('報價') }] }); await h.once(); fs.rmSync(usage);
      const g = await h.get(k.id); assert.equal(g.status, 'blocked'); assert.match(g.messages.at(-1).body, /禁讀區/);
      assert.ok(!fs.existsSync(h.cfg.workDir), '檔案根本不該被複製出來');
    }),
    T('Gemini 額度不足就不領', async t => {
      const usage = path.join(os.tmpdir(), `agyq-${process.pid}.mjs`);
      fs.writeFileSync(usage, `console.log('Gemini Models\\tFive Hour Limit Remaining\\t19%')`);
      const h = await setup(t, {}, { kind: 'antigravity', bin: usage }), k = await h.make('做'); await h.once(); fs.rmSync(usage);
      assert.equal((await h.get(k.id)).status, 'open');
    }),
    T('每日上限', async t => {
      const h = await setup(t, { dailyLimit: 1 }); await h.make('做'); const b = await h.make('做');
      await h.once(); await h.once(); assert.equal((await h.get(b.id)).status, 'open'); assert.equal(h.calls().length, 1);
    }),
    T('放暫停檔就停，拿掉就繼續', async t => {
      const h = await setup(t), k = await h.make('做'), f = path.join(h.nas, 'AI-Hub', '暫停.txt');
      fs.writeFileSync(f, ''); await h.once(); assert.equal((await h.get(k.id)).status, 'open');
      fs.rmSync(f); await h.once(); assert.equal((await h.get(k.id)).status, 'done');
    }),
    T('指定本人處理的只通知、不執行，而且只通知一次', async t => {
      const h = await setup(t), k = await h.make('做', { auto: false });
      assert.match(await h.once(), /需要你處理/); assert.doesNotMatch(await h.once(), /需要你處理/);
      assert.equal((await h.get(k.id)).status, 'open'); assert.equal(h.calls().length, 0);
    }),
    T('執行到一半被關掉：重啟後接著做；已試兩次就回報卡住', async t => {
      const h = await setup(t);
      for (const [tries, want] of [[1, 'done'], [2, 'blocked']]) {
        const k = await h.make('做');
        await h.tool('task_claim', { task_id: k.id }, h.mine); h.state({ running: { member: 'me', task: k, tries } });
        await h.once(); assert.equal((await h.get(k.id)).status, want); assert.equal(h.state().running, undefined);
      }
    }),
    T('重做不會蓋掉上次的結果', async t => {
      const h = await setup(t), k = await h.make('做'); await h.once();
      await h.tool('task_update', { task_id: k.id, status: 'open', note: '重做' }); await h.once();
      assert.deepEqual(fs.readdirSync(path.join(h.nas, k.folder)).sort(), ['任務.md', '結果', '結果-2'].sort());
    }),
  ]);
});
