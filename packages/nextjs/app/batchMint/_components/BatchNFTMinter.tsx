"use client";

import { useState } from "react";
import { useAccount, useConfig, usePublicClient } from "wagmi";
import { getAccount } from "wagmi/actions";
import { useDeployedContractInfo, useScaffoldWriteContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { notification } from "~~/utils/scaffold-eth";
import { addToIPFS } from "~~/utils/tokenization/ipfs-fetch";
import nftsMetadata from "~~/utils/tokenization/nftsMetadata";

export const BatchNFTMinter = ({ onBusyChange }: { onBusyChange?: (busy: boolean) => void }) => {
  const { address: connectedAddress, chainId } = useAccount();
  const config = useConfig();
  const { targetNetwork } = useTargetNetwork();
  const { data: collectible } = useDeployedContractInfo({ contractName: "YourCollectible" });
  const [batchSize, setBatchSize] = useState<number>(5);
  const [isMinting, setIsMinting] = useState(false);
  const [mintingProgress, setMintingProgress] = useState<number>(0);
  const [mintError, setMintError] = useState("");

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "YourCollectible" });
  const publicClient = usePublicClient({ chainId: targetNetwork.id });
  const ready = Boolean(connectedAddress && chainId === targetNetwork.id && collectible && publicClient);

  const handleBatchMint = async () => {
    if (!connectedAddress || !publicClient || !ready) {
      notification.error(`请连接 ${targetNetwork.name}，并确认 NFT 合约已部署。`);
      return;
    }

    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 20) {
      notification.error("批量数量必须在1-20之间");
      return;
    }

    setIsMinting(true);
    onBusyChange?.(true);
    setMintingProgress(0);
    setMintError("");
    let notificationId = notification.loading(`开始批量铸造 ${batchSize} 个NFT...`);
    let completed = 0;
    const uploadedMetadata = new Map<number, string>();
    const assertWallet = () => {
      const current = getAccount(config);
      if (current.address !== connectedAddress || current.chainId !== targetNetwork.id) {
        throw new Error("钱包账户或网络已切换，已停止后续铸造。");
      }
    };

    try {
      for (let i = 0; i < batchSize; i++) {
        assertWallet();
        const metadataIndex = i % nftsMetadata.length;
        let path = uploadedMetadata.get(metadataIndex);
        if (!path) {
          const uploadedItem = await addToIPFS(nftsMetadata[metadataIndex]);
          const uploadedPath: unknown = uploadedItem?.path;
          if (typeof uploadedPath !== "string" || !uploadedPath) throw new Error("元数据上传没有返回 CID。");
          path = uploadedPath;
          uploadedMetadata.set(metadataIndex, uploadedPath);
        }

        // Hardhat 自动挖矿下 MetaMask 的 nonce 缓存会滞后，逐笔查询链上最新 nonce 显式传入
        const nonce = await publicClient.getTransactionCount({
          address: connectedAddress,
          blockTag: "pending",
        });

        // 铸造NFT
        assertWallet();
        const hash = await writeContractAsync({
          functionName: "mintItem",
          args: [connectedAddress, path],
          nonce,
        });
        if (!hash) throw new Error("铸造交易未发送，请检查钱包和合约状态。");

        // 更新进度
        completed++;
        setMintingProgress(completed);

        // 更新通知：关闭上一条，记录新通知的 ID
        notification.remove(notificationId);
        notificationId = notification.loading(`已铸造 ${completed}/${batchSize} 个NFT...`);

        // 短暂延迟避免网络拥堵
        if (i < batchSize - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }

      notification.remove(notificationId);
      notification.success(`成功批量铸造了 ${batchSize} 个NFT！`);

      // 重置状态
      setMintingProgress(0);
      setBatchSize(5);
    } catch (error) {
      notification.remove(notificationId);
      const message = `批量铸造中断，已成功铸造 ${completed}/${batchSize} 个 NFT。${error instanceof Error ? error.message : "请稍后重试。"}`;
      setMintError(message);
      notification.error(message);
      console.error("批量铸造错误:", error);
    } finally {
      setIsMinting(false);
      onBusyChange?.(false);
      setMintingProgress(0);
    }
  };

  return (
    <div className="card bg-base-100 shadow-xl w-full max-w-md mx-auto">
      <div className="card-body">
        <h2 className="card-title text-center">Batch Mint NFTs</h2>
        <p className="text-center text-sm opacity-70 mb-4">批量铸造预设NFT集合</p>

        {/* 批量数量选择 */}
        <div className="form-control w-full">
          <label className="label">
            <span className="label-text">铸造数量</span>
            <span className="label-text-alt">1-20个</span>
          </label>
          <input
            type="number"
            min="1"
            max="20"
            value={batchSize}
            onChange={e => setBatchSize(Math.max(1, Math.min(20, parseInt(e.target.value) || 1)))}
            className="input input-bordered w-full"
            disabled={isMinting}
          />
        </div>

        {/* 进度显示 */}
        {isMinting && (
          <div className="mt-4">
            <div className="flex justify-between text-sm mb-2">
              <span>铸造进度</span>
              <span>
                {mintingProgress}/{batchSize}
              </span>
            </div>
            <progress className="progress progress-primary w-full" value={mintingProgress} max={batchSize}></progress>
          </div>
        )}

        {/* 预估费用提示 */}
        <div className="alert alert-info mt-4">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            className="stroke-current shrink-0 w-6 h-6"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            ></path>
          </svg>
          <div>
            <div className="text-sm">将铸造 {batchSize} 个NFT，每个NFT需要一次交易</div>
          </div>
        </div>

        {/* 铸造按钮 */}
        <button
          className="btn btn-accent mt-4"
          onClick={handleBatchMint}
          disabled={isMinting || !ready || batchSize < 1 || batchSize > 20}
        >
          {isMinting ? (
            <>
              <span className="loading loading-spinner loading-sm"></span>
              铸造中... ({mintingProgress}/{batchSize})
            </>
          ) : (
            `批量铸造 ${batchSize} 个NFT`
          )}
        </button>
        {!ready && <p className="text-sm text-warning">请连接 {targetNetwork.name}，并确认 NFT 合约已部署。</p>}
        {mintError && (
          <div role="alert" className="alert alert-error text-sm break-words">
            {mintError}
          </div>
        )}

        {/* 说明文字 */}
        <div className="text-xs opacity-60 mt-2 text-center">
          * 批量铸造将使用预设的NFT元数据
          <br />* 每个NFT需要单独的交易确认
        </div>
      </div>
    </div>
  );
};
