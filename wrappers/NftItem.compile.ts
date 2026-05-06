import { CompilerConfig } from '@ton/blueprint';

export const compile: CompilerConfig = {
  lang: 'tolk',
  entrypoint: 'contracts/nft-item-contract.tolk',
  withStackComments: true,
  withSrcLineComments: true,
  experimentalOptions: '',
};
