![Tolk NFT Blueprint — Production-ready NFT smart contracts on TON, written in Tolk language](.github/assets/tolk-nft-banner.jpg)

# Tolk NFT (Collection + Item) — TON Blueprint Guide

This repo is a complete, working NFT implementation on TON:
- **NFT Collection** + **NFT Item** written in **Tolk**
- **Blueprint** build/deploy scripts
- **Sandbox + Jest** tests: deploy, mint, batch mint, transfer, admin change, revert-safety checks

Use it as a reference repo / guide for building NFTs in Tolk.

---

## Requirements

- **Node.js** (LTS recommended)
- **npm**
- A TON wallet that supports **TonConnect** (for testnet deploy/mint)

---

## Install

```bash
npm i
```

---

## Build (compile Tolk)

```bash
npx blueprint build --all
```

Blueprint compiles Tolk using the configs in:

* `wrappers/NftCollection.compile.ts`
* `wrappers/NftItem.compile.ts`

They use the new Tolk compile format:

```ts
export const compile = {
  lang: 'tolk',
  entrypoint: 'contracts/....tolk',
  withStackComments: true,
  withSrcLineComments: true,
  experimentalOptions: '',
};
```

---

## Run tests (Sandbox + Jest)

```bash
npm test
# or
npx blueprint test
```

**Note:** `blueprint test` runs `npm test` under the hood. This repo sets `"test": "jest"`, so both commands work.
Avoid setting `"test": "blueprint test"` in `package.json`, or it will recurse.

---

## Project structure

* `contracts/` — Tolk sources
  `nft-collection-contract.tolk`, `nft-item-contract.tolk`, `messages.tolk`, `storage.tolk`, `errors.tolk`, `fees-management.tolk`
* `wrappers/` — TypeScript wrappers + compile configs
  `NftCollection.ts`, `NftItem.ts`, plus `*.compile.ts`
* `scripts/` — Blueprint scripts for deploy / mint
* `tests/` — Sandbox tests

---

## IMPORTANT gotchas (Tolk + wrappers)

### 1) `address?` encoding in Tolk

In Tolk, `address?` is **"internal address OR none"**.
So in TypeScript you must encode it like this:

```ts
builder.storeAddress(addrOrNull); // null = addr_none
```

Do **NOT** encode nullable addresses as `storeBit(1/0) + address`, or message decoding can break (e.g. `Cell underflow`).

This repo already implements a correct helper:

* `storeNullableAddress(...)` in `wrappers/utils/messages.ts`

### 2) `forwardPayload` must not be empty on transfer

`AskToChangeOwnership` asserts `forwardPayload.remainingBitsCount() != 0`.

So the wrapper uses a safe default payload:

* `emptyRemainderWithOneBit()` (a single `0` bit)

If you pass your own payload, ensure it’s not empty.

### 3) Workchain restrictions

* `newOwnerAddress` must be on **BASECHAIN (workchain 0)**
* `sendExcessesTo` must be on basechain too (when not null)

### 4) Item index must not skip ahead

`DeployNft` and `BatchDeployNfts` only accept `itemIndex <= nextItemIndex`.
You can re-deploy/overwrite an existing item, or extend the sequence — but you can’t skip indexes.

### 5) NFT item is two-stage initialized

A freshly state-init-deployed NFT item starts as `NftItemStorageNotInitialized`
(just `itemIndex + collectionAddress`). The collection’s `DeployNft` message
carries `NftItemInitAtDeployment { ownerAddress, content }` which the item
contract uses on first message to flip itself into the full
`NftItemStorage` shape. Until that happens, `get_nft_data` returns
`isInitialized: false` with `ownerAddress / content = null`.

---

## NFT metadata (TEP-64 offchain content)

The deploy script uses offchain content (prefix `0x01` + URL):

```ts
buildCollectionContent(
  'https://example.com/nft-collection.json', // collection-level metadata
  'https://example.com/nfts/',               // common URL prefix for items
);
```

Each individual item content is a snake-string cell appended to the prefix.
The on-chain `get_nft_content(itemIndex, individualNftContent)` getter returns
the concatenation: `commonContent + individualContent`.

### Example collection JSON

Host this somewhere public (GitHub Pages, Vercel, IPFS gateway, etc.):

```json
{
  "name": "My Tolk NFT Collection",
  "description": "NFT collection example deployed from a Tolk + Blueprint guide repo",
  "image": "https://example.com/collection-cover.png",
  "cover_image": "https://example.com/collection-cover.png",
  "social_links": []
}
```

### Example item JSON (e.g. `0.json`)

```json
{
  "name": "Tolk NFT #0",
  "description": "First Tolk-NFT",
  "image": "https://example.com/nfts/0.png",
  "attributes": []
}
```

---

## Deploy to Testnet (TonConnect)

### 1) Get testnet TON

Switch your wallet to **Testnet** and get testnet TON (from a faucet).

### 2) Deploy

Edit `scripts/deployNftCollection.ts` and set your metadata URLs:

