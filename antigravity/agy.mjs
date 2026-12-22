#!/usr/bin/env node
// 以無頭模式呼叫 Google Antigravity 的 agy CLI：同步、JSON 回傳、模型釘死、預設唯讀。
// 只用 Node 內建模組；外部程式一律以 argv 陣列呼叫，不經 shell。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';

// 選用的本機設定：和這支程式同一層的 local.json（不進版控）
//   { "agyBin": "agy 完整路徑", "protect": ["一律禁止讀寫的資料夾", ...] }
const SKILL_DIR = path.dirname(fileURLToPath(import.meta.url));
const LOCAL = (() => { try { return JSON.parse(fs.readFileSync(path.join(SKILL_DIR, 'local.json'), 'utf8')); } catch { return {}; } })();

function die(msg, code = 1) { console.error(`[agy] ${msg}`); process.exit(code); }
function out(obj) { console.log(JSON.stringify(obj, null, 1)); }

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t.startsWith('--')) {
      const [k, v] = t.slice(2).split(/=(.*)/s);
      const val = v !== undefined ? v : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true);
      if (k === 'add-dir') (a['add-dir'] ||= []).push(val); else a[k] = val;
    } else a._.push(t);
  }
  return a;
}

// 時間長度：1800（秒）、90s、30m、2h 都接受；不合法直接報錯，不默默變成 NaN。
function parseDuration(v, name) {
  const m = /^(\d+(?:\.\d+)?)(s|m|h)?$/.exec(String(v).trim());
  if (!m) die(`${name} 的值「${v}」看不懂，請用 1800、90s、30m 或 2h 這類寫法。`);
  return Math.round(Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2] || 's'] * 1000);
}

function readPrompt(a) {
  if (a['prompt-file']) return fs.readFileSync(a['prompt-file'], 'utf8');
  if (typeof a.prompt === 'string') return a.prompt;
  die('需要 --prompt-file <檔案> 或 --prompt "<文字>"');
}

// ---------- agy CLI ----------
function findAgy(soft = false) {
  const c = [process.env.AGY_BIN, LOCAL.agyBin,
    IS_WIN ? path.join(process.env.LOCALAPPDATA || '', 'agy', 'bin', 'agy.exe') : null,
    path.join(HOME, '.local', 'bin', 'agy'), '/usr/local/bin/agy', '/opt/homebrew/bin/agy'].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  if (soft) return null;
  die('找不到 agy CLI。安裝：Windows 下載 https://antigravity.google/cli/install.ps1 審閱後執行；macOS 用 install.sh。或設環境變數 AGY_BIN。');
}

function run(bin, args, { timeoutMs = 0, input } = {}) {
  return new Promise((resolve) => {
    const p = spawn(bin, args, { windowsHide: true });
    let so = '', se = '', killed = false;
    p.stdout.on('data', d => so += d); p.stderr.on('data', d => se += d);
    const t = timeoutMs ? setTimeout(() => { killed = true; p.kill(); }, timeoutMs) : null;
    if (input !== undefined) p.stdin.end(input); else p.stdin.end();
    p.on('close', code => { if (t) clearTimeout(t); resolve({ code, so, se, killed }); });
    p.on('error', e => { if (t) clearTimeout(t); resolve({ code: -1, so, se: se + String(e), killed }); });
  });
}

const slash = p => path.resolve(p).replace(/\\/g, '/');

// 受保護路徑：預設清單永遠保留，--protect 只能「再加」，不能取代。
function protectList(a) {
  if (a.protect === true) die('--protect 後面要接路徑（多個用 ; 分隔）');
  return [...new Set([
    ...(LOCAL.protect || []),
    ...(a.protect ? String(a.protect).split(';').map(s => s.trim()).filter(Boolean) : []),
    path.join(HOME, '.claude'),
  ].map(slash))];
}
const inside = (child, parent) => (child + '/').toLowerCase().startsWith(parent.toLowerCase().replace(/\/?$/, '/'));

