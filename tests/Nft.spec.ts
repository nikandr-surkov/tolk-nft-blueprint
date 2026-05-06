import '@ton/test-utils';
import { Blockchain, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { Address, Cell, toNano } from '@ton/core';
import { compile } from '@ton/blueprint';
import { NftCollection, buildNftItemInitParams } from '../wrappers/NftCollection';
import { NftItem } from '../wrappers/NftItem';
import { buildCollectionContent, buildSnakeStringCell } from '../wrappers/utils/nftContent';

describe('Tolk NFT (Collection + Item)', () => {
  let blockchain: Blockchain;
  let deployer: SandboxContract<TreasuryContract>;
  let alice: SandboxContract<TreasuryContract>;
  let bob: SandboxContract<TreasuryContract>;

  let collection: SandboxContract<NftCollection>;
  let itemCode: Cell;

  async function openItem(itemIndex: bigint) {
    const itemAddress = await collection.getNftAddressByIndex(itemIndex);
    return blockchain.openContract(NftItem.createFromAddress(itemAddress));
  }

  beforeEach(async () => {
    blockchain = await Blockchain.create();
    deployer = await blockchain.treasury('deployer');
    alice = await blockchain.treasury('alice');
    bob = await blockchain.treasury('bob');

    itemCode = await compile('NftItem');
    const collectionCode = await compile('NftCollection');

    const content = buildCollectionContent(
      'https://example.com/nft-collection.json',
      'https://example.com/nfts/',
    );

    collection = blockchain.openContract(
      NftCollection.createFromConfig(
        {
          adminAddress: deployer.address,
          nextItemIndex: 0n,
          content,
          nftItemCode: itemCode,
          royaltyParams: {
            numerator: 5,
            denominator: 100,
            royaltyAddress: deployer.address,
          },
        },
        collectionCode,
      ),
    );

    const deployRes = await collection.sendDeploy(deployer.getSender(), toNano('0.2'));
    expect(deployRes.transactions).toHaveTransaction({
      from: deployer.address,
      to: collection.address,
      deploy: true,
      success: true,
    });
  });

  it('returns expected collection data', async () => {
    const data = await collection.getCollectionData();
    expect(data.nextItemIndex).toEqual(0n);
    expect(data.adminAddress.equals(deployer.address)).toBe(true);
  });

  it('mints (deploys) a single NFT item to alice', async () => {
    await collection.sendDeployNft(deployer.getSender(), {
      value: toNano('0.1'),
      itemIndex: 0n,
      attachTonAmount: toNano('0.05'),
      ownerAddress: alice.address,
      itemContent: buildSnakeStringCell('0.json'),
    });

    const data = await collection.getCollectionData();
    expect(data.nextItemIndex).toEqual(1n);

    const item = await openItem(0n);
    const itemData = await item.getNftData();

    expect(itemData.isInitialized).toBe(true);
    expect(itemData.itemIndex).toEqual(0n);
    expect(itemData.collectionAddress.equals(collection.address)).toBe(true);
    expect(itemData.ownerAddress?.equals(alice.address)).toBe(true);
  });

  it('rejects DeployNft from a non-admin sender', async () => {
    const res = await collection.sendDeployNft(alice.getSender(), {
      value: toNano('0.1'),
      itemIndex: 0n,
      attachTonAmount: toNano('0.05'),
      ownerAddress: alice.address,
      itemContent: buildSnakeStringCell('0.json'),
    });

    expect(res.transactions).toHaveTransaction({
      from: alice.address,
      to: collection.address,
      success: false,
    });

    // Index must not have advanced.
    const data = await collection.getCollectionData();
    expect(data.nextItemIndex).toEqual(0n);
  });

  it('transfers an NFT from alice to bob', async () => {
    await collection.sendDeployNft(deployer.getSender(), {
      value: toNano('0.1'),
      itemIndex: 0n,
      attachTonAmount: toNano('0.05'),
      ownerAddress: alice.address,
      itemContent: buildSnakeStringCell('0.json'),
    });

    const item = await openItem(0n);

    await item.sendTransfer(alice.getSender(), {
      value: toNano('0.1'),
      newOwnerAddress: bob.address,
      sendExcessesTo: alice.address,
    });

    const after = await item.getNftData();
    expect(after.ownerAddress?.equals(bob.address)).toBe(true);
  });

  it('rejects transfer from a non-owner and keeps owner unchanged', async () => {
    await collection.sendDeployNft(deployer.getSender(), {
      value: toNano('0.1'),
      itemIndex: 0n,
      attachTonAmount: toNano('0.05'),
      ownerAddress: alice.address,
      itemContent: buildSnakeStringCell('0.json'),
    });

    const item = await openItem(0n);

    const res = await item.sendTransfer(bob.getSender(), {
      value: toNano('0.1'),
      newOwnerAddress: bob.address,
      sendExcessesTo: bob.address,
    });

    expect(res.transactions).toHaveTransaction({
      from: bob.address,
      to: item.address,
      success: false,
    });

    const after = await item.getNftData();
    expect(after.ownerAddress?.equals(alice.address)).toBe(true);
  });

  it('batch-deploys multiple NFT items', async () => {
    const items = [
      { itemIndex: 0n, ownerAddress: alice.address, contentSuffix: '0.json' },
      { itemIndex: 1n, ownerAddress: alice.address, contentSuffix: '1.json' },
      { itemIndex: 2n, ownerAddress: bob.address, contentSuffix: '2.json' },
    ];

    await collection.sendBatchDeployNfts(deployer.getSender(), {
      value: toNano('0.5'),
      items: items.map((it) => ({
        itemIndex: it.itemIndex,
        attachTonAmount: toNano('0.05'),
        initParams: buildNftItemInitParams({
          ownerAddress: it.ownerAddress,
          content: buildSnakeStringCell(it.contentSuffix),
        }),
      })),
    });

    const data = await collection.getCollectionData();
    expect(data.nextItemIndex).toEqual(3n);

    for (const it of items) {
      const itemContract = await openItem(it.itemIndex);
      const d = await itemContract.getNftData();
      expect(d.isInitialized).toBe(true);
      expect(d.itemIndex).toEqual(it.itemIndex);
      expect(d.ownerAddress?.equals(it.ownerAddress)).toBe(true);
    }
  });

  it('changes collection admin', async () => {
    await collection.sendChangeAdmin(deployer.getSender(), {
      newAdmin: alice.address,
    });

    const data = await collection.getCollectionData();
    expect(data.adminAddress.equals(alice.address)).toBe(true);

    // The previous admin can no longer mint.
    const res = await collection.sendDeployNft(deployer.getSender(), {
      value: toNano('0.1'),
      itemIndex: 0n,
      attachTonAmount: toNano('0.05'),
      ownerAddress: deployer.address,
      itemContent: buildSnakeStringCell('0.json'),
    });
    expect(res.transactions).toHaveTransaction({
      from: deployer.address,
      to: collection.address,
      success: false,
    });

    // The new admin can.
    const okRes = await collection.sendDeployNft(alice.getSender(), {
      value: toNano('0.1'),
      itemIndex: 0n,
      attachTonAmount: toNano('0.05'),
      ownerAddress: bob.address,
      itemContent: buildSnakeStringCell('0.json'),
    });
    expect(okRes.transactions).toHaveTransaction({
      from: alice.address,
      to: collection.address,
      success: true,
    });
  });

  it('rejects transfer to a non-basechain new owner', async () => {
    await collection.sendDeployNft(deployer.getSender(), {
      value: toNano('0.1'),
      itemIndex: 0n,
      attachTonAmount: toNano('0.05'),
      ownerAddress: alice.address,
      itemContent: buildSnakeStringCell('0.json'),
    });

    const item = await openItem(0n);
    const fakeRecipient = new Address(-1, Buffer.alloc(32, 1));

    const res = await item.sendTransfer(alice.getSender(), {
      value: toNano('0.1'),
      newOwnerAddress: fakeRecipient,
      sendExcessesTo: alice.address,
    });

    expect(res.transactions).toHaveTransaction({
      from: alice.address,
      to: item.address,
      success: false,
    });

    const after = await item.getNftData();
    expect(after.ownerAddress?.equals(alice.address)).toBe(true);
  });

  it('returns royalty params via get method', async () => {
    const rp = await collection.getRoyaltyParams();
    expect(rp.numerator).toEqual(5);
    expect(rp.denominator).toEqual(100);
    expect(rp.royaltyAddress.equals(deployer.address)).toBe(true);
  });
});
