"use client";

import { type SyntheticEvent, useRef, useState } from "react";
import { type Address, getAddress, isAddress, zeroAddress } from "viem";
import { useAccount, useConfig } from "wagmi";
import { getAccount } from "wagmi/actions";
import { useDeployedContractInfo, useScaffoldWriteContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { notification } from "~~/utils/scaffold-eth";
import { getIpfsPath } from "~~/utils/tokenization/ipfs-path";

async function upload(path: string, init: RequestInit) {
  const response = await fetch(path, { ...init, method: "POST" });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || "IPFS 上传失败。");
  return data;
}

export function AirdropMinter() {
  const [recipientsText, setRecipientsText] = useState("");
  const [useHash, setUseHash] = useState(false);
  const [metadataHash, setMetadataHash] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState("");
  const submitting = useRef(false);
  const { address, chainId } = useAccount();
  const config = useConfig();
  const { targetNetwork } = useTargetNetwork();
  const { data: collectible } = useDeployedContractInfo({ contractName: "YourCollectible" });
  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "YourCollectible" });
  const supported = collectible?.abi.some(item => item.type === "function" && item.name === "airdropMint");
  const recipients = recipientsText
    .trim()
    .split(/[\s,，]+/)
    .filter(Boolean);

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || !supported || !address || chainId !== targetNetwork.id) return;
    submitting.current = true;
    try {
      if (!recipients.length || recipients.some(value => !isAddress(value) || value.toLowerCase() === zeroAddress)) {
        throw new Error("请填写有效的非零收件地址。");
      }
      const addresses: Address[] = recipients.map(value => getAddress(value));
      let path = useHash ? getIpfsPath(metadataHash) : null;
      if (!useHash) {
        if (!file || !name.trim()) throw new Error("请选择图片并填写 NFT 名称。");
        setStatus("正在上传图片…");
        const form = new FormData();
        form.append("file", file);
        const image = await upload("/api/ipfs/upload-image", { body: form });
        setStatus("正在创建元数据…");
        const metadata = await upload("/api/ipfs/create-nft-metadata", {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim(), description: description.trim(), imageCid: image?.imageCid }),
        });
        path = typeof metadata?.path === "string" ? getIpfsPath(metadata.path) : null;
      }
      if (!path) throw new Error("请输入有效的 IPFS 元数据 CID 或 URI。");
      const current = getAccount(config);
      if (current.address !== address || current.chainId !== chainId) throw new Error("钱包账户或网络已变更。");
      setStatus("等待钱包确认空投…");
      const hash = await writeContractAsync({ functionName: "airdropMint", args: [addresses, path] });
      if (hash) {
        setRecipientsText("");
        notification.success(`空投成功，已铸造 ${addresses.length} 件 NFT。`);
      }
    } catch (error) {
      notification.error(error instanceof Error ? error.message : "空投失败。");
    } finally {
      submitting.current = false;
      setStatus("");
    }
  };

  return (
    <section className="max-w-4xl w-full mx-auto px-5 my-10">
      <form onSubmit={submit} className="card bg-base-100 border border-base-300 shadow-sm">
        <div className="card-body gap-4">
          <h2 className="card-title text-2xl">NFT 批量空投</h2>
          <p className="text-sm opacity-70">一次交易为每个收件地址铸造一件同款 NFT。重复地址会收到多件。</p>
          {!supported && <div className="alert alert-info">当前网络尚未部署支持空投的合约。</div>}
          <fieldset disabled={Boolean(status)} className="space-y-4">
            <label className="flex flex-col gap-1">
              收件地址（换行、逗号或空格分隔）
              <textarea
                className="textarea textarea-bordered w-full min-h-28"
                value={recipientsText}
                onChange={e => setRecipientsText(e.target.value)}
                placeholder="0x…"
                required
              />
            </label>
            <div className="text-sm">收件数量：{recipients.length}</div>
            <label className="flex gap-2 items-center">
              <input
                type="checkbox"
                className="checkbox checkbox-sm"
                checked={useHash}
                onChange={e => setUseHash(e.target.checked)}
              />{" "}
              使用已有 IPFS 元数据
            </label>
            {useHash ? (
              <label className="flex flex-col gap-1">
                元数据 CID / URI
                <input
                  className="input input-bordered w-full"
                  value={metadataHash}
                  onChange={e => setMetadataHash(e.target.value)}
                  required
                />
              </label>
            ) : (
              <div className="space-y-3">
                <label className="flex flex-col gap-1">
                  NFT 名称
                  <input
                    className="input input-bordered w-full"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    maxLength={100}
                    required
                  />
                </label>
                <label className="flex flex-col gap-1">
                  描述
                  <textarea
                    className="textarea textarea-bordered w-full"
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    maxLength={2000}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  图片文件
                  <input
                    type="file"
                    className="file-input file-input-bordered w-full"
                    accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
                    onChange={e => setFile(e.target.files?.[0] ?? null)}
                    required={!file}
                  />
                </label>
              </div>
            )}
            <button
              className="btn btn-primary w-full"
              disabled={!supported || !recipients.length || chainId !== targetNetwork.id || Boolean(status)}
              type="submit"
            >
              {status || `空投 ${recipients.length} 件 NFT`}
            </button>
          </fieldset>
        </div>
      </form>
    </section>
  );
}
