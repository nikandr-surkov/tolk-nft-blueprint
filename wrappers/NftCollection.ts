import {
  Address,
  beginCell,
  Cell,
  Contract,
  ContractProvider,
  Dictionary,
  Sender,
  SendMode,
  contractAddress,
  toNano,
  TupleReader,
} from '@ton/core';
import { BatchDeployValue, OP } from './utils/messages';
import { NftItem } from './NftItem';

export type RoyaltyParams = {
  numerator: number; // uint16
  denominator: number; // uint16
  royaltyAddress: Address;
};

export type NftCollectionConfig = {
  adminAddress: Address;
  nextItemIndex: bigint; // uint64
  content: Cell; // CollectionContent ref
  nftItemCode: Cell;
  royaltyParams: RoyaltyParams;
};

function royaltyToCell(rp: RoyaltyParams): Cell {
  return beginCell()
    .storeUint(rp.numerator, 16)
    .storeUint(rp.denominator, 16)
    .storeAddress(rp.royaltyAddress)
    .endCell();
}

export function nftCollectionConfigToCell(config: NftCollectionConfig): Cell {
  // NftCollectionStorage {
  //   adminAddress: address
  //   nextItemIndex: uint64
  //   content: Cell<CollectionContent>
  //   nftItemCode: cell
  //   royaltyParams: Cell<RoyaltyParams>
  // }
  return beginCell()
    .storeAddress(config.adminAddress)
    .storeUint(config.nextItemIndex, 64)
    .storeRef(config.content)
    .storeRef(config.nftItemCode)
    .storeRef(royaltyToCell(config.royaltyParams))
    .endCell();
}

/**
 * Builds the `NftItemInitAtDeployment` cell that the collection forwards to a
 * freshly-deployed NFT item to flip it from "not initialized" to "initialized".
 *
 *   struct NftItemInitAtDeployment {
 *     ownerAddress: address
 *     content: Cell<SnakeString>
 *   }
 */
export function buildNftItemInitParams(args: { ownerAddress: Address; content: Cell }): Cell {
  return beginCell().storeAddress(args.ownerAddress).storeRef(args.content).endCell();
}

export class NftCollection implements Contract {
  constructor(
    readonly address: Address,
    readonly init?: { code: Cell; data: Cell },
  ) {}

  static createFromAddress(address: Address) {
    return new NftCollection(address);
  }

  static createFromConfig(config: NftCollectionConfig, code: Cell, workchain = 0) {
    const data = nftCollectionConfigToCell(config);
    const init = { code, data };
    const address = contractAddress(workchain, init);
    return new NftCollection(address, init);
  }

  async sendDeploy(provider: ContractProvider, via: Sender, value: bigint = toNano('0.1')) {
    await provider.internal(via, {
      value,
      sendMode: SendMode.PAY_GAS_SEPARATELY,
      body: beginCell().endCell(),
    });
  }

  /**
   * Deploy a single NFT item at `itemIndex` (admin-only).
   *
   * `attachTonAmount` is forwarded by the collection to the (about-to-be-deployed)
   * item contract. `value` should comfortably cover that plus message fees.
   */
  async sendDeployNft(
    provider: ContractProvider,
    via: Sender,
    args: {
      value?: bigint;
      queryId?: bigint;
      itemIndex: bigint;
      attachTonAmount?: bigint;
      ownerAddress: Address;
      itemContent: Cell;
    },
  ) {
    const queryId = args.queryId ?? 0n;
    const attachTonAmount = args.attachTonAmount ?? toNano('0.05');
    const value = args.value ?? attachTonAmount + toNano('0.05');

    const initParams = buildNftItemInitParams({
      ownerAddress: args.ownerAddress,
      content: args.itemContent,
    });

    const body = beginCell()
      .storeUint(OP.DeployNft, 32)
      .storeUint(queryId, 64)
      .storeUint(args.itemIndex, 64)
      .storeCoins(attachTonAmount)
      .storeRef(initParams)
      .endCell();

    await provider.internal(via, {
      value,
      sendMode: SendMode.PAY_GAS_SEPARATELY,
      body,
    });
  }

