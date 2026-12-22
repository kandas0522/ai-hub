// 測試用的假 Claude：支援 --bg、agents、stop。依任務內容決定行為，並記錄被叫了幾次
import fs from 'node:fs';
import path from 'node:path';
const LOG = process.env.FAKE_LOG, DB = LOG + '.sessions', argv = process.argv.slice(2);
const load = () => fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : [];
const store = s => fs.writeFileSync(DB, JSON.stringify(s));
const result = (dir, o, files = {}) => {
  for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'output', n), c);
  fs.writeFileSync(path.join(dir, 'output', 'result.json'), typeof o === 'string' ? o : JSON.stringify(o));
};
if (argv[0] === 'agents') {
  const s = load();
  for (const x of s) if (x.waits && !--x.waits) { x.state = 'done'; delete x.status; result(x.cwd, { status: 'done', summary: '答完了' }); }
  store(s); console.log(JSON.stringify(s)); process.exit(0);
}
if (argv[0] === 'stop') { store(load().map(x => x.id === argv[1] ? { ...x, state: 'stopped' } : x)); process.exit(0); }

const p = fs.readFileSync('任務單.md', 'utf8');
fs.appendFileSync(LOG, JSON.stringify({ args: argv, cwd: process.cwd(), p, inputs: fs.readdirSync('input') }) + '\n');
const calls = fs.readFileSync(LOG, 'utf8').trim().split('\n').length;
if (p.includes('MODE:crash') || (p.includes('MODE:flaky') && calls === 1)) process.exit(1);
const s = { id: `s${calls}`, sessionId: `s${calls}`, cwd: process.cwd(), name: argv[argv.indexOf('--name') + 1], state: 'done' };
if (p.includes('MODE:hang')) s.state = 'working';
else if (p.includes('MODE:silent')) s.state = 'done';
else if (p.includes('MODE:ask')) Object.assign(s, { state: 'blocked', status: 'waiting', waits: 3 });
else if (p.includes('MODE:blocked')) result('.', { status: 'blocked', summary: '缺少規則' });
else if (p.includes('MODE:garbage')) result('.', '完成了！');
else if (p.includes('MODE:evil')) { fs.mkdirSync('output/子資料夾'); result('.', { status: 'done', summary: 's' }, { '摘要.md': '想蓋掉' }); }
else if (p.includes('MODE:output')) result('.', { status: 'done', summary: 's' }, { '簡報.pptx': 'bin' });
else result('.', { status: 'done', summary: '完成' }, { '成果.md': fs.existsSync('input/a.txt') ? fs.readFileSync('input/a.txt', 'utf8') : '無' });
store([...load(), s]);
console.log(`backgrounded · ${s.id} · ${s.name}`);
