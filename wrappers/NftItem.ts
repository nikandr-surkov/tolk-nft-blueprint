import {
  Address,
  beginCell,
  Cell,
  Contract,
  ContractProvider,
  Sender,
  SendMode,
  contractAddress,
  toNano,
  TupleReader,
} from '@ton/core';
import {
  emptyRemainderWithOneBit,
  OP,
  storeMaybeDict,
  storeNullableAddress,
  storeRemainder,
} from './utils/messages';

/**
 * Storage layout an NFT item starts in (after StateInit deploy, *before* the
 * collection sends `NftItemInitAtDeployment`):
 *
 *   struct NftItemStorageNotInitialized {
 *     itemIndex: uint64
 *     collectionAddress: address
 *   }
 */
export type NftItemNotInitializedConfig = {
  itemIndex: bigint;
  collectionAddress: Address;
};

export function nftItemNotInitializedConfigToCell(c: NftItemNotInitializedConfig): Cell {
  return beginCell().storeUint(c.itemIndex, 64).storeAddress(c.collectionAddress).endCell();
}

export class NftItem implements Contract {
  constructor(
    readonly address: Address,
    readonly init?: { code: Cell; data: Cell },
  ) {}

  static createFromAddress(address: Address) {
    return new NftItem(address);
  }

  /**
   * Constructs the item exactly the way the collection does at deploy time:
   * code + uninitialized data (itemIndex, collectionAddress) → state-init address.
   */
  static createFromConfig(config: NftItemNotInitializedConfig, code: Cell, workchain = 0) {
    const data = nftItemNotInitializedConfigToCell(config);
    const init = { code, data };
    const address = contractAddress(workchain, init);
    return new NftItem(address, init);
  }

  /**
   * Mirrors the on-chain `calcDeployedNftItem` helper (uninitialized storage).
   */
  static addressOf(
    itemIndex: bigint,
    collectionAddress: Address,
    itemCode: Cell,
    workchain = 0,
  ): Address {
    const data = nftItemNotInitializedConfigToCell({ itemIndex, collectionAddress });
    return contractAddress(workchain, { code: itemCode, data });
  }

  async sendTransfer(
    provider: ContractProvider,
    via: Sender,
    args: {
      value?: bigint;
      queryId?: bigint;
      newOwnerAddress: Address;
      sendExcessesTo?: Address | null;
      customPayload?: Cell | null;
      forwardTonAmount?: bigint;
      forwardPayload?: Cell;
    },
  ) {
    const queryId = args.queryId ?? 0n;
    const value = args.value ?? toNano('0.1');
    const forwardTonAmount = args.forwardTonAmount ?? 0n;
    const forwardPayload = args.forwardPayload ?? emptyRemainderWithOneBit();

    const body = beginCell()
      .storeUint(OP.AskToChangeOwnership, 32)
      .storeUint(queryId, 64)
      .storeAddress(args.newOwnerAddress);

    storeNullableAddress(body, args.sendExcessesTo ?? null);
    storeMaybeDict(body, args.customPayload ?? null);

    body.storeCoins(forwardTonAmount);
    storeRemainder(body, forwardPayload);

    await provider.internal(via, {
      value,
      sendMode: SendMode.PAY_GAS_SEPARATELY,
      body: body.endCell(),
    });
  }

  async sendRequestStaticData(
    provider: ContractProvider,
    via: Sender,
    args: { value?: bigint; queryId?: bigint },
  ) {
    const body = beginCell()
      .storeUint(OP.RequestStaticData, 32)
      .storeUint(args.queryId ?? 0n, 64)
      .endCell();

    await provider.internal(via, {
      value: args.value ?? toNano('0.05'),
      sendMode: SendMode.PAY_GAS_SEPARATELY,
      body,
    });
  }

  /**
   * Reads `get_nft_data`. Note: `ownerAddress` and `content` are null on a
   * still-uninitialized item.
   */
  async getNftData(provider: ContractProvider) {
    const res = await provider.get('get_nft_data', []);
    const r = res.stack as TupleReader;

    const isInitialized = r.readBoolean();
    const itemIndex = r.readBigNumber();
    const collectionAddress = r.readAddress();
    const ownerAddress = r.readAddressOpt();
    const content = r.readCellOpt();

    return {
      isInitialized,
      itemIndex,
      collectionAddress,
      ownerAddress,
      content,
    };
  }
}
