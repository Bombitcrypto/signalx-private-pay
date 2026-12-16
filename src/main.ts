import './style.css';
import { initVisuals } from './visual';
import QRCode from 'qrcode';

// SignalX Private Pay — AnomaPay shielded payments on BNB Chain, in plain English.
// Real SDK (@anomaorg/anoma-app-sdk@2.0.1), lazy-loaded so first paint stays fast.
// Nothing here simulates a balance or a transaction: every result is computed
// live, and upstream limits (credential-gated Anoma endpoints) are shown as-is.

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const input = (id: string) => $(id) as HTMLInputElement;
const select = (id: string) => $(id) as HTMLSelectElement;
const button = (id: string) => $(id) as HTMLButtonElement;

const BACKEND_URL = 'https://backend.anoma.money';
const INDEXER_URL = 'https://indexer.anoma.money';
const PASSKEY_SALT = 'signalx-private-pay';
const STORAGE_KEY = 'signalx-private-pay:keyring-json';

type Sdk = typeof import('@anomaorg/anoma-app-sdk');
type Keyring = ReturnType<Sdk['createUserKeyring']>;

let sdkPromise: Promise<Sdk> | null = null;
let keyring: Keyring | null = null;
let payAddress = '';

const counts = { sdk: 0, key: 0, link: 0, error: 0 };
function bump(kind: keyof typeof counts) {
  counts[kind]++;
  const node = $('count' + ({ sdk: 'Sdk', key: 'Key', link: 'Link', error: 'Error' } as const)[kind]);
  node.textContent = String(counts[kind]).padStart(2, '0');
  node.classList.remove('count-pop'); void node.offsetWidth; node.classList.add('count-pop');
}

function addLog(level: string, msg: string) {
  const log = $('log');
  const row = document.createElement('div'); row.className = 'log-row'; row.dataset.level = level;
  const t = document.createElement('time'); t.textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
  const l = document.createElement('strong'); l.textContent = level;
  const m = document.createElement('span'); m.textContent = msg;
  row.append(t, l, m); log.prepend(row);
  while (log.children.length > 50) log.lastElementChild?.remove();
}

function setStatus(text: string, good: boolean) {
  $('sideStatus').textContent = text;
  $('topStatus').textContent = good ? 'SDK ready' : 'Standby';
  $('sideDot').classList.toggle('good', good);
  $('topDot').classList.toggle('good', good);
}

async function loadSdk(): Promise<Sdk> {
  if (!sdkPromise) {
    sdkPromise = (async () => {
      addLog('START', 'Loading @anomaorg/anoma-app-sdk (lazy chunk + WASM init)');
      const sdk = await import('@anomaorg/anoma-app-sdk');
      await sdk.initSdk();
      bump('sdk');
      setStatus('Anoma SDK ready', true);
      addLog('OK', 'SDK loaded and WASM initialized');
      return sdk;
    })().catch((e) => {
      sdkPromise = null;
      bump('error');
      setStatus('SDK failed to load', false);
      addLog('ERROR', 'SDK load failed: ' + errText(e));
      throw e;
    });
  }
  return sdkPromise;
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function note(id: string, text: string, isError = false) {
  const n = $(id); n.textContent = text; n.classList.toggle('error', isError);
}

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    addLog('OK', label + ' copied to clipboard');
  } catch {
    addLog('ERROR', 'Clipboard blocked by browser — copy manually');
    bump('error');
  }
}

// ---------- Payment link ----------
function buildPayLink(to: string, amount: string, token: string, noteText: string): string {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('to', to);
  if (amount) url.searchParams.set('amount', amount);
  url.searchParams.set('token', token);
  if (noteText) url.searchParams.set('note', noteText);
  url.hash = 'pay';
  return url.toString();
}

async function refreshLink() {
  if (!payAddress) return;
  const link = buildPayLink(payAddress, input('linkAmount').value.trim(), select('linkToken').value, input('linkNote').value.trim());
  $('payLinkOut').textContent = link;
  button('copyLinkBtn').disabled = false;
  try {
    const dataUrl = await QRCode.toDataURL(link, { width: 264, margin: 1, color: { dark: '#11100e', light: '#ffffff' } });
    const img = document.createElement('img');
    img.src = dataUrl; img.alt = 'QR code for your payment link'; img.width = 132; img.height = 132;
    $('qrBox').replaceChildren(img);
  } catch (e) {
    addLog('ERROR', 'QR generation failed: ' + errText(e));
  }
}

function showKeyring(source: string) {
  if (!keyring) return;
  bump('key');
  $('payAddressOut').textContent = payAddress;
  button('copyPayBtn').disabled = false;
  button('forgetBtn').disabled = false;
  addLog('OK', `Keyring ready (${source}) · Pay Address ${payAddress.slice(0, 14)}…${payAddress.slice(-6)} (${payAddress.length} chars)`);
  void refreshLink();
}