```ts
const collectionMetadataUri = 'https://YOUR_DOMAIN/nft-collection.json';
const commonContentPrefix   = 'https://YOUR_DOMAIN/nfts/';
```

Then deploy:

```bash
npx blueprint run deployNftCollection --testnet --tonconnect
```

After confirming in your wallet, you’ll see:

```
NftCollection deployed at: EQ....
```

> You might also see an explorer link using `kQ...`. `EQ...` and `kQ...` can represent the same address in different "user-friendly" formats.

---

## Mint (deploy) an NFT item on Testnet (admin only)

The **admin** is the wallet that deployed the collection.

```bash
npx blueprint run mintNft --testnet --tonconnect <COLLECTION_ADDRESS> <ITEM_INDEX> <OWNER_ADDRESS> <ITEM_CONTENT_PATH>
```

Example:

```bash
npx blueprint run mintNft --testnet --tonconnect \
  EQ...COLLECTION \
  0 \
  EQ...OWNER \
  0.json
```

`<ITEM_CONTENT_PATH>` is appended to the collection’s `commonContent` prefix.
With prefix `https://example.com/nfts/` and path `0.json` the resulting URL is
`https://example.com/nfts/0.json`.

### Notes about TON values

`attachTonAmount` is forwarded by the collection to the item contract for its
own deploy + first init message. Default script values are chosen to be safe:

* `attachTonAmount: 0.05 TON`
* `value: 0.10 TON` (covers the outer tx + fees)

---

## Transfer an NFT (from item owner)

Example wrapper usage:

```ts
await item.sendTransfer(aliceSender, {
  value: toNano('0.1'),
  newOwnerAddress: bobAddress,
  sendExcessesTo: aliceAddress,
});
```

The item contract:

1. Validates `senderAddress == ownerAddress`
2. Validates new owner is on basechain
3. Optionally forwards `forwardTonAmount` + `forwardPayload` to the new owner
4. Sends remaining excesses to `sendExcessesTo` (if not null)
5. Updates `ownerAddress` in storage

---

## Batch mint many items

```ts
await collection.sendBatchDeployNfts(deployer.getSender(), {
  value: toNano('1'),
  items: [
    { itemIndex: 0n, attachTonAmount: toNano('0.05'),
      initParams: buildNftItemInitParams({ ownerAddress: a, content: buildSnakeStringCell('0.json') }) },
    { itemIndex: 1n, attachTonAmount: toNano('0.05'),
      initParams: buildNftItemInitParams({ ownerAddress: b, content: buildSnakeStringCell('1.json') }) },
    // ...up to 250 per batch
  ],
});
```

The on-chain contract:

* requires every `itemIndex <= nextItemIndex` (no skipping ahead)
* caps each batch at **250 items** (action-list size limit)

---

## Royalties

Royalty info is stored in a dedicated ref:

```tolk
struct RoyaltyParams {
    numerator: uint16
    denominator: uint16
    royaltyAddress: address
}
```

Anyone can query it via the `royalty_params` get method, or by sending
`RequestRoyaltyParams (0x693d3950)` and reading the
`ResponseRoyaltyParams (0xa8cb00ad)` reply.

The default deploy script sets a 5% royalty (`numerator=5, denominator=100`)
sent to the collection admin — adjust for your own deployment.

---

## Security / Publishing checklist (READ BEFORE GITHUB)

### Do NOT commit TonConnect session files

If you ever ran TonConnect locally, you may have files like:

* `temp/testnet/tonconnect.json`

They can contain session keys / connection state.

Before publishing:

1. Delete it:

```bash
rm -rf temp
```

2. Add to `.gitignore`:

```gitignore
temp
.temp
.tonconnect
*.tonconnect*
```

If you already committed such a file, purge it from git history before pushing public.

---

## Common issues

### `npm i` dependency conflict (`ERESOLVE`)

Keep `@ton/core`, `@ton/ton`, and `@ton/blueprint` on compatible versions (this repo already pins a compatible set).

### `Cell underflow` during transfer/deploy

Almost always caused by:

* wrong encoding of `address?`, or
* incorrectly writing `RemainingBitsAndRefs` (payload remainder), or
* forgetting the `dict` 1-bit prefix on `customPayload`

Use the helpers in `wrappers/utils/messages.ts`.

### Item still says `isInitialized: false`

The item has been deployed at the deterministic address but the collection’s
init message hasn’t been delivered yet. Wait for the next block, or send
`DeployNft` again with the correct `itemIndex`.

---

## Author
### Nikandr Surkov
- 🌐 Website: https://nikandr.com
- 📺 YouTube: https://www.youtube.com/@NikandrSurkov
- 📢 Telegram Channel: https://t.me/NikandrApps
- 📱 Telegram: https://t.me/nikandr_s
- 💻 GitHub: https://github.com/nikandr-surkov
- 🐦 Twitter: https://x.com/NikandrSurkov
- 💼 LinkedIn: https://www.linkedin.com/in/nikandr-surkov/
- ✍️ Medium: https://medium.com/@NikandrSurkov

---

Built with ❤️ for the TON developer community
