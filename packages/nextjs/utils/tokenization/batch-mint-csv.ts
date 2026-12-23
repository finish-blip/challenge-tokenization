import { isValidNftAttributes } from "./nft-attributes";
import type { NftAttribute } from "./nft-attributes";

export type BatchMintRecord = {
  name: string;
  description: string;
  image: string;
  attributes: NftAttribute[];
};

// Excel-compatible CSV: escaped quotes, commas and newlines inside quoted cells.
function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closed = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else cell += char;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
      closed = false;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
      cell = "";
      closed = false;
    } else if (char === '"' && !cell && !closed) quoted = true;
    else {
      if (closed || char === '"') throw new Error("CSV 引号格式错误，请使用 Excel 的 CSV UTF-8 格式导出。");
      cell += char;
    }
  }
  if (quoted) throw new Error("CSV 中有未闭合的引号。");
  row.push(cell);
  if (row.some(value => value.trim())) rows.push(row);
  return rows;
}

export function parseBatchMintCsv(text: string): BatchMintRecord[] {
  const [header, ...rows] = readCsv(text);
  if (!header || !rows.length) throw new Error("CSV 至少需要表头和一条 NFT 数据。");
  if (rows.length > 20) throw new Error("每批最多支持 20 个 NFT。");
  const columns = header.map(value => value.trim().toLowerCase());
  if (new Set(columns).size !== columns.length) throw new Error("CSV 表头不能重复。");
  if (!["name", "image"].every(key => columns.includes(key))) {
    throw new Error("CSV 必须包含 name 和 image 列，请使用下载的模板。");
  }
  return rows.map((row, index) => {
    const fail = (message: string): never => {
      throw new Error(`第 ${index + 1} 条 NFT：${message}`);
    };
    if (row.length !== columns.length) fail("列数与表头不一致。");
    const get = (key: string) => (row[columns.indexOf(key)] ?? "").trim();
    const name = get("name");
    const description = get("description");
    const image = get("image");
    if (!name || name.length > 100) fail("名称需要 1–100 个字符。");
    if (description.length > 2000) fail("描述不能超过 2000 个字符。");
    if (!image || /[/\\]/.test(image)) fail("image 请填写图片文件名，例如 cat.png，不要填写路径。");
    let attributes: unknown = [];
    try {
      attributes = get("attributes") ? JSON.parse(get("attributes")) : [];
    } catch {
      fail("attributes 必须是 JSON 数组，或留空。");
    }
    if (!isValidNftAttributes(attributes)) fail("属性格式不正确，最多 20 个属性，每项需要 trait_type 和 value。");
    return { name, description, image, attributes: attributes as NftAttribute[] };
  });
}

export function createBatchMintTemplate(): string {
  const rows = [
    ["name", "description", "image", "attributes"],
    ["我的 NFT #1", "第一件作品", "cat.png", JSON.stringify([{ trait_type: "Type", value: "Cat" }])],
    ["我的 NFT #2", "第二件作品", "dog.png", ""],
  ];
  return "\uFEFF" + rows.map(row => row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\r\n");
}
