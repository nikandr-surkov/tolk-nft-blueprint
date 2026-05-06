import { toNano } from '@ton/core';
import { compile, NetworkProvider } from '@ton/blueprint';
import { NftCollection } from '../wrappers/NftCollection';
import { buildCollectionContent } from '../wrappers/utils/nftContent';

/**
 * Deploys the NFT Collection.
 *
 * Usage:
 *   npx blueprint run deployNftCollection --testnet --tonconnect
 *
 * Before running, edit the `collectionMetadataUri` and `commonContentPrefix`
 * below to point at your hosted JSON / asset folder.
 */
export async function run(provider: NetworkProvider) {
  const sender = provider.sender();
  if (!sender.address) {
    throw new Error('Sender address is not available. Are you using TonConnect or Mnemonic provider?');
  }

  const nftItemCode = await compile('NftItem');
  const collectionCode = await compile('NftCollection');

  const collectionMetadataUri = 'https://example.com/nft-collection.json';
  const commonContentPrefix = 'https://example.com/nfts/';

  const content = buildCollectionContent(collectionMetadataUri, commonContentPrefix);

  const collection = provider.open(
    NftCollection.createFromConfig(
      {
        adminAddress: sender.address,
        nextItemIndex: 0n,
        content,
        nftItemCode,
        royaltyParams: {
          numerator: 5,
          denominator: 100, // 5%
          royaltyAddress: sender.address,
        },
      },
      collectionCode,
    ),
  );

  await collection.sendDeploy(sender, toNano('0.15'));
  await provider.waitForDeploy(collection.address);

  console.log('NftCollection deployed at:', collection.address.toString());
}
