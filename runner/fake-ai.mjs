// 測試用的假 AI：依任務內容決定行為，並記錄被叫了幾次
import fs from 'node:fs';
let p = ''; for await (const c of process.stdin) p += c;
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), p, inputs: fs.existsSync('input') ? fs.readdirSync('input') : [] }) + '\n');
const say = (o, extra = {}) => console.log(JSON.stringify({ structured_output: o, usage: { input_tokens: 5, output_tokens: 7 }, ...extra }));
const calls = fs.readFileSync(process.env.FAKE_LOG, 'utf8').trim().split('\n').length;
if (p.includes('MODE:crash')) process.exit(1);
else if (p.includes('MODE:flaky') && calls === 1) process.exit(1);
else if (p.includes('MODE:hang')) await new Promise(r => setTimeout(r, 60000));
else if (p.includes('MODE:blocked')) say({ status: 'blocked', summary: '缺少規則', files: [] });
else if (p.includes('MODE:evil')) say({ status: 'done', summary: 's', files: [{ name: '../../../逃出去.md', content: 'x' }, { name: 'C:\\evil.md', content: 'y' }, { name: '摘要.md', content: '想蓋掉' }] });
else say({ status: 'done', summary: '完成', files: [{ name: '成果.md', content: fs.existsSync('input/a.txt') ? fs.readFileSync('input/a.txt', 'utf8') : '無' }] });