  /**
   * Deploy many NFT items in one message (admin-only).
   *
   * The on-chain contract caps `BatchDeployNfts` at 250 items per message
   * (action-list size limit), and requires every `itemIndex <= nextItemIndex`
   * — i.e. you can only fill or extend the sequence, never skip ahead.
   */
  async sendBatchDeployNfts(
    provider: ContractProvider,
    via: Sender,
    args: {
      value: bigint;
      queryId?: bigint;
      items: { itemIndex: bigint; attachTonAmount: bigint; initParams: Cell }[];
    },
  ) {
    const queryId = args.queryId ?? 0n;

    const dict = Dictionary.empty(Dictionary.Keys.BigUint(64), BatchDeployValue);
    for (const it of args.items) {
      dict.set(it.itemIndex, { attachTonAmount: it.attachTonAmount, initParams: it.initParams });
    }

    const body = beginCell()
      .storeUint(OP.BatchDeployNfts, 32)
      .storeUint(queryId, 64)
      .storeDict(dict)
      .endCell();

    await provider.internal(via, {
      value: args.value,
      sendMode: SendMode.PAY_GAS_SEPARATELY,
      body,
    });
  }

  async sendChangeAdmin(
    provider: ContractProvider,
    via: Sender,
    args: { value?: bigint; queryId?: bigint; newAdmin: Address },
  ) {
    const body = beginCell()
      .storeUint(OP.ChangeCollectionAdmin, 32)
      .storeUint(args.queryId ?? 0n, 64)
      .storeAddress(args.newAdmin)
      .endCell();

    await provider.internal(via, {
      value: args.value ?? toNano('0.05'),
      sendMode: SendMode.PAY_GAS_SEPARATELY,
      body,
    });
  }

  async sendRequestRoyaltyParams(
    provider: ContractProvider,
    via: Sender,
    args: { value?: bigint; queryId?: bigint },
  ) {
    const body = beginCell()
      .storeUint(OP.RequestRoyaltyParams, 32)
      .storeUint(args.queryId ?? 0n, 64)
      .endCell();

    await provider.internal(via, {
      value: args.value ?? toNano('0.05'),
      sendMode: SendMode.PAY_GAS_SEPARATELY,
      body,
    });
  }

  async getCollectionData(provider: ContractProvider) {
    const res = await provider.get('get_collection_data', []);
    const r = res.stack as TupleReader;

    return {
      nextItemIndex: r.readBigNumber(),
      collectionMetadata: r.readCell(),
      adminAddress: r.readAddress(),
    };
  }

  async getNftAddressByIndex(provider: ContractProvider, itemIndex: bigint): Promise<Address> {
    const res = await provider.get('get_nft_address_by_index', [
      { type: 'int', value: itemIndex },
    ]);
    return (res.stack as TupleReader).readAddress();
  }

  async getRoyaltyParams(provider: ContractProvider): Promise<RoyaltyParams> {
    const res = await provider.get('royalty_params', []);
    const r = res.stack as TupleReader;
    return {
      numerator: r.readNumber(),
      denominator: r.readNumber(),
      royaltyAddress: r.readAddress(),
    };
  }

  async getNftContent(
    provider: ContractProvider,
    itemIndex: bigint,
    individualNftContent: Cell,
  ): Promise<Cell> {
    const res = await provider.get('get_nft_content', [
      { type: 'int', value: itemIndex },
      { type: 'cell', cell: individualNftContent },
    ]);
    return (res.stack as TupleReader).readCell();
  }

  /**
   * Computes the deterministic NFT item address exactly like the on-chain
   * `calcDeployedNftItem` helper.
   */
  itemAddressOf(itemIndex: bigint, itemCode: Cell): Address {
    return NftItem.addressOf(itemIndex, this.address, itemCode);
  }
}
