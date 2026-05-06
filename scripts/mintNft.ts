import { Address, toNano } from '@ton/core';
import { compile, NetworkProvider } from '@ton/blueprint';
import { NftCollection } from '../wrappers/NftCollection';
import { buildSnakeStringCell } from '../wrappers/utils/nftContent';

/**
 * Mint a single NFT item from an existing collection (admin-only).
 *
 * Usage:
 *   npx blueprint run mintNft --testnet --tonconnect \
 *     <COLLECTION_ADDRESS> <ITEM_INDEX> <OWNER_ADDRESS> <ITEM_CONTENT_PATH>
 *
 * `ITEM_CONTENT_PATH` is the per-item suffix appended to the collection's
 * `commonContent` (e.g. "1.json"). The on-chain `get_nft_content` getter will
 * concatenate them.
 */
export async function run(provider: NetworkProvider, args: string[]) {
  const [collectionRaw, itemIndexRaw, ownerRaw, itemContentPath] = args;
  if (!collectionRaw || !itemIndexRaw || !ownerRaw || !itemContentPath) {
    throw new Error('Args: <COLLECTION_ADDRESS> <ITEM_INDEX> <OWNER_ADDRESS> <ITEM_CONTENT_PATH>');
  }

  const collectionAddress = Address.parse(collectionRaw);
  const itemIndex = BigInt(itemIndexRaw);
  const owner = Address.parse(ownerRaw);

  // Needed for address-of-item calculations in the wrapper / scripts.
  await compile('NftItem');

  const collection = provider.open(NftCollection.createFromAddress(collectionAddress));

  await collection.sendDeployNft(provider.sender(), {
    value: toNano('0.1'),
    itemIndex,
    attachTonAmount: toNano('0.05'),
    ownerAddress: owner,
    itemContent: buildSnakeStringCell(itemContentPath),
  });

  await provider.waitForLastTransaction();
  console.log(`DeployNft sent for itemIndex=${itemIndex.toString()}`);
}
