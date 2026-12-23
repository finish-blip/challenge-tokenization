import { parseEther } from "viem";
import type { AbiFunctionReturnType, ContractAbi } from "~~/utils/scaffold-eth/contract";
import type { NFTMetaData } from "~~/utils/tokenization/nftsMetadata";

export type MarketplaceListing = AbiFunctionReturnType<ContractAbi<"NFTMarketplace">, "getListingsBySeller">[number];
export type MarketplaceNFT = MarketplaceListing & { metadata?: Partial<NFTMetaData> };
export type MarketplaceOffer = AbiFunctionReturnType<ContractAbi<"NFTMarketplace">, "getAllOffers">[number];
export type BasicListing = Pick<
  MarketplaceListing,
  "listingId" | "tokenId" | "nftContract" | "seller" | "price" | "active"
>;
export function isManagedListing(listing: BasicListing): listing is MarketplaceListing {
  return "status" in listing && "createdAt" in listing;
}
export const listingStatuses = ["在售", "已暂停", "已售出", "已取消"];

export function parsePositiveEth(value: string) {
  if (!/^\d+(?:\.\d{1,18})?$/.test(value.trim())) throw new Error("请输入有效的 ETH 金额，最多 18 位小数。");
  const amount = parseEther(value.trim());
  if (amount <= 0n) throw new Error("金额必须大于 0。");
  return amount;
}

export function getCategory(nft: MarketplaceNFT) {
  const category = nft.metadata?.attributes?.find(attribute =>
    ["category", "type", "分类", "类别"].includes(attribute.trait_type.toLowerCase()),
  );
  return category ? String(category.value) : "未分类";
}

export type MarketFilters = {
  search: string;
  category: string;
  collection: string;
  minPrice: string;
  maxPrice: string;
  sort: string;
  seller: string;
  excludeMine: boolean;
};

export function filterAndSortListings(listings: MarketplaceNFT[], filters: MarketFilters, address?: string) {
  const parseBound = (value: string) => {
    if (!value.trim()) return undefined;
    if (!/^\d+(?:\.\d{1,18})?$/.test(value.trim())) throw new Error("价格区间请输入非负 ETH 金额，最多 18 位小数。");
    return parseEther(value.trim());
  };
  const min = parseBound(filters.minPrice);
  const max = parseBound(filters.maxPrice);
  if (min !== undefined && max !== undefined && min > max) throw new Error("最低价不能高于最高价。");
  const search = filters.search.trim().toLowerCase();
  return listings
    .filter(
      nft =>
        (!search ||
          [nft.metadata?.name, nft.metadata?.description, String(nft.tokenId), nft.seller, nft.nftContract].some(
            value => value?.toLowerCase().includes(search),
          )) &&
        (!filters.category || getCategory(nft) === filters.category) &&
        (!filters.collection || nft.nftContract.toLowerCase().includes(filters.collection.trim().toLowerCase())) &&
        (!filters.seller || nft.seller.toLowerCase().includes(filters.seller.trim().toLowerCase())) &&
        (!filters.excludeMine || nft.seller.toLowerCase() !== address?.toLowerCase()) &&
        (min === undefined || nft.price >= min) &&
        (max === undefined || nft.price <= max),
    )
    .sort((a, b) => {
      const compare = (x: bigint, y: bigint) => (x < y ? -1 : x > y ? 1 : 0);
      if (filters.sort === "price-asc") return compare(a.price, b.price) || compare(b.listingId, a.listingId);
      if (filters.sort === "price-desc") return compare(b.price, a.price) || compare(b.listingId, a.listingId);
      if (filters.sort === "token-asc") return compare(a.tokenId, b.tokenId) || compare(b.listingId, a.listingId);
      if (filters.sort === "token-desc") return compare(b.tokenId, a.tokenId) || compare(b.listingId, a.listingId);
      return filters.sort === "oldest" ? compare(a.listingId, b.listingId) : compare(b.listingId, a.listingId);
    });
}

export function groupCollections(listings: readonly BasicListing[]) {
  return groupListings(listings, "nftContract");
}

export function groupListings(listings: readonly BasicListing[], field: "nftContract" | "seller") {
  const groups = new Map<
    string,
    {
      address: MarketplaceListing["nftContract"];
      count: number;
      floor: bigint;
      ceiling: bigint;
      total: bigint;
      counterparts: Set<string>;
    }
  >();
  for (const listing of listings) {
    const key = listing[field].toLowerCase();
    const group = groups.get(key) ?? {
      address: listing[field],
      count: 0,
      floor: listing.price,
      ceiling: listing.price,
      total: 0n,
      counterparts: new Set<string>(),
    };
    group.count++;
    group.total += listing.price;
    if (listing.price < group.floor) group.floor = listing.price;
    if (listing.price > group.ceiling) group.ceiling = listing.price;
    group.counterparts.add(listing[field === "seller" ? "nftContract" : "seller"].toLowerCase());
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(group => ({ ...group, average: group.total / BigInt(group.count) }))
    .sort((a, b) => (a.floor < b.floor ? -1 : a.floor > b.floor ? 1 : 0));
}
