// 用真的協作中心（暫存資料庫）＋假 AI。每個測試各自獨立，可以並行。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
s.add_member('me'); s.add_member('other')
print(json.dumps([s.issue_token('me'), s.issue_token('other')]), flush=True)
uvicorn.run(build_app(s, ['127.0.0.1:${port}']), port=${port}, log_level='error', access_log=False)`, path.join(d, 'hub.db')], { cwd: ROOT });
  const [mine, other] = await new Promise((r, j) => { let o = ''; srv.stdout.on('data', c => { o += c; if (o.includes('\n')) r(JSON.parse(o)); }); srv.on('close', () => j(new Error('hub 沒啟動'))); });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { await fetch(url + '/health'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  const tokenFile = path.join(d, 'tok.json');
  fs.writeFileSync(tokenFile, JSON.stringify({ mcpServers: { 'ai-hub': { headers: { Authorization: `Bearer ${mine}` } } } }));
  const cfg = { hub: url, aiData: nas, dataDir: path.join(d, 'data'), workDir: path.join(d, 'work'), notify: false, allowFull: true, retryMs: 50, pollSec: 0.03, lockPort: await freePort(),
    members: [{ name: 'me', kind: 'claude', bin: process.execPath, binArgs: [path.join(HERE, 'fake-ai.mjs')], model: 'x', tokenFile, appDir: path.join(d, 'handoff'), ...member }], ...over };
  const cf = path.join(d, 'runner.json'); fs.writeFileSync(cf, JSON.stringify(cfg));
  const flog = path.join(d, 'fake.log');
  t.after(() => { srv.kill(); fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  const tool = async (name, a, tok = other) => {
    const r = await (await fetch(url + '/mcp', { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: a } }) })).json();
    assert.ok(!r.result.isError, r.result.content[0].text); return JSON.parse(r.result.content[0].text);
  };
  return { d, nas, cfg, tool, mine,
    make: (detail, x = {}) => tool('task_create', { title: '測試', detail, acceptance: 'ok', assignee: 'me', ...x }),
    get: id => tool('task_get', { task_id: id }),
    once: (env = {}) => new Promise(r => { const p = spawn(process.execPath, [path.join(HERE, 'runner.mjs'), cf, '--once'], { env: { ...process.env, FAKE_LOG: flog, ...env } }); let o = ''; p.stdout.on('data', c => o += c); p.stderr.on('data', c => o += c); p.on('close', () => r(o)); }),
    sessions: () => JSON.parse(fs.readFileSync(flog + '.sessions', 'utf8')),
    hub: (...x) => new Promise(r => { const c = path.join(d, 'other.json'); fs.writeFileSync(c, JSON.stringify({ mcpServers: { 'ai-hub': { url: url + '/mcp', headers: { Authorization: `Bearer ${other}` } } } }));
      const p = spawn(process.execPath, [path.join(ROOT, 'skill/ai-hub/scripts/hub.mjs'), ...x], { env: { ...process.env, AI_HUB_CONFIG: c, AI_DATA: nas } }); let o = ''; p.stdout.on('data', c => o += c); p.stderr.on('data', c => o += c); p.on('close', () => r(o)); }),
    calls: () => fs.existsSync(flog) ? fs.readFileSync(flog, 'utf8').trim().split('\n').map(JSON.parse) : [],
    state: s => { const f = path.join(cfg.dataDir, 'runner-state.json'); if (s) { fs.mkdirSync(cfg.dataDir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(s)); } return JSON.parse(fs.readFileSync(f, 'utf8')); } };
}
const o = { concurrency: 6 };
/** 假裝 RaiDrive 的舊清單：stale.txt 看不到、short.txt 只有前半段，直到從「任務」逐層列到它所在的資料夾。FAKE_LOCKED 指定的資料夾列了會出錯。 */
const raidrive = (h, env = {}) => {
  const f = path.join(h.d, 'raidrive.mjs');
  fs.writeFileSync(f, `
