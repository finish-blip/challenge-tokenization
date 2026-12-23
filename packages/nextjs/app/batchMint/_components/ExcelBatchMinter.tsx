"use client";

import { useRef, useState } from "react";
import type { Hash } from "viem";
import { useAccount, useConfig, usePublicClient } from "wagmi";
import { getAccount } from "wagmi/actions";
import { ArrowDownTrayIcon } from "@heroicons/react/24/outline";
import { useDeployedContractInfo, useScaffoldWriteContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { notification } from "~~/utils/scaffold-eth";
import { createBatchMintTemplate, parseBatchMintCsv } from "~~/utils/tokenization/batch-mint-csv";
import type { BatchMintRecord } from "~~/utils/tokenization/batch-mint-csv";

type Item = BatchMintRecord & { path?: string; hash?: Hash; done?: boolean };
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"];

async function post(path: string, init: RequestInit) {
  const response = await fetch(path, { ...init, method: "POST" });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error ?? "上传失败，请稍后重试。");
  return result;
}

export function ExcelBatchMinter({ onBusyChange }: { onBusyChange?: (busy: boolean) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [active, setActive] = useState<number>();
  const [isReading, setIsReading] = useState(false);
  const running = useRef(false);
  const importVersion = useRef(0);
  const batchWallet = useRef<{ address: string; chainId: number } | null>(null);
  const { address, chainId } = useAccount();
  const config = useConfig();
  const { targetNetwork } = useTargetNetwork();
  const client = usePublicClient({ chainId: targetNetwork.id });
  const { data: contract } = useDeployedContractInfo({ contractName: "YourCollectible" });
  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "YourCollectible" });
  const busy = Boolean(status);
  const completed = items.filter(item => item.done).length;
  const ready = Boolean(address && chainId === targetNetwork.id && contract && client);
  const match = (name: string) => files.find(file => file.name === name);

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([createBatchMintTemplate()], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "nft-batch-template.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importCsv = async (file?: File) => {
    const version = ++importVersion.current;
    setItems([]);
    batchWallet.current = null;
    setError("");
    setActive(undefined);
    if (!file) {
      setIsReading(false);
      return;
    }
    setIsReading(true);
    try {
      if (file.size > 1024 * 1024) throw new Error("CSV 文件不能超过 1 MB。");
      const text = await file.text();
      if (version === importVersion.current) setItems(parseBatchMintCsv(text));
    } catch (e) {
      if (version === importVersion.current) setError(e instanceof Error ? e.message : "CSV 读取失败。");
    } finally {
      if (version === importVersion.current) setIsReading(false);
    }
  };

  const mint = async () => {
    if (running.current || isReading || !items.length || !address || !client || !ready) return;
    setError("");
    const batch = items.map(item => ({ ...item }));
    const owner = { address, chainId: targetNetwork.id };
    const assertWallet = () => {
      const current = getAccount(config);
      if (current.address !== owner.address || current.chainId !== owner.chainId) {
        throw new Error("钱包账户或网络已改变，请切回原账户和网络后继续。");
      }
    };
    const update = () => setItems(batch.map(item => ({ ...item })));
    let index = 0;
    running.current = true;
    onBusyChange?.(true);
    try {
      if (batchWallet.current && (batchWallet.current.address !== address || batchWallet.current.chainId !== chainId)) {
        throw new Error("请切回开始本批次时使用的账户和网络后继续。");
      }
      if (new Set(files.map(file => file.name)).size !== files.length)
        throw new Error("图片文件名重复，请使用唯一的文件名。");
      for (const item of batch) {
        if (item.done || item.path || item.hash) continue;
        const image = match(item.image);
        if (!image) throw new Error(`缺少图片：${item.image}，请上传所有匹配的图片。`);
        if (!IMAGE_TYPES.includes(image.type) || !image.size || image.size > 4 * 1024 * 1024) {
          throw new Error(`${image.name}：请使用不超过 4 MB 的 PNG、JPEG、GIF、WebP 或 AVIF 图片。`);
        }
      }
      batchWallet.current = owner;
      for (index = 0; index < batch.length; index++) {
        const item = batch[index];
        if (item.done) continue;
        setActive(index);
        assertWallet();
        if (!item.path && !item.hash) {
          setStatus(`第 ${index + 1}/${batch.length} 个：正在上传图片…`);
          const form = new FormData();
          form.append("file", match(item.image)!);
          const image = await post("/api/ipfs/upload-image", { body: form });
          if (typeof image?.imageCid !== "string") throw new Error("图片上传未返回 CID。");
          setStatus(`第 ${index + 1}/${batch.length} 个：正在保存元数据…`);
          const metadata = await post("/api/ipfs/create-nft-metadata", {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: item.name,
              description: item.description,
              imageCid: image.imageCid,
              attributes: item.attributes,
            }),
          });
          if (typeof metadata?.path !== "string") throw new Error("元数据上传未返回 CID。");
          item.path = metadata.path;
          update();
        }
        assertWallet();
        if (!item.hash) {
          setStatus(`第 ${index + 1}/${batch.length} 个：请在钱包确认铸造…`);
          const nonce = await client.getTransactionCount({ address, blockTag: "pending" });
          assertWallet();
          const hash = await writeContractAsync(
            { functionName: "mintItem", args: [address, item.path!], nonce },
            {
              onSuccess: hash => {
                item.hash = hash;
                update();
              },
            },
          );
          if (!hash) throw new Error("交易未发送，请检查钱包和合约状态。");
          item.hash = hash;
          update();
        }
        setStatus(`第 ${index + 1}/${batch.length} 个：等待链上确认…`);
        const receipt = await client.waitForTransactionReceipt({
          hash: item.hash,
          onReplaced: replacement => {
            item.hash = replacement.transaction.hash;
            update();
          },
        });
        // A cancelled replacement must not be counted as a successful mint.
        const minted = receipt.logs.some(
          log =>
            log.address.toLowerCase() === contract?.address.toLowerCase() &&
            log.topics[0] === "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" &&
            log.topics[1] === `0x${"0".repeat(64)}` &&
            log.topics[2]?.toLowerCase() === `0x${address.slice(2).toLowerCase().padStart(64, "0")}`,
        );
        if (receipt.status !== "success" || !minted) {
          item.hash = undefined;
          update();
          throw new Error("交易已回滚或取消，可重试本条 NFT。");
        }
        item.done = true;
        update();
      }
      setActive(undefined);
      notification.success(`已完成 ${batch.length} 个自定义 NFT，请到 My NFTs 查看。`);
    } catch (e) {
      const count = batch.filter(item => item.done).length;
      setError(
        `已完成 ${count}/${batch.length} 个。${e instanceof Error ? e.message : "铸造失败。"} 修正后可继续；已确认的项目会跳过。`,
      );
    } finally {
      running.current = false;
      onBusyChange?.(false);
      setStatus("");
    }
  };

  return (
    <section className="card bg-base-100 shadow-xl w-full min-w-0">
      <div className="card-body gap-5">
        <h2 className="card-title">Excel Batch Mint</h2>
        <p className="m-0 text-center text-sm opacity-70">使用 Excel / CSV 批量铸造自定义 NFT</p>
        <button type="button" className="btn btn-outline w-full" onClick={downloadTemplate}>
          <ArrowDownTrayIcon className="h-5 w-5" /> 下载 CSV 模板
        </button>
        <fieldset disabled={busy || isReading} className="flex min-w-0 flex-col gap-5">
          <label className="flex min-w-0 flex-col gap-2 text-sm">
            上传 CSV 文件（包含 NFT 信息，最多 20 条）
            <input
              type="file"
              accept=".csv,text/csv"
              className="file-input file-input-bordered w-full"
              onChange={e => void importCsv(e.target.files?.[0])}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-2 text-sm">
            上传图片文件（支持多选，单张最大 4 MB）
            <input
              type="file"
              accept={IMAGE_TYPES.join(",")}
              multiple
              className="file-input file-input-bordered w-full"
              onChange={e => setFiles(Array.from(e.target.files ?? []))}
            />
          </label>
        </fieldset>
        <div className="text-sm leading-relaxed opacity-70">
          <p className="m-0 font-semibold">使用步骤</p>
          <ol className="mt-2 mb-0 list-decimal pl-5 space-y-1">
            <li>下载模板，在 Excel 中填写后保存为 CSV UTF-8（不支持直接上传 .xlsx）。</li>
            <li>image 列填写完整图片文件名，例如 cat.png；名称和大小写需与上传文件一致。</li>
            <li>attributes 可留空，或按模板填写 JSON 属性数组。</li>
            <li>上传 CSV 和所有图片，检查预览后逐笔确认铸造。</li>
          </ol>
          <p className="mb-0">重新导入 CSV 会开始新批次并清空当前进度；继续原批次时请勿刷新或离开页面。</p>
        </div>
        {isReading && <p role="status">正在读取 CSV…</p>}
        {items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="table table-sm">
                <caption className="mb-2 text-left font-semibold">
                  导入预览 · {items.length} 个 NFT · 已完成 {completed} 个
                </caption>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>名称 / 描述</th>
                    <th>图片文件</th>
                    <th>属性</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td className="max-w-40 break-words whitespace-normal">
                        <strong>{item.name}</strong>
                        <div className="text-xs opacity-60">{item.description || "无描述"}</div>
                      </td>
                      <td className="max-w-40 break-all whitespace-normal">
                        {item.image}
                        <div className={`text-xs ${match(item.image) ? "text-success" : "text-error"}`}>
                          {match(item.image) ? "已匹配" : "未匹配"}
                        </div>
                      </td>
                      <td className="max-w-40 break-words whitespace-normal text-xs">
                        {item.attributes.map(a => `${a.trait_type}: ${a.value}`).join("; ") || "无"}
                      </td>
                      <td>
                        {item.done ? "已铸造" : item.hash ? "待确认" : active === i && busy ? "处理中" : "待铸造"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div aria-live="polite" role="status" className="text-sm">
              {status || `已完成 ${completed}/${items.length} 个`}
              <progress className="progress progress-primary w-full mt-2" value={completed} max={items.length} />
            </div>
            <button
              type="button"
              className="btn btn-accent"
              disabled={busy || isReading || !ready || completed === items.length}
              onClick={() => void mint()}
            >
              {busy ? (
                <>
                  <span className="loading loading-spinner loading-sm" />
                  铸造中…
                </>
              ) : completed === items.length ? (
                "全部铸造完成"
              ) : (
                `批量铸造 ${items.length - completed} 个自定义 NFT`
              )}
            </button>
          </>
        )}
        {!ready && <p className="m-0 text-sm text-warning">请连接 {targetNetwork.name}，并确认 NFT 合约已部署。</p>}
        {error && (
          <div role="alert" className="alert alert-error text-sm break-words">
            {error}
          </div>
        )}
        <p className="m-0 text-center text-xs opacity-60">每个 NFT 需要单独确认交易并支付 Gas，铸造到当前钱包。</p>
      </div>
    </section>
  );
}
