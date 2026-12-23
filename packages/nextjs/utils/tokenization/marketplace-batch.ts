import { type Hash, type TransactionReceipt, toEventSelector, toHex } from "viem";

export function assertBatchReceipt(
  receipt: Pick<TransactionReceipt, "status"> & { logs: readonly { address: string; topics: readonly string[] }[] },
  contract: string,
  signature: string,
  id: bigint,
  topicIndex = 1,
) {
  const selector = toEventSelector(signature);
  const topic = toHex(id, { size: 32 });
  if (
    receipt.status !== "success" ||
    !receipt.logs.some(
      log =>
        log.address.toLowerCase() === contract.toLowerCase() &&
        log.topics[0] === selector &&
        log.topics[topicIndex] === topic,
    )
  ) {
    throw new Error("交易未确认预期的市场操作，可能已取消或替换，已停止剩余交易。请刷新列表核对结果。");
  }
}

export type BatchProgress = { done: number; total: number; current?: bigint };

export class BatchInterruptedError extends Error {
  constructor(
    public readonly completed: readonly bigint[],
    public readonly total: number,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : "交易失败，请重试。", { cause });
    this.name = "BatchInterruptedError";
  }
}

export async function runSequentialBatch(
  ids: readonly bigint[],
  options: {
    assertContext: () => void;
    prepare?: () => Promise<void>;
    execute: (id: bigint) => Promise<Hash | undefined>;
    onConfirmed?: (id: bigint) => void;
    onProgress: (progress: BatchProgress) => void;
  },
) {
  const uniqueIds = [...new Set(ids)];
  const completed: bigint[] = [];
  options.onProgress({ done: 0, total: uniqueIds.length });
  try {
    if (!uniqueIds.length) throw new Error("请先选择要操作的 NFT。");
    options.assertContext();
    await options.prepare?.();
    for (const id of uniqueIds) {
      options.assertContext();
      options.onProgress({ done: completed.length, total: uniqueIds.length, current: id });
      const hash = await options.execute(id);
      if (!hash) throw new Error("交易未发送，已停止后续操作。");
      completed.push(id);
      options.onConfirmed?.(id);
      options.onProgress({ done: completed.length, total: uniqueIds.length });
    }
    return completed;
  } catch (error) {
    throw new BatchInterruptedError(completed, uniqueIds.length, error);
  }
}

export type PurchasableListing = {
  tokenId: bigint;
  nftContract: string;
  seller: string;
  price: bigint;
  active: boolean;
};

export function assertPurchasableListing(expected: PurchasableListing, current: PurchasableListing, buyer: string) {
  if (!current.active) throw new Error("所选挂牌已售出、暂停或取消，请刷新市场后重新选择。");
  if (current.seller.toLowerCase() === buyer.toLowerCase()) throw new Error("不能购买自己的 NFT。");
  if (current.price !== expected.price) throw new Error("挂牌价格已变化，已停止购买，请核对新价格后重新选择。");
  if (
    current.tokenId !== expected.tokenId ||
    current.nftContract.toLowerCase() !== expected.nftContract.toLowerCase() ||
    current.seller.toLowerCase() !== expected.seller.toLowerCase()
  ) {
    throw new Error("挂牌信息已变化，请刷新市场后重新选择。");
  }
}
