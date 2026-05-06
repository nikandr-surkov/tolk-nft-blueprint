import { Address, beginCell, Builder, Cell, Dictionary, DictionaryValue } from '@ton/core';

export const OP = {
  // NFT item ↔ owner / external
  AskToChangeOwnership: 0x5fcc3d14,
  NotificationForNewOwner: 0x05138d91,
  ReturnExcessesBack: 0xd53276db,
  RequestStaticData: 0x2fcb26a2,
  ResponseStaticData: 0x8b771735,

  // Collection admin / royalty
  RequestRoyaltyParams: 0x693d3950,
  ResponseRoyaltyParams: 0xa8cb00ad,
  DeployNft: 0x00000001,
  BatchDeployNfts: 0x00000002,
  ChangeCollectionAdmin: 0x00000003,
} as const;

export function storeNullableAddress(b: Builder, a: Address | null | undefined) {
  // Tolk `address?` = "internal or none" → encode null as addr_none (00)
  b.storeAddress(a ?? null);
  return b;
}

export function storeMaybeRef(b: Builder, c: Cell | null | undefined) {
  if (c) {
    b.storeBit(1).storeRef(c);
  } else {
    b.storeBit(0);
  }
  return b;
}

/**
 * `RemainingBitsAndRefs` in Tolk is encoded as "whatever is left in the cell".
 * To create it from TypeScript, append the slice of a cell to the message body.
 */
export function storeRemainder(b: Builder, remainder: Cell) {
  const s = remainder.beginParse();
  b.storeSlice(s);
  return b;
}

export function emptyRemainderWithOneBit(): Cell {
  // The NFT item asserts forwardPayload.remainingBitsCount() != 0 on transfer,
  // so default to a single 0-bit when no payload is provided.
  return beginCell().storeBit(0).endCell();
}

/**
 * Tolk `dict` field = "maybe ref" (1 bit), so encode it as storeBit(0) when empty
 * or storeBit(1)+storeRef(dictCell) when present.
 *
 * Helper for the NFT item's `customPayload: dict` on AskToChangeOwnership.
 */
export function storeMaybeDict(b: Builder, dict: Cell | null | undefined) {
  return storeMaybeRef(b, dict);
}

/**
 * Dictionary value layout used in BatchDeployNfts (uint64 -> {coins, ref<NftItemInitAtDeployment>}).
 */
export const BatchDeployValue: DictionaryValue<{ attachTonAmount: bigint; initParams: Cell }> = {
  serialize(src, b) {
    b.storeCoins(src.attachTonAmount).storeRef(src.initParams);
  },
  parse(s) {
    return {
      attachTonAmount: s.loadCoins(),
      initParams: s.loadRef(),
    };
  },
};

export function emptyBatchDeployDict() {
  return Dictionary.empty(Dictionary.Keys.BigUint(64), BatchDeployValue);
}
