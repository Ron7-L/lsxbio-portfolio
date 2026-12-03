import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer, get} from 'node:http';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {openStore} from '../lib/store.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));

async function freePort() {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const {port} = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

function loginPageStatus(port) {
  return new Promise((resolve, reject) => {
    const headers = {host:'admin.lsxbio.com', 'x-forwarded-proto':'https'};
    get({hostname:'127.0.0.1', port, path:'/admin', headers}, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
}

test('managed studio requires a restored archive and stops both origins when the tunnel exits', {timeout:30000}, async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'lsxbio-studio-'));
  t.after(() => rm(directory, {recursive:true, force:true, maxRetries:5}));
  const storage = path.join(directory, '.local');
  const [local, remote] = await Promise.all([freePort(), freePort()]);
  const env = {...process.env, PORT:String(local), REMOTE_ADMIN_PORT:String(remote),
    PORTFOLIO_DATA:storage, CLOUDFLARED_BIN:process.execPath, REMOTE_ADMIN_EMAILS:'studio@example.org',
    RESEND_API_KEY:'test-only', CLOUDFLARE_API_TOKEN:'test-only'};
  const start = () => spawn(process.execPath, [path.join(project, 'server.mjs'), '--with-tunnel'],
    {cwd:directory, env, stdio:'ignore', windowsHide:true});

  const empty = start();
  assert.notEqual((await once(empty, 'close'))[0], 0);
  await assert.rejects(stat(path.join(storage, 'portfolio.sqlite')), {code:'ENOENT'});

  await mkdir(path.join(directory, 'fixtures'));
  await writeFile(path.join(directory, 'fixtures', 'catalog.json'), '[]');
  const store = await openStore(directory, storage);
  store.db.close();
  const config = JSON.parse(await readFile(path.join(project, 'cloudflare', 'wrangler.json'), 'utf8'));
  const credentials = {TunnelID:randomUUID(), AccountTag:config.account_id, TunnelSecret:'fixture'};
  await mkdir(path.join(storage, 'tunnel'));
  await writeFile(path.join(storage, 'tunnel', 'connector.json'), JSON.stringify(credentials));
  await writeFile(path.join(storage, 'admin-password.txt'), 'local-fixture');

  // Node takes the place of cloudflared and runs this fixture as its first argument.
  await writeFile(path.join(directory, 'tunnel'), `
    const fs = require('node:fs');
    const secrets = ['RESEND_API_KEY','CLOUDFLARE_API_TOKEN'].filter(name => name in process.env);
    fs.writeFileSync('ready.tmp', JSON.stringify(secrets));
    fs.renameSync('ready.tmp', 'ready');
    const deadline = Date.now()+15000;
    setInterval(() => { if(fs.existsSync('stop') || Date.now()>deadline) process.exit(23); }, 50);
  `);
  const server = start();
  const exited = once(server, 'close');
  try {
    const ready = path.join(directory, 'ready');
    for (let tries = 0; tries < 150 && server.exitCode === null; tries++) {
      if (await stat(ready).catch(() => null)) break;
      await delay(50);
    }
    assert.deepEqual(JSON.parse(await readFile(ready, 'utf8')), []);
    const response = await fetch('http://127.0.0.1:'+local+'/admin');
    assert.equal(response.status, 200);
    await response.arrayBuffer();
    assert.equal(await loginPageStatus(remote), 200);
    await writeFile(path.join(directory, 'stop'), '');
    assert.equal((await exited)[0], 1);
    await assert.rejects(loginPageStatus(remote), {code:'ECONNREFUSED'});
    await assert.rejects(loginPageStatus(local), {code:'ECONNREFUSED'});
  } finally {
    await writeFile(path.join(directory, 'stop'), '');
    if (server.exitCode === null && server.signalCode === null) server.kill();
    await exited;
  }
});
