// Normalize IPFS references without fetching arbitrary user-supplied HTTP URLs.
export function getIpfsPath(value: string): string | null {
  let path = value.trim();
  if (path.startsWith("ipfs://")) {
    path = path.slice(7).replace(/^ipfs\//, "");
  } else if (/^https?:\/\//.test(path)) {
    try {
      const url = new URL(path);
      const prefix = "/ipfs/";
      const index = url.pathname.indexOf(prefix);
      if (index < 0) return null;
      path = url.pathname.slice(index + prefix.length);
    } catch {
      return null;
    }
  }
  const [cid, ...segments] = path.split("/");
  if (!/^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{20,})$/.test(cid)) return null;
  try {
    const encoded = segments.map(segment => {
      const decoded = decodeURIComponent(segment);
      if (!decoded || decoded === "." || decoded === ".." || /[\\/\u0000]/.test(decoded)) {
        throw new Error("Invalid IPFS path");
      }
      return encodeURIComponent(decoded);
    });
    return [cid, ...encoded].join("/");
  } catch {
    return null;
  }
}

export function getNftImageSrc(image: string) {
  const path = getIpfsPath(image);
  return path ? `/api/ipfs/image?path=${encodeURIComponent(path)}` : image;
}
