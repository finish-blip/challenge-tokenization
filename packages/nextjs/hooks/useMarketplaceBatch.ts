"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Hash } from "viem";
import { useAccount, useConfig, usePublicClient } from "wagmi";
import { getAccount } from "wagmi/actions";
import { create } from "zustand";
import { useTargetNetwork } from "~~/hooks/scaffold-eth";
import { notification } from "~~/utils/scaffold-eth";
import { BatchInterruptedError, type BatchProgress, runSequentialBatch } from "~~/utils/tokenization/marketplace-batch";

export const useMarketplaceBatchBusy = create<{ busy: boolean }>(() => ({ busy: false }));

export function useMarketplaceBatch(label: string) {
  const { address, chainId } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const config = useConfig();
  const client = usePublicClient({ chainId: targetNetwork.id });
  const queryClient = useQueryClient();
  const busy = useMarketplaceBatchBusy(state => state.busy);
  const [progress, setProgress] = useState<BatchProgress>();
  const [error, setError] = useState("");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    setProgress(undefined);
    setError("");
  }, [address, targetNetwork.id]);

  const run = async (
    ids: readonly bigint[],
    execute: (id: bigint, nonce: () => Promise<number>) => Promise<Hash | undefined>,
    options?: {
      prepare?: (nonce: () => Promise<number>) => Promise<void>;
      onConfirmed?: (id: bigint) => void;
    },
  ) => {
    // Synchronous shared lock protects both double clicks and other batch panels.
    if (useMarketplaceBatchBusy.getState().busy) return false;
    if (!address || !client || chainId !== targetNetwork.id) {
      setError(`请连接 ${targetNetwork.name} 后操作。`);
      return false;
    }
    const assertContext = () => {
      if (!mounted.current) throw new Error("已离开操作页面，停止剩余交易。");
      const account = getAccount(config);
      if (account.address?.toLowerCase() !== address.toLowerCase() || account.chainId !== targetNetwork.id) {
        throw new Error("钱包账户或网络已切换，已停止后续交易。");
      }
    };
    const nonce = async () => {
      assertContext();
      const value = await client.getTransactionCount({ address, blockTag: "pending" });
      assertContext();
      return value;
    };
    useMarketplaceBatchBusy.setState({ busy: true });
    setError("");
    try {
      const completed = await runSequentialBatch(ids, {
        assertContext,
        prepare: options?.prepare ? () => options.prepare!(nonce) : undefined,
        execute: id => execute(id, nonce),
        onConfirmed: options?.onConfirmed,
        onProgress: setProgress,
      });
      notification.success(`${label}完成，共 ${completed.length} 项。`);
      return true;
    } catch (cause) {
      const completed = cause instanceof BatchInterruptedError ? cause.completed.length : 0;
      const total = cause instanceof BatchInterruptedError ? cause.total : ids.length;
      const message = `${label}中断，已完成 ${completed}/${total} 项。${cause instanceof Error ? cause.message : "请重试。"}`;
      setError(message);
      notification.error(message);
      return false;
    } finally {
      try {
        await queryClient.invalidateQueries({ predicate: query => query.queryKey[0] === "readContract" });
      } finally {
        useMarketplaceBatchBusy.setState({ busy: false });
      }
    }
  };
  return { busy, progress, error, run, client, ready: Boolean(address && client && chainId === targetNetwork.id) };
}
