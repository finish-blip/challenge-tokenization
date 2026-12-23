"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Address } from "@scaffold-ui/components";
import { formatEther } from "viem";
import { useScaffoldReadContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { useMarketplace } from "~~/hooks/useMarketplace";
import { groupCollections, groupListings } from "~~/utils/tokenization/marketplace";

export default function CollectionsPage() {
  const { targetNetwork } = useTargetNetwork();
  const marketplace = useMarketplace();
  const { data, error, isLoading, refetch } = useScaffoldReadContract({
    contractName: "NFTMarketplace",
    functionName: "getAllActiveListings",
    query: { enabled: Boolean(marketplace.data && marketplace.supported) },
  });
  const [tab, setTab] = useState<"nftContract" | "seller">("nftContract");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const collections = useMemo(() => groupCollections(data ?? []), [data]);
  const sellers = useMemo(() => groupListings(data ?? [], "seller"), [data]);
  const groups = (tab === "seller" ? sellers : collections).filter(group =>
    group.address.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(groups.length / 8));
  const visiblePage = Math.min(page, pages - 1);
  return (
    <div className="container mx-auto px-4 py-8 space-y-6">
      <h1 className="text-4xl font-bold">Collections</h1>
      <p className="opacity-70">按 NFT 合约地址或卖家汇总在售挂牌，价格单位为 ETH。</p>
      {marketplace.isLoading ? (
        <span className="loading loading-spinner" />
      ) : !marketplace.data ? (
        <div className="alert">{targetNetwork.name} 上未找到市场合约。</div>
      ) : !marketplace.supported ? (
        <div className="alert alert-warning">请重新部署新版市场合约后查看系列统计。</div>
      ) : error ? (
        <div role="alert" className="alert alert-error">
          读取市场失败。
          <button className="btn btn-sm" onClick={() => void refetch()}>
            重试
          </button>
        </div>
      ) : isLoading ? (
        <span className="loading loading-spinner" />
      ) : (
        <>
          <div className="stats stats-vertical md:stats-horizontal shadow w-full bg-base-100">
            <div className="stat">
              <div className="stat-title">在售 NFT</div>
              <div className="stat-value">{data?.length ?? 0}</div>
            </div>
            <div className="stat">
              <div className="stat-title">系列</div>
              <div className="stat-value">{collections.length}</div>
            </div>
            <div className="stat">
              <div className="stat-title">卖家</div>
              <div className="stat-value">{sellers.length}</div>
            </div>
            <div className="stat">
              <div className="stat-title">市场地板价</div>
              <div className="stat-value text-2xl">
                {collections.length ? `${formatEther(collections[0].floor)} ETH` : "—"}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 items-center">
            <div role="tablist" className="tabs tabs-box">
              <button
                role="tab"
                aria-selected={tab === "nftContract"}
                className={`tab ${tab === "nftContract" ? "tab-active" : ""}`}
                onClick={() => {
                  setTab("nftContract");
                  setPage(0);
                }}
              >
                按系列
              </button>
              <button
                role="tab"
                aria-selected={tab === "seller"}
                className={`tab ${tab === "seller" ? "tab-active" : ""}`}
                onClick={() => {
                  setTab("seller");
                  setPage(0);
                }}
              >
                按卖家
              </button>
            </div>
            <input
              aria-label="搜索系列或卖家地址"
              placeholder="搜索地址"
              className="input input-bordered"
              value={search}
              onChange={event => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </div>
          {!groups.length ? (
            <p className="py-10 text-center">暂无符合条件的在售记录。</p>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {groups.slice(visiblePage * 8, (visiblePage + 1) * 8).map(group => (
                  <div key={group.address} className="card bg-base-100 shadow border border-base-300">
                    <div className="card-body">
                      <h2 className="card-title">{tab === "seller" ? "卖家" : "NFT Collection"}</h2>
                      <Address address={group.address} chain={targetNetwork} />
                      <dl className="grid grid-cols-2 gap-3 text-sm">
                        <div>
                          <dt>在售数量</dt>
                          <dd className="font-bold">{group.count}</dd>
                        </div>
                        <div>
                          <dt>{tab === "seller" ? "系列数" : "卖家数"}</dt>
                          <dd className="font-bold">{group.counterparts.size}</dd>
                        </div>
                        <div>
                          <dt>地板价</dt>
                          <dd>{formatEther(group.floor)} ETH</dd>
                        </div>
                        <div>
                          <dt>最高价</dt>
                          <dd>{formatEther(group.ceiling)} ETH</dd>
                        </div>
                        <div>
                          <dt>平均挂牌价</dt>
                          <dd>{formatEther(group.average)} ETH</dd>
                        </div>
                        <div>
                          <dt>挂牌总额</dt>
                          <dd>{formatEther(group.total)} ETH</dd>
                        </div>
                      </dl>
                      <Link
                        className="btn btn-primary btn-sm mt-3"
                        href={`/marketplace?${tab === "seller" ? "seller" : "collection"}=${group.address}`}
                      >
                        浏览 NFT
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
              <nav aria-label="系列分页" className="flex justify-center gap-4 items-center">
                <button className="btn btn-sm" disabled={!visiblePage} onClick={() => setPage(visiblePage - 1)}>
                  上一页
                </button>
                <span>
                  {visiblePage + 1} / {pages}
                </span>
                <button
                  className="btn btn-sm"
                  disabled={visiblePage + 1 >= pages}
                  onClick={() => setPage(visiblePage + 1)}
                >
                  下一页
                </button>
              </nav>
            </>
          )}
        </>
      )}
    </div>
  );
}