import fs from 'node:fs'; import path from 'node:path';
const stat = fs.statSync, list = fs.readdirSync, read = fs.readFileSync, listed = new Set();
const old = p => { const f = path.resolve(String(p)); if (!f.includes(path.sep + '任務' + path.sep)) return false; for (let d = path.dirname(f); d !== path.dirname(d); d = path.dirname(d)) { if (!listed.has(d) && d !== process.env.FAKE_LOCKED) return true; if (path.basename(d) === '任務') return false; } return true; };
fs.readdirSync = (p, ...a) => { const d = path.resolve(String(p)); if (d === process.env.FAKE_LOCKED) { fs.writeFileSync(process.env.FAKE_TRIED, d); throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); } listed.add(d); return list(p, ...a); };
fs.statSync = (p, ...a) => { const n = path.basename(String(p)); if (n === 'stale.txt' && old(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); const st = stat(p, ...a); if (n === 'short.txt' && old(p)) st.size = 3; return st; };
fs.readFileSync = (p, ...a) => { const r = read(p, ...a); return path.basename(String(p)) === 'short.txt' && old(p) ? r.subarray(0, 3) : r; };
`);
  return { NODE_OPTIONS: `--import=${pathToFileURL(f)}`, FAKE_TRIED: path.join(h.d, 'tried'), ...env };
};
const put = (h, task, name, text) => { const f = path.join(h.nas, task.folder, '輸入', name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const runnerLog = h => fs.readFileSync(path.join(h.cfg.dataDir, 'runner.log'), 'utf8');
const AGY = path.join(HERE, 'fake-agy.mjs');

test('AI 任務小工具', o, async t => {
  const T = (name, ...x) => t.test(name, ...x);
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
      assert.match(g.messages.at(-1).body, /對話：派工 1 測試/);
      const v = f => c.args[c.args.indexOf(f) + 1];
      assert.equal(c.args[0], '--bg'); assert.equal(v('--name'), '派工 1 測試'); assert.equal(v('--remote-control'), '派工 1 測試', '要看得到對話');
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
    T('檔案看得到但讀不到（還在雲端）：留著不領、不擋後面的，讀得到就自己做', { skip: process.platform === 'win32' && '權限位元在 Windows 沒有作用' }, async t => {
      const h = await setup(t), files = [{ path: '輸入/a.txt', sha256: sha('甲') }];
      const a = await h.make('做', { files }), b = await h.make('做'), f = path.join(h.nas, a.folder, '輸入', 'a.txt');
      fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '甲'); fs.chmodSync(f, 0);
      const log = await h.once();
      assert.equal((await h.get(a.id)).status, 'open'); assert.equal((await h.get(b.id)).status, 'done', log);
      assert.ok(!log.includes('檢查失敗'), log); assert.ok(h.state().waiting[a.id], '要開始計時，太久才會通知');
      fs.chmodSync(f, 0o600); await h.once(); assert.equal((await h.get(a.id)).status, 'done');
    }),
    T('舊清單看不到或只看到一半：列過資料夾就看到，同一輪領取', async t => {
      const h = await setup(t);
      const k = await h.make('做', { files: [{ path: '輸入/stale.txt', sha256: sha('甲') }, { path: '輸入/short.txt', sha256: sha('完整內容') }] });
      put(h, k, 'stale.txt', '甲'); put(h, k, 'short.txt', '完整內容');
      const log = await h.once(raidrive(h));
      assert.equal((await h.get(k.id)).status, 'done', log);
      assert.ok(!log.includes('開始等附件'), log);
    }),
    T('列資料夾失敗：那一件繼續等，其他任務照做', async t => {
      const h = await setup(t);
      const a = await h.make('做', { files: [{ path: '輸入/a.txt', sha256: sha('甲') }] });
      const b = await h.make('做', { files: [{ path: '輸入/stale.txt', sha256: sha('乙') }] });
      put(h, b, 'stale.txt', '乙');
      const env = raidrive(h, { FAKE_LOCKED: path.resolve(h.nas, a.folder) });
      const log = await h.once(env);
      assert.ok(fs.existsSync(env.FAKE_TRIED), '要真的試過那個列不出來的資料夾');
      assert.equal((await h.get(a.id)).status, 'open'); assert.equal((await h.get(b.id)).status, 'done', log);
      assert.ok(!/檢查失敗|意外錯誤/.test(log), log);
    }),
    T('開始等與附件到齊各記一次，不會每輪重複', async t => {
      const h = await setup(t);
      const k = await h.make('做', { files: [{ path: '輸入/a.txt', sha256: sha('甲') }] });
      await h.once(); await h.once();
      const count = re => runnerLog(h).split('\n').filter(l => re.test(l)).length;
      assert.equal(count(new RegExp(`任務 ${k.id} 開始等附件：還沒看到檔案「輸入/a\\.txt」`)), 1, runnerLog(h));
      put(h, k, 'a.txt', '甲'); await h.once(); await h.once();
      assert.equal((await h.get(k.id)).status, 'done');
      assert.equal(count(new RegExp(`任務 ${k.id} 附件到齊，等了 \\d+ 秒`)), 1, runnerLog(h));
      assert.equal(count(/開始等附件/), 1, runnerLog(h));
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
      const h = await setup(t, { timeoutMin: 0.01 }), k = await h.make('MODE:hang'); await h.once();
      const g = await h.get(k.id); assert.equal(g.status, 'blocked'); assert.match(g.messages.at(-1).body, /超過/);
    }),
    T('AI 的檔案蓋不掉摘要，子資料夾與 result.json 不收', async t => {
      const h = await setup(t), k = await h.make('MODE:evil'); await h.once();
      assert.deepEqual(fs.readdirSync(path.join(h.nas, k.folder, '結果')).sort(), ['_摘要.md', '摘要.md'].sort());
      assert.deepEqual(fs.readdirSync(path.join(h.nas, k.folder)).sort(), ['任務.md', '結果'].sort());
    }),
    T('Antigravity 開在 App 對話裡，讀得到正式文件的副本；系統區放不進任務', async t => {
      const h = await setup(t, {}, { kind: 'antigravity', bin: AGY, app: true }); const src = path.join(h.nas, 'Claude', 'a.txt');
      fs.mkdirSync(path.dirname(src)); fs.writeFileSync(src, '報價');
      const k = await h.make('做', { files: [{ path: 'Claude/a.txt', sha256: sha('報價') }] });
      const f = await h.make('做', { full: true }); const log = await h.once();
      const g = await h.get(k.id); assert.equal(g.status, 'done', log); assert.match(g.messages.at(-1).body, /App 做完[^]*對話：派工 1/);
      assert.equal(fs.readFileSync(path.join(h.nas, k.folder, '結果', 'r.md'), 'utf8'), '報價'); assert.equal(fs.readFileSync(src, 'utf8'), '報價');
      assert.match(h.calls().find(c => c.cmd === 'start').p, /不能寫入、修改[^]*尤其是共用資料夾裡的原檔/);
      assert.equal((await h.get(f.id)).status, 'open'); assert.match(log, /派錯對象/);
      await assert.rejects(h.make('做', { files: [{ path: 'AI-Hub/系統/備份/hub.db', sha256: sha('x') }] }), /系統區/);
    }),
    T('沒開 allowFull：要執行指令的任務只通知一次，不執行', async t => {
      const h = await setup(t, { allowFull: undefined }), k = await h.make('做', { full: true });
      assert.match(await h.once(), /需要你處理/); assert.doesNotMatch(await h.once(), /需要你處理/);
      assert.equal((await h.get(k.id)).status, 'open'); assert.equal(h.calls().length, 0);
    }),
    T('Antigravity 沒設 app：只在背景唯讀執行，不開 App 對話', async t => {
      const h = await setup(t, {}, { kind: 'antigravity', bin: AGY }), k = await h.make('做'); await h.once();
      const g = await h.get(k.id); assert.equal(g.status, 'done'); assert.doesNotMatch(g.messages.at(-1).body, /App 沒開/);
      assert.deepEqual(h.calls().map(c => c.cmd).filter(c => c !== 'usage'), ['ask']);
    }),
    T('Antigravity 拿不到 protect 列的資料夾', async t => {
      const h = await setup(t, { protect: ['Private'] }, { kind: 'antigravity', bin: AGY });
      fs.mkdirSync(path.join(h.nas, 'Private')); fs.writeFileSync(path.join(h.nas, 'Private', 'a.txt'), '報價');
      const k = await h.make('做', { files: [{ path: 'private/a.txt', sha256: sha('報價') }] }); await h.once();
      const g = await h.get(k.id); assert.equal(g.status, 'blocked'); assert.match(g.messages.at(-1).body, /禁讀區/);
      assert.ok(!fs.existsSync(h.cfg.workDir), '檔案根本不該被複製出來');
    }),
    T('派工指定模型與強度：Claude 照用，沒指定就用設定檔的', async t => {
      const h = await setup(t); await h.make('做', { model: 'opus', effort: 'high' }); await h.make('做'); await h.once(); await h.once();
      const [a, b] = h.calls().map(c => c.args), v = (x, f) => x[x.indexOf(f) + 1];
      assert.equal(v(a, '--model'), 'opus'); assert.equal(v(a, '--effort'), 'high');
      assert.equal(v(b, '--model'), 'x'); assert.ok(!b.includes('--effort'));
    }),
    T('Antigravity 指定模型或強度：不開 App（會默默換模型），改走 CLI', async t => {
      const h = await setup(t, {}, { kind: 'antigravity', bin: AGY, app: true, model: 'gemini-4-carbon-medium' });
      await h.make('做', { effort: 'high' }); await h.make('做', { model: 'gemini-4-neon-low' }); await h.once(); await h.once();
      const asks = h.calls().filter(c => c.cmd === 'ask').map(c => c.a[c.a.indexOf('--model') + 1]);
      assert.deepEqual(asks, ['gemini-4-carbon-high', 'gemini-4-neon-low']); assert.ok(!h.calls().some(c => c.cmd === 'start'));
    }),
    T('討論：第 1 輪互相看不到，第 2 輪才拿到彼此的意見，中斷後能接著做', async t => {
      const h = await setup(t), paste = path.join(h.d, 'ChatGPT.md'); fs.writeFileSync(paste, '貼上的看法');
      let o = await h.hub('discuss', '--title', '選A：或B', '--topic', '選哪個', '--with', 'me:opus:high,me', '--opinion', paste, '--minutes', '0');
      const dir = /討論資料夾：(.+)/.exec(o)[1]; assert.match(o, /還在等 A（me）、B（me）/);
      await h.once(); await h.once(); assert.equal(h.calls().length, 2);
      for (const c of h.calls()) { assert.deepEqual(c.inputs, []); assert.doesNotMatch(c.p, /貼上的看法|ChatGPT/); }
      assert.equal(h.calls()[0].args[h.calls()[0].args.indexOf('--model') + 1], 'opus');
      await h.hub('discuss-next', dir, '--minutes', '0'); await h.hub('discuss-next', dir, '--minutes', '0'); await h.once(); await h.once(); await h.once();
      assert.equal(h.calls().length, 4, '重複執行 discuss-next 不能重複開單');
      const c = h.calls()[2]; assert.deepEqual(c.inputs.sort(), ['第1輪_A.md', '第1輪_B.md', '第1輪_C.md']); assert.match(c.p, /你是參加者 A/); assert.doesNotMatch(c.p, /ChatGPT/, '不透露別人是誰，避免看品牌下判斷');
      o = await h.hub('discuss-next', dir); assert.match(o, /討論完成，共 2 輪/);
      await h.hub('discuss-close', dir, '選 A'); assert.match(fs.readFileSync(path.join(dir, '結論.md'), 'utf8'), /選 A/);
      for (const id of [1, 2, 3, 4]) assert.equal((await h.get(id)).status, 'closed');
    }),
    T('討論有人卡住：停下來說明，略過後剩一人就不再繼續', async t => {
      const h = await setup(t), o = await h.hub('discuss', '--title', 'x', '--topic', 'MODE:blocked', '--with', 'me,me', '--minutes', '0'), dir = /討論資料夾：(.+)/.exec(o)[1];
      await h.once(); await h.once(); assert.match(await h.hub('discuss-next', dir), /沒完成[^]*缺少規則[^]*--skip/);
      assert.match(await h.hub('discuss-next', dir, '--skip'), /剩下不到兩個參加者/); assert.equal(h.calls().length, 2);
      assert.match(await h.hub('discuss', '--title', 'x', '--topic', 'y', '--with', 'me'), /至少要兩個/);
      assert.match(await h.hub('discuss', '--title', 'x', '--topic', 'y', '--with', 'me,nobody'), /沒有成員/);
    }),
    T('Codex：唯讀沙箱、不讀個人設定、不上網，模型與強度照任務', async t => {
      const h = await setup(t, {}, { kind: 'codex', binArgs: [path.join(HERE, 'fake-codex.mjs')], model: '' }), k = await h.make('做', { model: 'gpt-x', effort: 'high' }), log = await h.once();
      const g = await h.get(k.id); assert.equal(g.status, 'done', log); assert.match(g.messages.at(-1).body, /Codex 做完[^]*模型 gpt-x，輸入 5、輸出 7/);
      const [c] = h.calls(), v = f => c.args[c.args.indexOf(f) + 1]; assert.equal(v('--sandbox'), 'read-only'); assert.equal(v('--model'), 'gpt-x');
      for (const x of ['--ignore-user-config', '--ephemeral', 'web_search="disabled"', 'model_reasoning_effort="high"']) assert.ok(c.args.includes(x), x);
      assert.ok(!JSON.stringify(c).includes(h.mine), 'AI 不該拿到金鑰');
    }),
    T('回答語言照設定檔；遠端控制可以關', async t => {
      const h = await setup(t, { languageRule: 'Always answer in English.', remoteControl: false }); await h.make('做'); await h.make('做', { full: true }); await h.once(); await h.once();
      const [a, b] = h.calls().map(c => c.args), v = (x, f) => x[x.indexOf(f) + 1];
      for (const sys of [v(a, '--system-prompt'), v(b, '--append-system-prompt')]) { assert.match(sys, /Always answer in English\./); assert.doesNotMatch(sys, /一律用台灣繁體中文/); }
      assert.ok(![...a, ...b].includes('--remote-control'));
    }),
    T('Antigravity App 沒開：改在背景做完，並註明', async t => {
      const h = await setup(t, {}, { kind: 'antigravity', bin: AGY, app: true }), k = await h.make('做'); await h.once({ FAKE_APP: 'off' });
      const g = await h.get(k.id); assert.equal(g.status, 'done'); assert.match(g.messages.at(-1).body, /背景做完[^]*App 沒開/); assert.doesNotMatch(g.messages.at(-1).body, /對話：/);
      assert.ok(h.calls().find(c => c.cmd === 'ask').a.join().includes('系統'), '保護區要帶進去');
    }),
    T('Antigravity 沒交結果：不重開第二個對話', async t => {
      const h = await setup(t, {}, { kind: 'antigravity', bin: AGY, app: true }), k = await h.make('MODE:silent'); await h.once();
      assert.equal((await h.get(k.id)).status, 'blocked'); assert.equal(h.calls().filter(c => c.cmd === 'start').length, 1);
    }),
    T('Gemini 額度不足就不領', async t => {
      const h = await setup(t, {}, { kind: 'antigravity', bin: AGY, app: true }), k = await h.make('做'); await h.once({ FAKE_PCT: '19' });
      assert.equal((await h.get(k.id)).status, 'open');
    }),
    T('對話停下來等人回答：通知使用者，回答後接著完成', async t => {
      const h = await setup(t), k = await h.make('MODE:ask'); const log = await h.once();
      assert.match(log, /在對話裡等你回答/); assert.equal((await h.get(k.id)).status, 'done'); assert.equal(h.calls().length, 1);
    }),
    T('對話停了沒交結果，或結果格式不對：不當成完成', async t => {
      const h = await setup(t);
      for (const mode of ['silent', 'garbage']) { const k = await h.make(`MODE:${mode}`); await h.once(); assert.equal((await h.get(k.id)).status, 'blocked'); }
      assert.equal(h.calls().length, 4);
    }),
    T('小工具重開後接回同一個對話，不重做', async t => {
      const h = await setup(t), k = await h.make('做', { full: true }); await h.tool('task_claim', { task_id: k.id }, h.mine);
      const dir = path.join(h.cfg.workDir, '1'); fs.mkdirSync(path.join(dir, 'output'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'output', 'result.json'), JSON.stringify({ status: 'done', summary: '早就做完' }));
      h.state({ running: { member: 'me', task: k, tries: 1, handle: { kind: 'claude', id: 's9', dir } } }); await h.once();
      const g = await h.get(k.id); assert.equal(g.status, 'done'); assert.match(g.messages.at(-1).body, /早就做完/); assert.equal(h.calls().length, 0);
    }),
    T('只留最近幾個對話開著，更早的停掉並清掉工作資料夾', async t => {
      const h = await setup(t, { keepSessions: 1 }); await h.make('做'); await h.make('做'); await h.once(); await h.once();
      assert.deepEqual(h.state().sessions.map(x => x.id), ['s2']); assert.deepEqual(fs.readdirSync(h.cfg.workDir), ['2']);
      assert.equal(h.sessions().find(x => x.id === 's1').state, 'stopped');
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
    T('要執行指令的任務：直接用完整版執行，保留權限檢查，做出來的檔案一起存', async t => {
      const h = await setup(t), k = await h.make('MODE:output', { full: true }), light = await h.make('做');
      const log = await h.once(); await h.once();
      assert.equal((await h.get(k.id)).status, 'done', log); assert.ok(fs.existsSync(path.join(h.nas, k.folder, '結果', '簡報.pptx')));
      const [a, b] = h.calls().map(c => c.args); assert.equal((await h.get(light.id)).status, 'done');
      assert.equal(a[a.indexOf('--permission-mode') + 1], 'auto'); assert.ok(!a.includes('--tools'));
      assert.equal(a[a.indexOf('--disallowedTools') + 1], 'mcp__ai-hub', '不能自己開新任務造成連鎖');
      assert.equal(b[b.indexOf('--permission-mode') + 1], 'dontAsk'); assert.equal(b[b.indexOf('--allowedTools') + 1], 'Edit(output/**)', '一般任務只能寫自己的 output');
      assert.equal(b[b.indexOf('--tools') + 1], 'Read,Grep,Glob,Write');
      assert.ok(![...a, ...b].join().includes('bypassPermissions'));
    }),
    T('舊寫法 auto=false 也會直接執行', async t => {
      const h = await setup(t), k = await h.make('做', { auto: false, data_class: 'general' }); await h.once();
      assert.equal((await h.get(k.id)).status, 'done');
    }),
    T('要執行指令的任務失敗或中斷都不重做，避免同一件事改兩次', async t => {
      const h = await setup(t), k = await h.make('MODE:crash', { full: true }); await h.once();
      assert.equal((await h.get(k.id)).status, 'blocked'); assert.equal(h.calls().length, 1);
      const j = await h.make('做', { full: true }); await h.tool('task_claim', { task_id: j.id }, h.mine);
      h.state({ running: { member: 'me', task: j, tries: 1 } }); await h.once();
      const g = await h.get(j.id); assert.equal(g.status, 'blocked'); assert.match(g.messages.at(-1).body, /先檢查/); assert.equal(h.calls().length, 1);
    }),
    T('卡住後補資料：退回時的留言會帶給 AI', async t => {
      const h = await setup(t), k = await h.make('MODE:blocked'); await h.once();
      await h.tool('task_update', { task_id: k.id, status: 'open', note: '埠號是 1234' }); await h.once();
      assert.doesNotMatch(h.calls()[0].p, /1234/); assert.match(h.calls()[1].p, /補充資料[^]*埠號是 1234/);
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
