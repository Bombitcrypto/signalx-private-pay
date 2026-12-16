// Node smoke test for SignalX Private Pay.
// Verifies the real @anomaorg/anoma-app-sdk@2.0.1 surface we depend on:
// WASM init, local keyring creation, Pay Address encode/validate/decode,
// keyring JSON round-trip, and honest reachability of the Anoma endpoints.
// Run: npm run smoke:node   (Node >= 22)

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

// Node's fetch cannot read file:// URLs, which wasm-bindgen uses to load
// its .wasm in Node. Serve those from disk; everything else uses real fetch.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
  if (url && url.startsWith('file://') && url.endsWith('.wasm')) {
    const bytes = await readFile(fileURLToPath(url));
    return new Response(bytes, { headers: { 'content-type': 'application/wasm' } });
  }
  return realFetch(input, init);
};

const sdk = await import('@anomaorg/anoma-app-sdk');
check('sdk import', true, Object.keys(sdk).length + ' exports');

for (const fn of ['initSdk', 'createUserKeyring', 'createUserKeyringFromPasskey',
  'getPayAddressFromKeyring', 'isValidPayAddress', 'decodePayAddress',
  'toUserKeyringJson', 'fromUserKeyringJson', 'TransferBuilder',
  'ParametersDraftResolver', 'PayloadBuilder']) {
  check('export ' + fn, typeof sdk[fn] === 'function');
}

await sdk.initSdk();
check('initSdk (WASM)', true);

const keyring = sdk.createUserKeyring();
const payAddress = sdk.getPayAddressFromKeyring(keyring);
check('createUserKeyring + getPayAddressFromKeyring',
  typeof payAddress === 'string' && payAddress.length > 100,
  payAddress.length + ' chars: ' + payAddress.slice(0, 16) + '…');

check('isValidPayAddress(valid)', sdk.isValidPayAddress(payAddress) === true);
check('isValidPayAddress(garbage)', sdk.isValidPayAddress('not-a-pay-address') === false);
const tampered = payAddress.slice(0, -2) + (payAddress.endsWith('AA') ? 'BB' : 'AA');
check('isValidPayAddress(tampered CRC)', sdk.isValidPayAddress(tampered) === false);

const decoded = sdk.decodePayAddress(payAddress);
check('decodePayAddress', !!decoded && typeof decoded === 'object',
  'keys: ' + Object.keys(decoded).join(', '));

const restored = sdk.fromUserKeyringJson(JSON.parse(JSON.stringify(sdk.toUserKeyringJson(keyring))));
check('keyring JSON round-trip keeps Pay Address',
  sdk.getPayAddressFromKeyring(restored) === payAddress);

const keyring2 = sdk.createUserKeyring();
check('distinct keyrings give distinct Pay Addresses',
  sdk.getPayAddressFromKeyring(keyring2) !== payAddress);

// Endpoint reachability — reported honestly, never faked.
for (const url of ['https://backend.anoma.money', 'https://indexer.anoma.money',
  'https://envio.anoma.money/v1/graphql']) {
  const start = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    console.log(`INFO  probe ${url} — HTTP ${res.status} in ${Date.now() - start} ms`);
  } catch (e) {
    console.log(`INFO  probe ${url} — unreachable: ${e.cause?.code || e.message} in ${Date.now() - start} ms`);
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
