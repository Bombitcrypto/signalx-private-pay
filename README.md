# SignalX Private Pay

**Private payments. Plain English.**

SignalX Private Pay makes [AnomaPay](https://docs.anoma.net/anoma-pay-introduction) shielded payments on **BNB Chain** understandable for people who have never heard of a shielded pool. Instead of exposing protocol vocabulary, it offers the payment experiences people already know:

- **Your Pay Address** — create a shareable receiving address with a **passkey** (WebAuthn PRF) or a local keyring. No seed phrase, no wallet extension required to receive.
- **Payment links + QR** — request an amount with a note; opening the link pre-fills the payer's form. The link carries only the Pay Address, amount and note — never keys.
- **Pay someone privately** — paste a Pay Address, validate it with the real SDK (Base64URL, 135 bytes, CRC32 checksum), decode its public keys, and see exactly what a shielded send still needs.
- **Split · gift · creator payout planner** — weighted shares computed to the cent (remainder to the first person, so shares always sum to the total), each share optionally becoming its own private payment link.
- **Who sees what** — a plain-English table comparing a public transfer with a shielded one, including the honest edge: deposits and withdrawals touch your EVM wallet publicly; privacy lives inside the pool.

Built for the **BNB Privacy Hackathon — AnomaPay: Onchain Privacy Made Easy** track.

## Why this matters

On a public chain, every payment permanently reveals who paid whom and how much — salary, rent, donations, creator income. AnomaPay shields ERC-20 transfers inside an encrypted resource pool on BSC mainnet. The missing piece is not cryptography, it is comprehension: users adopt what they understand. SignalX Private Pay is the comprehension layer — familiar payment patterns on top of real shielded primitives.

## Real integration, honest limits

This app uses the published [`@anomaorg/anoma-app-sdk@2.0.1`](https://www.npmjs.com/package/@anomaorg/anoma-app-sdk), lazy-loaded with WASM initialization (`initSdk`). In the browser it really runs:

| Capability | SDK surface |
| --- | --- |
| WASM init | `initSdk()` |
| Passkey keyring | `createUserKeyringFromPasskey(credential, salt)` |
| Local keyring | `createUserKeyring()` |
| Pay Address | `getPayAddressFromKeyring`, `isValidPayAddress`, `decodePayAddress` |
| Keyring persistence (tab session only) | `toUserKeyringJson` / `fromUserKeyringJson` |

What it deliberately does **not** fake:

- Anoma's docs state that backend, indexer and Envio endpoint access requires **Heliax-issued credentials**. Without them, deposits (mint), shielded balances and sends cannot complete. The app probes `backend.anoma.money` / `indexer.anoma.money` reachability live and reports the real result, then lists exactly what is still missing.
- The docs' higher-level clients (`IndexerClient`, `TransferBackendClient`, `allSupportedChains`, `initWasm`) are **not present in the published 2.0.1 package**, whose entry point exports the keyring/address/transfer-building layer (`TransferBuilder`, `ParametersDraftResolver`, `PayloadBuilder`). We code against the package that exists, not the docs that describe the next one.
- No simulated balances, no fake transaction hashes, anywhere.

With Heliax credentials, the send path plugs into the already-present transfer-building layer: deposit via Permit2 + forwarder (mint), build parameters with `ParametersDraftResolver` + `PayloadBuilder`, submit to the backend, poll status, withdraw via burn.

## Run it

Requires Node.js ≥ 22.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build
npm run smoke:node # verify SDK surface + endpoint reachability in Node
```

Vite note (from the SDK README): `@anomaorg/arm-bindings` locates its WASM binary relative to `import.meta.url`, so `vite.config.ts` excludes it from dev pre-bundling.

## Security notes

- Keys are created in the browser and never uploaded by this page.
- A local keyring is kept only in `sessionStorage` (cleared when the tab closes). A passkey keyring can be re-derived from the same passkey.
- Payment links contain a public Pay Address only. Sharing one is like sharing a username, not a password.

## Tech

Vite + TypeScript, no framework. SignalX V4 design system (black/gold command center, sidebar, orb canvas, BNB cursor, session strip, lab panels). QR codes via `qrcode`.

## License

MIT