async function adoptKeyring(kr: Keyring, source: string, persist: boolean) {
  const sdk = await loadSdk();
  keyring = kr;
  payAddress = sdk.getPayAddressFromKeyring(kr);
  if (persist) {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(sdk.toUserKeyringJson(kr))); } catch { /* private mode */ }
  }
  showKeyring(source);
}

async function createLocal() {
  const btn = button('localBtn'); btn.disabled = true;
  try {
    const sdk = await loadSdk();
    await adoptKeyring(sdk.createUserKeyring(), 'local keyring', true);
    note('identityNote', 'Local keyring created in this tab. It is stored only in sessionStorage — closing the tab forgets it. Anyone with the keyring can spend, so never share an export.');
  } catch (e) {
    bump('error');
    note('identityNote', 'Could not create keyring: ' + errText(e), true);
  } finally { btn.disabled = false; }
}

async function createWithPasskey() {
  const btn = button('passkeyBtn'); btn.disabled = true;
  const old = btn.innerHTML;
  try {
    if (!window.PublicKeyCredential || !navigator.credentials?.create) {
      throw new Error('WebAuthn is not available in this browser. Use “Create local keyring” instead.');
    }
    btn.innerHTML = '<span class="spinner"></span> Waiting for passkey…';
    const credential = await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'SignalX Private Pay' },
        user: {
          id: crypto.getRandomValues(new Uint8Array(16)),
          name: 'signalx-private-pay',
          displayName: 'SignalX Private Pay',
        },
        pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
        extensions: { prf: { eval: { first: new TextEncoder().encode('anoma-pay:keyring-seed') } } },
      } as PublicKeyCredentialCreationOptions,
    }) as PublicKeyCredential | null;
    if (!credential) throw new Error('Passkey creation was cancelled.');
    const sdk = await loadSdk();
    const kr = sdk.createUserKeyringFromPasskey(credential, PASSKEY_SALT);
    await adoptKeyring(kr, 'passkey PRF', true);
    note('identityNote', 'Pay Address derived from your passkey. The same passkey re-derives the same keyring — no seed phrase to write down.');
  } catch (e) {
    bump('error');
    const msg = errText(e);
    note('identityNote', 'Passkey path failed: ' + msg + ' — your browser or authenticator may not support the PRF extension. “Create local keyring” works everywhere.', true);
    addLog('ERROR', 'Passkey keyring failed: ' + msg);
  } finally { btn.disabled = false; btn.innerHTML = old; }
}

function forgetKeyring() {
  keyring = null; payAddress = '';
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  $('payAddressOut').textContent = 'Not created yet';
  $('payLinkOut').textContent = 'Create a Pay Address first';
  button('copyPayBtn').disabled = true;
  button('copyLinkBtn').disabled = true;
  button('forgetBtn').disabled = true;
  $('qrBox').innerHTML = '<span>QR appears here</span>';
  note('identityNote', 'Keyring forgotten in this tab.');
  addLog('INFO', 'Keyring forgotten');
}

// ---------- Pay someone ----------
function setResult(id: string, value: string, meta: string, state: 'pending' | 'ok' | 'fail') {
  const card = $(id).closest('.result') as HTMLElement;
  card.classList.toggle('success', state === 'ok');
  card.classList.toggle('failed', state === 'fail');
  card.classList.toggle('busy', value === 'Checking…');
  $(id).textContent = value;
  $(id).classList.toggle('pending', state === 'pending');
  $(id + 'Meta').textContent = meta;
}

function fingerprint(value: unknown): string {
  // Show short hex fingerprints of decoded public keys without dumping them.
  const parts: string[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 3 || parts.length >= 4) return;
    if (v instanceof Uint8Array) {
      parts.push([...v.slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('') + '…');
    } else if (typeof v === 'string' && v.length >= 8) {
      parts.push(v.slice(0, 8) + '…');
    } else if (v && typeof v === 'object') {
      for (const child of Object.values(v as Record<string, unknown>)) walk(child, depth + 1);
    }
  };
  walk(value, 0);
  return parts.length ? 'keys ' + parts.join(' · ') : 'decoded by SDK';
}

async function probe(url: string, timeoutMs = 8000): Promise<{ ok: boolean; detail: string; ms: number }> {
  const start = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal, mode: 'cors' });
    return { ok: res.ok, detail: 'HTTP ' + res.status, ms: Math.round(performance.now() - start) };
  } catch (e) {
    const msg = e instanceof DOMException && e.name === 'AbortError' ? 'timed out after ' + timeoutMs / 1000 + 's' : errText(e);
    return { ok: false, detail: msg, ms: Math.round(performance.now() - start) };
  } finally { clearTimeout(timer); }
}