// 事後檢查：執行期間保護區內有沒有檔案被改。~/.claude 底下的對話紀錄、記憶隨時在變，只看會改變 Claude 行為的部分。
function changedSince(protect, t0) {
  const claudeHome = slash(path.join(HOME, '.claude'));
  const targets = protect.flatMap(p => p === claudeHome
    ? ['skills', 'agents', 'commands', 'hooks', 'CLAUDE.md', 'settings.json', 'settings.local.json'].map(x => path.join(p, x))
    : [p]);
  const hits = [];
  const walk = f => {
    let st; try { st = fs.statSync(f); } catch { return; }
    if (st.isDirectory()) {
      if (/[\\/](node_modules|\.git|#recycle)$/.test(f)) return;
      if (st.mtimeMs >= t0 && hits.length < 50) hits.push(slash(f) + '/');   // 新建或刪除檔案時資料夾時間會變
      let es = []; try { es = fs.readdirSync(f); } catch { }
      for (const e of es) walk(path.join(f, e));
    } else if (st.mtimeMs >= t0 && hits.length < 50) hits.push(slash(f));
  };
  for (const t of targets) walk(t);
  return hits;
}

// 一律禁讀：憑證、設定與個人資料夾（App 的全域設定允許讀工作區外的檔，session 層級關不掉，只能列黑名單）。
const SECRET_DIRS = ['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.gemini', '.claude', '.config', '.git-credentials', '.npmrc',
  'Desktop', 'Documents', 'Downloads',
  ...(IS_WIN ? ['AppData'] : ['Library/Keychains', 'Library/Cookies', 'Library/Application Support', 'Library/Mail', 'Library/Messages'])];

async function cmdAsk(a) {
  const agy = findAgy();
  if (!a.model) die('ask 一定要指定 --model（例：gemini-4-carbon-medium）。清單：node agy.mjs models');
  if (!a.out) die('ask 一定要指定 --out <交接資料夾>/結果.json');
  const prompt = readPrompt(a);
  if (prompt.length > 24000) die(`prompt 太長（${prompt.length} 字）。把長內容存成檔案，prompt 裡只寫「讀取 <路徑>」。`);
  const printTimeout = a.timeout || '20m';
  const timeoutMs = parseDuration(printTimeout, '--timeout');

  // 權限（2026/12/12 實測，agy 1.5.29；deny 規則對含空白路徑與子資料夾都有效）：
  //   讀：App 全域設定允許讀工作區外的檔，session 關不掉 → 改用黑名單：SECRET_DIRS 與保護清單禁讀。
  //       要讀保護區裡的原檔，必須明確 --add-dir 該資料夾（等於 Claude 決定交出原檔），該保護路徑的禁讀才會拿掉。
  //   寫：read（預設）全部禁止；write 用 allow 規則開放 --write-dir，保護清單禁止；其他位置擋不住，靠事後檢查。
  //   終端機指令、網頁讀取、瀏覽器、下載、MCP 一律禁止（--allow-commands 才開終端機）。
  const handoff = path.dirname(path.resolve(a.out));
  fs.mkdirSync(handoff, { recursive: true });
  const access = a.access || 'read';
  const addDirs = (a['add-dir'] || []).map(slash);
  const workDirs = [slash(handoff), ...addDirs];
  const perms = { allow: [], deny: ['read_url(*)', 'execute_url(*)', 'download_url(*)', 'mcp(*)'] };
  const protect = protectList(a);
  let checkProtect = [];
  if (access === 'read') perms.deny.push('write_file(*)');
  else if (access === 'write') {
    if (!a['write-dir']) die('--access write 一定要給 --write-dir <交接資料夾>');
    if (!LOCAL.protect) die('還沒設 local.json 的 protect（要保護的資料夾），不能開放寫入。');
    const wd = slash(a['write-dir']);
    if (protect.some(p => inside(wd, p))) die(`--write-dir ${wd} 在保護區裡，不能寫。`);
    fs.mkdirSync(wd, { recursive: true });
    workDirs.push(wd);
    perms.allow.push(`write_file(${wd})`);   // RaiDrive 等網路磁碟上的交接資料夾，沒有這條會被當成「要問」而整輪不產出
    for (const p of protect) perms.deny.push(`write_file(${p})`);
    checkProtect = protect;
  } else die('--access 只能是 read 或 write');
  if (!a['allow-commands']) perms.deny.push('command(*)');
  const originals = protect.filter(p => addDirs.some(d => inside(d, p)));   // Claude 明確交出的原檔資料夾
  for (const p of [...SECRET_DIRS.map(d => slash(path.join(HOME, d))), ...protect])
    if (!originals.includes(p) && !workDirs.some(w => inside(w, p))) perms.deny.push(`read_file(${p})`);

  // settings 走暫存檔，不放命令列（命令列長度有上限，程序清單也看得到）。
  const settingsFile = path.join(os.tmpdir(), `agy-settings-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(settingsFile, JSON.stringify({ permissions: perms }), 'utf8');
  const args = ['-p', prompt, '--model', a.model, '--output-format', 'json',
    '--settings', settingsFile, '--disable-slash-commands', '--print-timeout', printTimeout];
  if (a.mode) args.push('--mode', a.mode);
  if (a.schema) args.push('--json-schema', a.schema);
  if (a.effort) args.push('--effort', a.effort);
  for (const d of [...new Set(workDirs)]) args.push('--add-dir', d);

  const t0 = Date.now();
  const r = await run(agy, args, { timeoutMs: timeoutMs + 120000 });   // agy 自己的逾時加 2 分鐘當保險
  try { fs.unlinkSync(settingsFile); } catch { }
  const secs = Math.round((Date.now() - t0) / 1000);
  const violations = checkProtect.length ? changedSince(checkProtect, t0) : [];
  let env;
  try { env = JSON.parse(r.so.trim().split(/\r?\n/).pop()); }
  catch {
    fs.writeFileSync(a.out + '.raw.txt', r.so + '\n--- stderr ---\n' + r.se);
    const why = r.killed ? `超過 ${printTimeout}+2m 被腳本中止` : r.code === -1 ? `無法啟動 agy：${r.se.trim().split(/\r?\n/).pop()}` : `exit ${r.code}`;
    if (violations.length) console.error(`[agy] 注意：保護區在執行期間有變動：\n  ${violations.join('\n  ')}`);
    die(`agy 沒回 JSON（${why}，${secs}s）。原始輸出存在 ${a.out}.raw.txt`);
  }
  // SUCCESS 不代表有產出：工具被擋時 agy 仍回 SUCCESS 但內容是空的（2026/12/11 實測）。
  const empty = !String(env.response || '').trim() && !env.structured_output;
  const schemaMissing = a.schema && !env.structured_output;
  if (env.status === 'SUCCESS' && (empty || schemaMissing)) env.status = 'EMPTY';
  if (violations.length) env.status = 'PROTECT_VIOLATION';
  env._delegate = { channel: 'agy', model: a.model, access, workspace: [...new Set(workDirs)], originals_readable: originals.length ? originals : undefined, permissions: perms,
    protect_changed: violations.length ? violations : undefined, secs, at: new Date().toISOString(),
    stderr_tail: r.se.split(/\r?\n/).filter(Boolean).slice(-8) };
  fs.writeFileSync(a.out, JSON.stringify(env, null, 1), 'utf8');
  const denied = [...env._delegate.stderr_tail, ...String(env.response || '').split(/\r?\n/)]
    .filter(l => /denied|not allowed|approval|權限拒絕/i.test(l)).slice(0, 5);
  out({ status: env.status, model: a.model, access, secs, usage: env.usage, out: path.resolve(a.out),
    originals_readable: originals.length ? originals : undefined,
    error: env.error, soft_denied: denied.length ? denied : undefined,
    protect_changed: violations.length ? violations : undefined,
    preview: a.quiet ? undefined : (env.structured_output ? '[structured_output 已寫入 out]' : String(env.response || '').slice(0, 1500)) });
  process.exit(env.status === 'SUCCESS' ? 0 : 2);
}

async function passthrough(sub) { const r = await run(findAgy(), [sub]); process.stdout.write(r.so || r.se); process.exit(r.code); }

const a = parseArgs(process.argv.slice(2));
const cmd = a._.shift();
const table = { ask: cmdAsk, models: () => passthrough('models'), usage: () => passthrough('usage'),
  config: () => out({ local: LOCAL, agy: findAgy(true) }) };
if (!table[cmd]) {
  console.log(`用法：node agy.mjs <指令>
  ask     --model M --out <工作資料夾>/結果.json (--prompt-file f | --prompt "…") [--schema s.json]
          [--add-dir 另一個可讀資料夾]… [--protect "再加的禁讀路徑;…"] [--access read|write --write-dir D]
          [--allow-commands] [--effort e] [--timeout 20m] [--quiet]
  models  usage  config`);
  process.exit(cmd ? 1 : 0);
}
try { await table[cmd](a); } catch (e) { die(e.message); }
