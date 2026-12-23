import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { hardhat } from "viem/chains";
import { usePublicClient } from "wagmi";
import { useSelectedNetwork } from "~~/hooks/scaffold-eth";
import { Contract, ContractName, UseDeployedContractConfig, contracts } from "~~/utils/scaffold-eth/contract";

type DeployedContractData<TContractName extends ContractName> = {
  data: Contract<TContractName> | undefined;
  isLoading: boolean;
};

/**
 * Gets the matching contract info for the provided contract name from the contracts present in deployedContracts.ts
 * and externalContracts.ts corresponding to targetNetworks configured in scaffold.config.ts
 */
export function useDeployedContractInfo<TContractName extends ContractName>(
  config: UseDeployedContractConfig<TContractName>,
): DeployedContractData<TContractName>;
/**
 * @deprecated Use object parameter version instead: useDeployedContractInfo({ contractName: "YourContract" })
 */
export function useDeployedContractInfo<TContractName extends ContractName>(
  contractName: TContractName,
): DeployedContractData<TContractName>;

export function useDeployedContractInfo<TContractName extends ContractName>(
  configOrName: UseDeployedContractConfig<TContractName> | TContractName,
): DeployedContractData<TContractName> {
  const finalConfig: UseDeployedContractConfig<TContractName> =
    typeof configOrName === "string" ? { contractName: configOrName } : (configOrName as any);

  useEffect(() => {
    if (typeof configOrName === "string") {
      console.warn(
        "Using `useDeployedContractInfo` with a string parameter is deprecated. Please use the object parameter version instead.",
      );
    }
  }, [configOrName]);
  const { contractName, chainId } = finalConfig;
  const selectedNetwork = useSelectedNetwork(chainId);
  const deployedContract = contracts?.[selectedNetwork.id]?.[contractName as ContractName] as Contract<TContractName>;
  const publicClient = usePublicClient({ chainId: selectedNetwork.id });
  // A local chain can restart at the same RPC URL and chain ID, clearing its deployed contracts.
  const deployment = useQuery({
    queryKey: ["deployedContractCode", selectedNetwork.id, deployedContract?.address],
    enabled: Boolean(publicClient && deployedContract),
    queryFn: async () => {
      if (!publicClient || !deployedContract) return false;
      const code = await publicClient.getCode({ address: deployedContract.address });
      return Boolean(code && code !== "0x");
    },
    refetchInterval: selectedNetwork.id === hardhat.id ? 3000 : false,
    retry: false,
  });

  return {
    data: deployment.data && !deployment.isError ? deployedContract : undefined,
    isLoading: Boolean(deployedContract && (!publicClient || deployment.isLoading)),
  };
}
