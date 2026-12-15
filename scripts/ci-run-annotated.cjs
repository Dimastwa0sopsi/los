'use strict';
// Keep regular streamed logs and surface the tail as a GitHub annotation when
// a browser check fails. These checks run only against disposable local data.
const { spawn } = require('node:child_process');
const name = process.argv[2];
if (!/^check:[a-z0-9-]+$/.test(name || '')) {
  console.error('Expected an npm check script name');
  process.exit(1);
}
const child = spawn('npm', ['run', name], { stdio: ['ignore', 'pipe', 'pipe'] });
let tail = '', failedToStart = false;
for (const [stream, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
  stream.setEncoding('utf8');
  stream.on('data', text => {
    target.write(text);
    tail = (tail + text).slice(-10000);
  });
}
child.on('error', error => {
  failedToStart = true;
  console.error('Could not start check:', error.message);
  process.exitCode = 1;
});
child.on('close', (code, signal) => {
  if (failedToStart) return;
  if (code === 0) return;
  const message = (tail || `Check exited: ${signal || code}`)
    .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::error title=${name}::${message}`);
  process.exitCode = code || 1;
});
