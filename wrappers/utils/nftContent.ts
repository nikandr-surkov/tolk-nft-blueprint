import { beginCell, Cell } from '@ton/core';

/**
 * TEP-64 offchain metadata cell (prefix 0x01 + URL).
 * Used for the *collection metadata* ref inside `CollectionContent`.
 */
export function buildOffchainMetadataCell(uri: string): Cell {
  return beginCell().storeUint(0x01, 8).storeStringTail(uri).endCell();
}

/**
 * Snake-encoded string cell — used for `commonContent` and per-item content.
 * Long strings should be chunked into nested refs by the caller; this helper
 * stores the whole string in the root cell tail (sufficient for short URLs).
 */
export function buildSnakeStringCell(s: string): Cell {
  return beginCell().storeStringTail(s).endCell();
}

/**
 * Builds the NFT collection's `CollectionContent` cell:
 *
 *   struct CollectionContent {
 *     collectionMetadata: cell
 *     commonContent: Cell<SnakeString>
 *   }
 *
 * - `collectionMetadataUri` is the collection-level TEP-64 JSON URL.
 * - `commonContentPrefix` is the URL prefix prepended to each NFT item's
 *   individual content (item URL = commonContent + individualContent).
 */
export function buildCollectionContent(
  collectionMetadataUri: string,
  commonContentPrefix: string,
): Cell {
  return beginCell()
    .storeRef(buildOffchainMetadataCell(collectionMetadataUri))
    .storeRef(buildSnakeStringCell(commonContentPrefix))
    .endCell();
}
