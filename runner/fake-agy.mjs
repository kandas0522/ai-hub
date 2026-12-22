// 測試用的假 agy.mjs：FAKE_APP=off 代表 Antigravity App 沒開
import fs from 'node:fs';
import path from 'node:path';
const [cmd, ...a] = process.argv.slice(2), arg = k => a[a.indexOf(k) + 1], LOG = process.env.FAKE_LOG;
fs.appendFileSync(LOG, JSON.stringify({ cmd, a, p: a.includes('--prompt-file') ? fs.readFileSync(arg('--prompt-file'), 'utf8') : '' }) + '\n');
const input = d => { const f = path.join(d, 'input', 'a.txt'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '無'; };
if (cmd === 'usage') console.log(`Gemini Models\tFive Hour Limit Remaining\t${process.env.FAKE_PCT || 90}%`);
if (cmd === 'start') { if (process.env.FAKE_APP === 'off') { console.error('App 沒在執行'); process.exit(1); } console.log(JSON.stringify({ conversationId: 'c1' })); }
if (cmd === 'wait') {
  const done = arg('--done'), d = path.dirname(path.dirname(done));
  if (fs.readFileSync(path.join(d, 'prompt.md'), 'utf8').includes('MODE:silent')) { console.log('stopped_without_done'); process.exit(3); }
  fs.writeFileSync(path.join(d, 'output', 'r.md'), input(d)); fs.writeFileSync(done, JSON.stringify({ status: 'done', summary: 'App 做完' }));
}
if (cmd === 'ask') fs.writeFileSync(arg('--out'), JSON.stringify({ structured_output: { status: 'done', summary: '背景做完', files: [{ name: 'r.md', content: input(process.cwd()) }] } }));