async function checkPay() {
  const btn = button('checkPayBtn'); btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = '<span class="spinner"></span> Checking…';
  const to = input('payTo').value.trim();
  const amount = input('payAmount').value.trim();
  try {
    setResult('addrCheck', 'Checking…', 'Loading SDK', 'pending');
    const sdk = await loadSdk();
    let addrOk = false;
    if (!to) {
      setResult('addrCheck', 'No address entered', 'Paste a Pay Address or open a payment link', 'fail');
    } else if (sdk.isValidPayAddress(to)) {
      addrOk = true;
      let meta = to.length + ' chars · CRC32 checksum valid';
      try { meta += ' · ' + fingerprint(sdk.decodePayAddress(to)); } catch { /* decode detail optional */ }
      setResult('addrCheck', 'Valid Pay Address', meta, 'ok');
      addLog('OK', 'Receiver Pay Address validated by SDK');
    } else {
      setResult('addrCheck', 'Invalid Pay Address', 'SDK rejected it — check for missing characters', 'fail');
      addLog('ERROR', 'Receiver Pay Address failed SDK validation');
    }

    setResult('backendCheck', 'Checking…', 'Probing ' + BACKEND_URL, 'pending');
    const [backend, indexer] = await Promise.all([probe(BACKEND_URL), probe(INDEXER_URL)]);
    const reachable = backend.ok || indexer.ok;
    setResult(
      'backendCheck',
      reachable ? 'Reachable' : 'Not reachable from here',
      `backend: ${backend.detail} (${backend.ms} ms) · indexer: ${indexer.detail} (${indexer.ms} ms)`,
      reachable ? 'ok' : 'fail',
    );
    $('routeDot').classList.toggle('good', reachable);
    $('networkMap').classList.toggle('active', reachable);
    $('routeStatus').textContent = reachable
      ? 'Anoma endpoint answered · transfer still needs Heliax credentials + shielded balance'
      : 'Anoma endpoints did not answer from this browser · see honest limits';
    addLog(reachable ? 'OK' : 'ERROR', `Endpoint probe — backend ${backend.detail}, indexer ${indexer.detail}`);

    const missing: string[] = [];
    if (!addrOk) missing.push('a valid receiver Pay Address');
    if (!amount || !(Number(amount) > 0)) missing.push('an amount above zero');
    if (!keyring) missing.push('your own keyring (step 01)');
    missing.push('shielded balance (deposit ERC-20 into the pool first)');
    missing.push('Heliax-issued backend/indexer credentials (per Anoma docs)');
    note('payNoteOut', 'Readiness: still needed — ' + missing.join('; ') + '. We stop here rather than fake a send.', !addrOk);
  } catch (e) {
    bump('error');
    note('payNoteOut', 'Check failed: ' + errText(e), true);
  } finally { btn.disabled = false; btn.innerHTML = old; }
}

// ---------- Planner ----------
type PlanMode = 'split' | 'gift' | 'payout';
let planMode: PlanMode = 'split';
const modeCopy: Record<PlanMode, { names: string[]; note: string }> = {
  split: { names: ['You', 'Alex', 'Sam'], note: 'Dinner split' },
  gift: { names: ['Birthday fund', 'Thank-you gift'], note: 'Gift' },
  payout: { names: ['Creator A', 'Creator B', 'Editor'], note: 'Creator payout' },
};

function planRow(name: string, weight: number): HTMLElement {
  const row = document.createElement('div'); row.className = 'planrow';
  row.innerHTML = `
    <input class="pname" value="" maxlength="40" aria-label="Person name"/>
    <input class="pweight" type="number" min="0" step="0.5" aria-label="Weight"/>
    <input class="paddr addr" placeholder="Pay Address (optional)" spellcheck="false" autocomplete="off" aria-label="Pay Address"/>
    <span class="share">—</span>
    <span class="rowlink"></span>`;
  (row.querySelector('.pname') as HTMLInputElement).value = name;
  (row.querySelector('.pweight') as HTMLInputElement).value = String(weight);
  row.querySelectorAll('input').forEach((el) => el.addEventListener('input', refreshPlan));
  return row;
}

