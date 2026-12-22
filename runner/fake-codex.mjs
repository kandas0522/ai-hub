// 測試用的假 Codex CLI
import fs from 'node:fs';
let p = ''; for await (const c of process.stdin) p += c;
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, p }) + '\n');
fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], JSON.stringify({ status: 'done', summary: 'Codex 做完', files: [] }));
console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 5, output_tokens: 7 } }));
