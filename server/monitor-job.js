// The uptime monitor (scripts/monitor.mjs) as a scheduled Lambda run, so it
// keeps checking while the laptop is off. server/lambda.js calls this for the
// EventBridge rule server/deploy-lambda.sh creates (every 10 minutes).
//
// The script runs unchanged in a child process (it exits when done). Its state
// file (open alerts, last digest) lives in Firestore between runs, in the
// server-only vp_secrets collection.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { getSecret, putSecret, mergeDocs } = require('../api/admin/_firestore');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'monitor.mjs');
const STATE_DOC = 'monitor-state';
const LIMIT_MS = 270e3; // under the function's 300s, leaving time to save the state

function run(env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT], { env, stdio: 'inherit', timeout: LIMIT_MS, killSignal: 'SIGKILL' });
    child.on('error', reject);
    child.on('close', (code, signal) => resolve(signal || code));
  });
}

module.exports = async function monitorJob({ apiBase, state, stateFile = '/tmp/monitor-state.json' }) {
  if (!apiBase) throw new Error('monitor: apiBase missing from the schedule input');
  try {
    // `state` starts from a given state instead, e.g. the laptop's when moving the monitor here.
    const saved = state ? { json: JSON.stringify(state) } : await getSecret(STATE_DOC);
    if (saved?.json) fs.writeFileSync(stateFile, saved.json);
  } catch (e) {
    // Without its state a run would announce every open problem again. A copy
    // left by an earlier run on this instance will do; otherwise wait.
    if (!fs.existsSync(stateFile)) throw new Error(`monitor: state unavailable, skipping this run: ${e.message}`);
    console.warn('monitor: using the state left on this instance:', e.message);
  }

  const exit = await run({
    PATH: process.env.PATH,
    MONITOR_PRIMARY: '1',
    MONITOR_SECRET: process.env.MONITOR_SECRET,
    MONITOR_EXTRA_HOSTS: process.env.MONITOR_EXTRA_HOSTS || '',
    MONITOR_STATE: stateFile,
    VP_API_BASE: apiBase,
  });

  if (!fs.existsSync(stateFile)) return { exit };
  const json = fs.readFileSync(stateFile, 'utf8');
  const { lastRun } = JSON.parse(json);
  await putSecret(STATE_DOC, { json, savedAt: Date.now() });
  // The dashboard and the backup monitors read the last run from here.
  if (lastRun) await mergeDocs('vp_sites', [{ id: 'laptop', data: { monitor: { ...lastRun, by: 'lambda' } } }]);
  return { exit, lastRun };
};
