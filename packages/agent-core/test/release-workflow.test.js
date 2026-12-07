const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WORKFLOW_PATH = path.resolve(
  __dirname,
  '../../../.github/workflows/push-app-update.yml'
);
const RUN_HEADER_RE = /^(\s*)run:\s*\|/;
const ASSIGN_RE = /^\s*([A-Z][A-Z0-9_]*)=/gm;
const EXEC_ENV_RE =
  /-e\s+[A-Z][A-Z0-9_]*=['"]?\$\{?([A-Z][A-Z0-9_]*)\}?/g;

function readWorkflow() {
  return fs.readFileSync(WORKFLOW_PATH, 'utf8');
}

function extractRunBlocks(yaml) {
  const blocks = [];
  let current = null;
  for (const line of yaml.split('\n')) {
    const header = RUN_HEADER_RE.exec(line);
    if (header) {
      current = { indent: header[1].length, lines: [] };
      blocks.push(current);
      continue;
    }
    if (!current || line.trim() === '') {
      continue;
    }
    const indent = /^\s*/.exec(line)[0].length;
    if (indent <= current.indent) {
      current = null;
      continue;
    }
    current.lines.push(line);
  }
  return blocks.map((block) => block.lines.join('\n'));
}

function assignedVars(block, yaml) {
  const jobEnv = [...yaml.matchAll(/^    env:\n((?:      [A-Z0-9_]+:.*\n)+)/gm)]
    .flatMap((match) => [...match[1].matchAll(/^      ([A-Z0-9_]+):/gm)])
    .map((match) => match[1]);
  return new Set([
    ...jobEnv,
    ...[...block.matchAll(ASSIGN_RE)].map((match) => match[1])
  ]);
}

function decodeScript(block, varName) {
  const pattern = new RegExp(`${varName}='([A-Za-z0-9+/=]+)'`);
  const match = pattern.exec(block);
  assert.ok(match, `${varName} must be assigned single-line base64`);
  const source = Buffer.from(match[1], 'base64').toString('utf8');
  assert.ok(source.length > 150, `${varName} decoded script is too short`);
  return source;
}

test('docker compose exec -e only references defined variables', () => {
  const yaml = readWorkflow();
  for (const block of extractRunBlocks(yaml)) {
    const assigned = assignedVars(block, yaml);
    const refs = [...block.matchAll(EXEC_ENV_RE)].map((match) => match[1]);
    for (const name of refs) {
      assert.ok(
        assigned.has(name),
        `docker compose exec references unassigned shell variable $${name}`
      );
    }
  }
});

test('embedded upload scripts post real payloads and check status', () => {
  const yaml = readWorkflow();
  const apkBlock = extractRunBlocks(yaml).find((block) =>
    block.includes('RELEASE_SCRIPT_B64=')
  );
  const cliBlock = extractRunBlocks(yaml).find((block) =>
    block.includes('CLI_SCRIPT_B64=')
  );
  assert.ok(apkBlock, 'APK upload step must exist');
  assert.ok(cliBlock, 'CLI upload step must exist');
  const cases = [
    [apkBlock, 'RELEASE_SCRIPT_B64', '/v1/app/releases'],
    [cliBlock, 'CLI_SCRIPT_B64', '/v1/cli/releases']
  ];
  for (const [block, name, endpoint] of cases) {
    const source = decodeScript(block, name);
    assert.ok(source.includes('httpx.post('), `${name} must send HTTP POST`);
    assert.ok(source.includes(endpoint), `${name} must target ${endpoint}`);
    assert.ok(
      source.includes('raise_for_status()'),
      `${name} must fail on HTTP errors`
    );
  }
});

test('serializes with production deploys and verifies live versions after upload', () => {
  const yaml = readWorkflow();
  assert.match(yaml, /concurrency:\s*\n\s*group:\s*pocket-production/);
  assert.match(yaml, /cancel-in-progress:\s*false/);
  const verifyBlock = extractRunBlocks(yaml).find((block) =>
    block.includes('VERIFY_SCRIPT_B64=')
  );
  assert.ok(verifyBlock, 'post-upload verification step must exist');
  const source = decodeScript(verifyBlock, 'VERIFY_SCRIPT_B64');
  assert.ok(
    source.includes('/v1/app/latest'),
    'verification must read back /v1/app/latest'
  );
  assert.ok(
    source.includes('version_name') && source.includes('sha256'),
    'verification must compare live version_name and sha256'
  );
  assert.ok(
    source.includes('/v1/cli/pocket.pyz'),
    'verification must read back /v1/cli/pocket.pyz when CLI was uploaded'
  );
});
