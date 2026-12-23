import * as chains from "viem/chains";
import deployedContracts from "~~/contracts/deployedContracts";

export type BaseConfig = {
  targetNetworks: readonly chains.Chain[];
  pollingInterval: number;
  alchemyApiKey: string;
  rpcOverrides?: Record<number, string>;
  walletConnectProjectId: string;
  burnerWalletMode: "localNetworksOnly" | "allNetworks" | "disabled";
};

export type ScaffoldConfig = BaseConfig;

const geth = {
  ...chains.localhost,
  name: "Local Geth",
  rpcUrls: { default: { http: ["http://127.0.0.1:8547"] } },
} as const;

// Include Geth once deployment has generated its addresses and ABIs.
const gethNetworks = (geth.id in deployedContracts ? [geth] : []) as typeof deployedContracts extends Record<
  typeof geth.id,
  unknown
>
  ? [typeof geth]
  : [];

const sepoliaNetworks = (
  chains.sepolia.id in deployedContracts ? [chains.sepolia] : []
) as typeof deployedContracts extends Record<typeof chains.sepolia.id, unknown> ? [typeof chains.sepolia] : [];

const scaffoldConfig = {
  // The networks on which your DApp is live
  targetNetworks: [...gethNetworks, chains.hardhat, ...sepoliaNetworks],
  // The interval at which your front-end polls the RPC servers for new data (it has no effect if you only target the local network (default is 4000))
  pollingInterval: 3000,
  alchemyApiKey: process.env.NEXT_PUBLIC_ALCHEMY_API_KEY?.trim() ?? "",
  // If you want to use a different RPC for a specific network, you can add it here.
  // The key is the chain ID, and the value is the HTTP RPC URL
  rpcOverrides: {
    // Example:
    // [chains.mainnet.id]: "https://mainnet.rpc.buidlguidl.com",
  },
  walletConnectProjectId: process.env.NEXT_PUBLIC_WALLET_CONNECT_PROJECT_ID?.trim() ?? "",
  // Configure Burner Wallet visibility:
  // - "localNetworksOnly": only show when all target networks are local (hardhat/anvil)
  // - "allNetworks": show on any configured target networks
  // - "disabled": completely disable
  burnerWalletMode: "localNetworksOnly",
} as const satisfies ScaffoldConfig;

export default scaffoldConfig;
