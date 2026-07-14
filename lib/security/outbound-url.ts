import dns from "node:dns/promises";
import { isIP } from "node:net";

export interface ResolvedPublicUrl {
  url: URL;
  address: string;
  family: 4 | 6;
}

export async function resolvePublicUrl(rawUrl: string): Promise<ResolvedPublicUrl> {
  const url = new URL(rawUrl);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("A URL deve usar HTTP ou HTTPS.");
  if (url.username || url.password) throw new Error("A URL não pode conter credenciais.");
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  if (!(["80", "443"].includes(port))) throw new Error("A URL usa uma porta não permitida.");

  const hostname = url.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  const literalFamily = isIP(hostname);
  const addresses = literalFamily
    ? [{ address: hostname, family: literalFamily as 4 | 6 }]
    : await dns.lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicIp(address))) {
    throw new Error("A URL aponta para uma rede privada, reservada ou indisponível.");
  }
  return { url, address: addresses[0].address, family: addresses[0].family as 4 | 6 };
}

export function isPublicIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPublicIpv4(address);
  if (version === 6) return isPublicIpv6(address);
  return false;
}

function isPublicIpv4(address: string): boolean {
  const [first, second, third] = address.split(".").map(Number);
  return !(
    first === 0 || first === 10 || first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 0 && (third === 0 || third === 2)) ||
    (first === 192 && second === 168) ||
    (first === 198 && (second === 18 || second === 19)) ||
    (first === 198 && second === 51 && third === 100) ||
    (first === 203 && second === 0 && third === 113) ||
    first >= 224
  );
}

function isPublicIpv6(address: string): boolean {
  const parts = expandIpv6(address);
  if (!parts) return false;
  const unspecified = parts.every((part) => part === 0);
  const loopback = parts.slice(0, 7).every((part) => part === 0) && parts[7] === 1;
  const uniqueLocal = (parts[0] & 0xfe00) === 0xfc00;
  const linkLocal = (parts[0] & 0xffc0) === 0xfe80;
  const multicast = (parts[0] & 0xff00) === 0xff00;
  const documentation = parts[0] === 0x2001 && parts[1] === 0x0db8;
  const ipv4Mapped = parts.slice(0, 5).every((part) => part === 0) && parts[5] === 0xffff;
  if (ipv4Mapped) {
    const mapped = `${parts[6] >> 8}.${parts[6] & 0xff}.${parts[7] >> 8}.${parts[7] & 0xff}`;
    return isPublicIpv4(mapped);
  }
  return !(unspecified || loopback || uniqueLocal || linkLocal || multicast || documentation);
}

function expandIpv6(address: string): number[] | undefined {
  let normalized = address.toLowerCase();
  const ipv4Suffix = normalized.match(/(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/)?.[1];
  if (ipv4Suffix) {
    if (isIP(ipv4Suffix) !== 4) return undefined;
    const octets = ipv4Suffix.split(".").map(Number);
    const replacement = `${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
    normalized = `${normalized.slice(0, -ipv4Suffix.length)}${replacement}`;
  }
  const halves = normalized.split("::");
  if (halves.length > 2) return undefined;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return undefined;
  const parts = [...left, ...Array.from({ length: halves.length === 2 ? missing : 0 }, () => "0"), ...right]
    .map((part) => Number.parseInt(part, 16));
  return parts.length === 8 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 0xffff)
    ? parts
    : undefined;
}

export function isSupportedExtractorUrl(rawUrl: string): boolean {
  const hostname = new URL(rawUrl).hostname.toLowerCase().replace(/\.+$/, "");
  return hostname === "youtu.be"
    || hostname === "youtube.com"
    || hostname.endsWith(".youtube.com")
    || hostname === "vimeo.com"
    || hostname.endsWith(".vimeo.com");
}
