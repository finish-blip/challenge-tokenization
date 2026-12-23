"use client";

import { useEffect, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import Link from "next/link";
import { useAccount, useConfig } from "wagmi";
import { getAccount } from "wagmi/actions";
import { PhotoIcon, PlusIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { RainbowKitCustomConnectButton } from "~~/components/scaffold-eth";
import {
  useDeployedContractInfo,
  useScaffoldReadContract,
  useScaffoldWriteContract,
  useTargetNetwork,
} from "~~/hooks/scaffold-eth";
import { notification } from "~~/utils/scaffold-eth";
import { addToIPFS } from "~~/utils/tokenization/ipfs-fetch";
import { getNftImageSrc } from "~~/utils/tokenization/ipfs-path";
import { isValidNftAttributes } from "~~/utils/tokenization/nft-attributes";
import type { NftAttribute } from "~~/utils/tokenization/nft-attributes";
import nftsMetadata from "~~/utils/tokenization/nftsMetadata";

type CreationMode = "custom" | "preset";
type AttributeRow = { id: number; trait_type: string; value: string };
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"];

async function postToApi(path: string, init: RequestInit) {
  const response = await fetch(path, { ...init, method: "POST" });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? `Request failed (${response.status}).`);
  return data;
}

export const NFTStudio = () => {
  const [mode, setMode] = useState<CreationMode>("custom");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [attributes, setAttributes] = useState<AttributeRow[]>([{ id: 0, trait_type: "Type", value: "Custom Upload" }]);
  const [status, setStatus] = useState("");
  const [mintedName, setMintedName] = useState("");
  const nextAttributeId = useRef(1);
  const submitting = useRef(false);
  const isBusy = status !== "";
  const { address, chainId } = useAccount();
  const config = useConfig();
  const { targetNetwork } = useTargetNetwork();
  const { data: collectible, isLoading: checkingDeployment } = useDeployedContractInfo({
    contractName: "YourCollectible",
  });
  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "YourCollectible" });
  const { data: tokenIdCounter } = useScaffoldReadContract({
    contractName: "YourCollectible",
    functionName: "tokenIdCounter",
    query: { enabled: Boolean(collectible) },
  });
  const preset = nftsMetadata[Number((tokenIdCounter ?? 0n) % BigInt(nftsMetadata.length))];
  const preview =
    mode === "preset" ? preset : { name: name.trim() || "Untitled NFT", description, image: previewUrl, attributes };

  useEffect(() => {
    if (!file) {
      setPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const updateAttribute = (id: number, key: "trait_type" | "value", value: string) => {
    setAttributes(rows => rows.map(row => (row.id === id ? { ...row, [key]: value } : row)));
  };

  const handleMint = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    if (!address || chainId !== targetNetwork.id || !collectible) {
      notification.error(`请连接 ${targetNetwork.name}，并确认 NFT 合约已部署。`);
      return;
    }
    if (mode === "preset" && tokenIdCounter === undefined) return;

    const customAttributes: NftAttribute[] = attributes
      .filter(row => row.trait_type.trim() || row.value.trim())
      .map(row => ({ trait_type: row.trait_type.trim(), value: row.value.trim() }));
    if (mode === "custom" && (!file || !name.trim() || !isValidNftAttributes(customAttributes))) {
      notification.error("请选择图片、填写名称，并为每个属性填写名称和值（或删除空属性）。");
      return;
    }

    submitting.current = true;
    setMintedName("");
    try {
      let metadataPath: string;
      if (mode === "custom") {
        setStatus("正在上传图片到 IPFS…");
        const form = new FormData();
        if (!file) throw new Error("请选择作品图片。");
        form.append("file", file);
        const image = await postToApi("/api/ipfs/upload-image", { body: form });
        if (typeof image?.imageCid !== "string") throw new Error("图片上传未返回 CID。");
        setStatus("正在保存名称、描述和属性…");
        const metadata = await postToApi("/api/ipfs/create-nft-metadata", {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            description: description.trim(),
            imageCid: image.imageCid,
            attributes: customAttributes,
          }),
        });
        if (typeof metadata?.path !== "string") throw new Error("元数据上传未返回 CID。");
        metadataPath = metadata.path;
      } else {
        setStatus("正在上传原版 JSON 元数据…");
        const metadata = await addToIPFS(preset);
        if (typeof metadata?.path !== "string") throw new Error("元数据上传未返回 CID。");
        metadataPath = metadata.path;
      }

      const currentAccount = getAccount(config);
      if (currentAccount.address !== address || currentAccount.chainId !== targetNetwork.id) {
        throw new Error("钱包账户或网络已变更，请确认后重新铸造。");
      }
      setStatus("请在钱包确认铸造，并等待交易完成…");
      const hash = await writeContractAsync({ functionName: "mintItem", args: [address, metadataPath] });
      if (!hash) return;
      setMintedName(mode === "custom" ? name.trim() : preset.name);
      notification.success("NFT 铸造成功！可前往 My NFTs 查看。");
    } catch (error) {
      notification.error(error instanceof Error ? error.message : "铸造失败，请重试。");
    } finally {
      submitting.current = false;
      setStatus("");
    }
  };

  return (
    <>
      <div
        role="group"
        aria-label="选择铸造方式"
        className="mb-6 inline-flex gap-1 rounded-2xl border border-base-300 bg-base-100 p-1.5 shadow-sm"
      >
        <button
          type="button"
          aria-pressed={mode === "custom"}
          disabled={isBusy}
          onClick={() => setMode("custom")}
          className={`btn btn-sm rounded-xl border-0 ${mode === "custom" ? "btn-primary" : "btn-ghost"}`}
        >
          自主创建
        </button>
        <button
          type="button"
          aria-pressed={mode === "preset"}
          disabled={isBusy}
          onClick={() => setMode("preset")}
          className={`btn btn-sm rounded-xl border-0 ${mode === "preset" ? "btn-primary" : "btn-ghost"}`}
        >
          原版 JSON
        </button>
      </div>

      <div className="grid items-start gap-7 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <form onSubmit={handleMint} className="card rounded-3xl border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body gap-6 p-6 sm:p-8">
            <div>
              <h2 className="m-0 text-xl font-bold">{mode === "custom" ? "自定义元数据" : "原版 JSON 预设"}</h2>
              <p className="mb-0 mt-2 text-sm opacity-60">
                {mode === "custom"
                  ? "上传图片，填写名称与属性，铸造属于你的 NFT。"
                  : "沿用原版动物合集，根据链上计数器自动选择下一件作品。"}
              </p>
            </div>
            <fieldset disabled={isBusy} className="flex min-w-0 flex-col gap-5">
              <div hidden={mode !== "custom"} className={mode === "custom" ? "flex flex-col gap-5" : "hidden"}>
                <label className="flex flex-col gap-2 text-sm font-medium">
                  作品图片
                  <input
                    type="file"
                    required={mode === "custom"}
                    accept={IMAGE_TYPES.join(",")}
                    className="file-input file-input-bordered w-full rounded-xl"
                    onChange={event => {
                      const selected = event.target.files?.[0] ?? null;
                      if (
                        selected &&
                        (!IMAGE_TYPES.includes(selected.type) || !selected.size || selected.size > 4 * 1024 * 1024)
                      ) {
                        notification.error("请选择不超过 4 MB 的 PNG、JPEG、GIF、WebP 或 AVIF 图片。");
                        event.target.value = "";
                        setFile(null);
                        return;
                      }
                      setFile(selected);
                    }}
                  />
                  <span className="text-xs font-normal opacity-50">PNG、JPEG、GIF、WebP、AVIF · 最大 4 MB</span>
                </label>
                <label className="flex flex-col gap-2 text-sm font-medium">
                  名称 *
                  <input
                    value={name}
                    onChange={event => setName(event.target.value)}
                    required={mode === "custom"}
                    maxLength={100}
                    placeholder="例如：Midnight Fox"
                    className="input input-bordered w-full rounded-xl"
                  />
                </label>
                <label className="flex flex-col gap-2 text-sm font-medium">
                  描述
                  <textarea
                    value={description}
                    onChange={event => setDescription(event.target.value)}
                    maxLength={2000}
                    rows={4}
                    placeholder="讲述这件作品的故事…"
                    className="textarea textarea-bordered w-full rounded-xl"
                  />
                </label>
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">Attributes</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs rounded-lg"
                      disabled={attributes.length >= 20}
                      onClick={() => {
                        const id = nextAttributeId.current++;
                        setAttributes(rows => [...rows, { id, trait_type: "", value: "" }]);
                      }}
                    >
                      <PlusIcon className="h-3 w-3" />
                      添加属性
                    </button>
                  </div>
                  <div className="space-y-2">
                    {attributes.map(row => (
                      <div key={row.id} className="flex items-center gap-2">
                        <input
                          aria-label="属性名称"
                          placeholder="属性名称"
                          value={row.trait_type}
                          maxLength={80}
                          onChange={event => updateAttribute(row.id, "trait_type", event.target.value)}
                          className="input input-bordered input-sm min-w-0 flex-1 rounded-lg"
                        />
                        <input
                          aria-label="属性值"
                          placeholder="属性值"
                          value={row.value}
                          maxLength={200}
                          onChange={event => updateAttribute(row.id, "value", event.target.value)}
                          className="input input-bordered input-sm min-w-0 flex-1 rounded-lg"
                        />
                        <button
                          type="button"
                          aria-label="删除属性"
                          className="btn btn-ghost btn-square btn-sm rounded-lg"
                          onClick={() => setAttributes(rows => rows.filter(item => item.id !== row.id))}
                        >
                          <XMarkIcon className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div hidden={mode !== "preset"}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold">{preset.name}</span>
                  <span className="badge badge-outline rounded-full">
                    {tokenIdCounter === undefined ? "正在读取链上数据" : "下一枚预设作品"}
                  </span>
                </div>
                <pre
                  aria-label="原版 JSON 元数据"
                  className="max-h-96 overflow-auto rounded-2xl bg-base-200 p-4 text-xs leading-relaxed"
                >
                  {JSON.stringify(preset, null, 2)}
                </pre>
              </div>
            </fieldset>

            <div className="border-t border-base-300 pt-5">
              {!address ? (
                <div className="flex flex-col items-start gap-3">
                  <span className="text-sm opacity-60">连接钱包后即可铸造。</span>
                  <RainbowKitCustomConnectButton />
                </div>
              ) : (
                <>
                  <p className="mt-0 text-xs opacity-60">当前网络：{targetNetwork.name}</p>
                  <button
                    type="submit"
                    className="btn btn-primary w-full rounded-xl"
                    disabled={
                      isBusy ||
                      !collectible ||
                      chainId !== targetNetwork.id ||
                      (mode === "custom" ? !file || !name.trim() : tokenIdCounter === undefined)
                    }
                  >
                    {isBusy && <span className="loading loading-spinner loading-sm" />}
                    {isBusy ? "正在铸造…" : "铸造 NFT"}
                  </button>
                  {!checkingDeployment && !collectible && (
                    <p className="mb-0 text-xs text-error">当前网络未找到 NFT 合约，请检查部署或切换网络。</p>
                  )}
                  {chainId !== targetNetwork.id && (
                    <p className="mb-0 text-xs text-error">请将钱包切换至 {targetNetwork.name}。</p>
                  )}
                </>
              )}
              <p role="status" aria-live="polite" className="mb-0 text-sm">
                {status}
              </p>
              {mintedName && (
                <div role="status" className="mt-4 rounded-xl border border-success/40 bg-success/10 p-4 text-sm">
                  已铸造「{mintedName}」。
                  <Link href="/myNFTs" className="link font-semibold">
                    前往 My NFTs 查看 →
                  </Link>
                </div>
              )}
            </div>
          </div>
        </form>

        <aside className="min-w-0 md:sticky md:top-8">
          <p className="mb-3 mt-0 text-xs font-bold uppercase tracking-[0.2em] opacity-50">Live preview</p>
          <div className="overflow-hidden rounded-3xl border border-base-300 bg-base-100 shadow-sm">
            <div className="relative flex aspect-square items-center justify-center bg-gradient-to-br from-teal-900 via-slate-800 to-slate-950 text-white">
              {preview.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={getNftImageSrc(preview.image)}
                  alt={preview.name}
                  className="absolute inset-0 h-full w-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center gap-3 pb-16 text-white/40">
                  <PhotoIcon className="h-10 w-10" />
                  <span className="text-sm">选择图片后预览</span>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-6 pb-6 pt-16">
                <h3 className="m-0 break-words text-xl font-bold">{preview.name}</h3>
                <p className="mb-0 mt-2 line-clamp-2 break-words text-sm text-white/70">
                  {preview.description || "填写描述后将显示在这里"}
                </p>
              </div>
            </div>
            <div className="p-5">
              <div className="flex flex-wrap gap-2">
                {preview.attributes
                  .filter(attribute => attribute.trait_type.trim() && String(attribute.value).trim())
                  .map((attribute, index) => (
                    <span
                      key={index}
                      className="badge badge-outline h-auto max-w-full break-all rounded-full py-1 text-xs"
                    >
                      {attribute.trait_type}: {attribute.value}
                    </span>
                  ))}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-base-300 pt-4 text-xs opacity-60">
                <span>铸造方式</span>
                <span>{mode === "custom" ? "自主创建" : "原版 JSON"}</span>
              </div>
            </div>
          </div>
          <p className="text-center text-xs leading-relaxed opacity-50">
            预览仅供排版参考，实际链上以 IPFS 元数据为准。
          </p>
        </aside>
      </div>
    </>
  );
};