function refreshPlan() {
  const total = Number(input('planTotal').value);
  const token = select('planToken').value;
  const rows = [...document.querySelectorAll<HTMLElement>('#planRows .planrow')];
  const weights = rows.map((r) => Math.max(0, Number((r.querySelector('.pweight') as HTMLInputElement).value) || 0));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (!(total > 0) || weightSum <= 0) {
    $('planSummary').textContent = 'Enter a total above zero and at least one weight above zero.';
    rows.forEach((r) => { (r.querySelector('.share') as HTMLElement).textContent = '—'; (r.querySelector('.rowlink') as HTMLElement).textContent = ''; });
    return;
  }
  const totalCents = Math.round(total * 100);
  const cents = weights.map((w) => Math.floor((totalCents * w) / weightSum));
  cents[0] += totalCents - cents.reduce((a, b) => a + b, 0); // remainder to first person
  const summary: string[] = [];
  rows.forEach((r, i) => {
    const name = (r.querySelector('.pname') as HTMLInputElement).value.trim() || 'Person ' + (i + 1);
    const amount = (cents[i] / 100).toFixed(2);
    (r.querySelector('.share') as HTMLElement).textContent = amount + ' ' + token;
    summary.push(`${name}: ${amount} ${token}`);
    const addr = (r.querySelector('.paddr') as HTMLInputElement).value.trim();
    const linkCell = r.querySelector('.rowlink') as HTMLElement;
    if (addr) {
      const link = buildPayLink(addr, amount, token, modeCopy[planMode].note + ' — ' + name);
      linkCell.replaceChildren();
      const btn = document.createElement('button');
      btn.textContent = 'Copy payment link for ' + name;
      btn.onclick = () => { bump('link'); void copyText(link, 'Payment link for ' + name); };
      const span = document.createElement('span'); span.textContent = ' ' + link;
      linkCell.append(btn, span);
    } else {
      linkCell.textContent = 'Add a Pay Address to generate a private payment link for this share.';
    }
  });
  $('planSummary').textContent = summary.join(' · ') + ` · total ${(totalCents / 100).toFixed(2)} ${token}`;
}

function setPlanMode(mode: PlanMode) {
  planMode = mode;
  document.querySelectorAll('.modetab').forEach((t) => t.classList.toggle('active', (t as HTMLElement).dataset.mode === mode));
  const wrap = $('planRows'); wrap.replaceChildren();
  modeCopy[mode].names.forEach((n) => wrap.append(planRow(n, 1)));
  refreshPlan();
  addLog('INFO', 'Planner mode: ' + mode);
}

// ---------- Init ----------
function prefillFromUrl() {
  const params = new URLSearchParams(location.search);
  const to = params.get('to');
  if (!to) return;
  input('payTo').value = to;
  const amount = params.get('amount'); if (amount) input('payAmount').value = amount;
  const token = params.get('token'); if (token === 'USDT' || token === 'USDC') select('payToken').value = token;
  const noteText = params.get('note'); if (noteText) input('payNote').value = noteText;
  note('payNoteOut', 'Payment link opened — form pre-filled. Validate the address before sending anything.');
  addLog('INFO', 'Payment link parameters detected and pre-filled');
}

async function restoreKeyring() {
  let stored: string | null = null;
  try { stored = sessionStorage.getItem(STORAGE_KEY); } catch { /* ignore */ }
  if (!stored) return;
  try {
    const sdk = await loadSdk();
    await adoptKeyring(sdk.fromUserKeyringJson(JSON.parse(stored)), 'restored from this tab', false);
    note('identityNote', 'Keyring restored from this tab’s sessionStorage.');
  } catch (e) {
    addLog('ERROR', 'Stored keyring could not be restored: ' + errText(e));
    try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  }
}

initVisuals();
button('passkeyBtn').addEventListener('click', () => void createWithPasskey());
button('localBtn').addEventListener('click', () => void createLocal());
button('forgetBtn').addEventListener('click', forgetKeyring);
button('copyPayBtn').addEventListener('click', () => void copyText(payAddress, 'Pay Address'));
button('copyLinkBtn').addEventListener('click', () => {
  bump('link');
  void copyText($('payLinkOut').textContent ?? '', 'Payment link');
});
['linkAmount', 'linkNote'].forEach((id) => input(id).addEventListener('input', () => void refreshLink()));
select('linkToken').addEventListener('change', () => void refreshLink());
button('checkPayBtn').addEventListener('click', () => void checkPay());
document.querySelectorAll('.modetab').forEach((t) =>
  t.addEventListener('click', () => setPlanMode((t as HTMLElement).dataset.mode as PlanMode)));
button('addRowBtn').addEventListener('click', () => {
  $('planRows').append(planRow('Person', 1)); refreshPlan();
});
button('equalBtn').addEventListener('click', () => {
  document.querySelectorAll<HTMLInputElement>('#planRows .pweight').forEach((w) => { w.value = '1'; });
  refreshPlan();
});
input('planTotal').addEventListener('input', refreshPlan);
select('planToken').addEventListener('change', refreshPlan);
button('clearLog').addEventListener('click', () => { $('log').replaceChildren(); addLog('INFO', 'Session log cleared'); });

setPlanMode('split');
prefillFromUrl();
addLog('INFO', 'Workspace initialized · SDK loads lazily on first use');
void restoreKeyring();
