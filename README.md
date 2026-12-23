# NFT Tokenization

基于 Scaffold-ETH 2 的 ERC-721 铸造与交易应用，从 Speedrun Ethereum 的 Tokenization 挑战扩展而来。智能合约使用 Solidity 和 Hardhat，前端使用 Next.js、wagmi 和 viem，NFT 图片和元数据存储在 IPFS。

## 功能

| 页面 | 操作 |
| --- | --- |
| `/myNFTs` | 铸造、转移和空投 NFT，查看持仓，批量上架和下架，管理自己的挂牌。 |
| `/create`、`/batchMint` | 上传图片创建 NFT，使用 CSV 模板批量铸造。 |
| `/marketplace`、`/collections` | 搜索、筛选和浏览挂牌，购买 NFT、批量购买，提交、接受或撤回链上报价。 |
| `/blind-auctions`、`/auction-records` | 创建密封报价拍卖，提交和揭示出价，结算并查看拍卖记录。 |

批量市场操作会逐笔请求钱包确认。中途停止时，已确认的交易会保留。

## 本地运行

需要 Node.js 22.10 或更高版本和 Yarn 4.13.0。项目内已固定 Yarn 版本。若系统没有 `corepack`，先执行 `npm install -g corepack`。

```bash
git clone https://github.com/finish-blip/challenge-tokenization.git
cd challenge-tokenization
corepack enable
yarn install --immutable
```

在项目根目录打开几个终端。先在第一个终端运行 `yarn chain`，待本地链启动后，在第二个终端运行 `yarn deploy`。部署会生成前端读取的合约地址和 ABI。在第三个终端运行 `yarn start`，打开 [http://localhost:3000](http://localhost:3000)。

本地 Hardhat RPC 为 `http://127.0.0.1:8545`，链 ID 为 `31337`。可使用页面提供的本地临时钱包，也可连接浏览器扩展钱包。

## 可选配置

| 配置文件 | 变量 | 用途 |
| --- | --- | --- |
| `packages/nextjs/.env.local` | `PINATA_JWT`，或 `PINATA_API_KEY` 和 `PINATA_SECRET_API_KEY` | 自定义图片和元数据上传使用的服务端凭据。预设 NFT 的元数据可使用 Speedrun Ethereum 的公共 IPFS 代理。 |
| `packages/nextjs/.env.local` | `NEXT_PUBLIC_ALCHEMY_API_KEY`、`NEXT_PUBLIC_WALLET_CONNECT_PROJECT_ID` | 可选的浏览器 RPC 和 WalletConnect 配置。 |
| `packages/hardhat/.env` | `ALCHEMY_API_KEY`、`ETHERSCAN_API_KEY` | 使用 Alchemy RPC 或验证已部署合约时填写。 |

从对应的 `.env.example` 复制配置文件。Pinata 凭据和部署钱包凭据只保存在本地服务端配置中。

## 项目结构与验证

- `packages/hardhat` 包含 `YourCollectible`、`NFTMarketplace`、部署脚本和合约测试。
- `packages/nextjs` 包含前端页面、钱包连接、市场交互和 IPFS API。

```bash
yarn test
yarn next:check-types
```

项目采用 MIT 许可证，并保留 Scaffold-ETH 2 的版权声明。[许可证](LICENCE) · [Scaffold-ETH 2](https://github.com/scaffold-eth/scaffold-eth-2) · [Speedrun Ethereum](https://speedrunethereum.com/)
