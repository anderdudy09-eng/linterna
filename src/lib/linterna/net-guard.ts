/**
 * Proteção contra SSRF para a importação de roteiros por link.
 *
 * Só código puro e `node:dns` carregado sob demanda: este arquivo pode ser
 * importado pelo handler do servidor sem arrastar Node para o bundle do cliente.
 */

export class BlockedUrlError extends Error {}

type V4 = [number, number, number, number];

export function parseIPv4(value: string): V4 | null {
  const m = value.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  return parts as V4;
}

/** IPv6 -> 8 grupos de 16 bits. Aceita colchetes, zona (%eth0) e IPv4 embutido. */
export function parseIPv6(value: string): number[] | null {
  let v = value.trim().replace(/^\[|\]$/g, "");
  const zone = v.indexOf("%");
  if (zone >= 0) v = v.slice(0, zone);
  if (!v.includes(":")) return null;

  const tail = v.slice(v.lastIndexOf(":") + 1);
  if (tail.includes(".")) {
    const v4 = parseIPv4(tail);
    if (!v4) return null;
    v = `${v.slice(0, v.lastIndexOf(":") + 1)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }

  const halves = v.split("::");
  if (halves.length > 2) return null;
  const toGroups = (s: string) => (s === "" ? [] : s.split(":"));
  const head = toGroups(halves[0]);
  const rest = halves.length === 2 ? toGroups(halves[1]) : [];
  if (halves.length === 1 && head.length !== 8) return null;
  const fill = 8 - head.length - rest.length;
  if (halves.length === 2 && fill < 1) return null;
  const groups = halves.length === 2 ? [...head, ...Array(fill).fill("0"), ...rest] : head;
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

function blockedV4([a, b, c]: V4): boolean {
  if (a === 0 || a === 10 || a === 127) return true; // "esta rede", privada, loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local / metadata de nuvem
  if (a === 172 && b >= 16 && b <= 31) return true; // privada
  if (a === 192 && b === 0 && c === 0) return true; // protocolo IETF
  if (a === 192 && b === 0 && c === 2) return true; // documentação
  if (a === 192 && b === 168) return true; // privada
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a === 198 && b === 51 && c === 100) return true; // documentação
  if (a === 203 && b === 0 && c === 113) return true; // documentação
  if (a >= 224) return true; // multicast, reservado, broadcast
  return false;
}

const v4From = (hi: number, lo: number): V4 => [hi >> 8, hi & 255, lo >> 8, lo & 255];

/** true se o endereço NÃO é um destino público roteável. Falha fechado em entrada ilegível. */
export function isBlockedIp(address: string): boolean {
  const v4 = parseIPv4(address);
  if (v4) return blockedV4(v4);
  const g = parseIPv6(address);
  if (!g) return true;
  const zeros = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);

  if (zeros(0, 5) && g[5] === 0xffff) return blockedV4(v4From(g[6], g[7])); // ::ffff:a.b.c.d
  if (zeros(0, 6)) return true; // ::, ::1 e ::a.b.c.d (obsoleto)
  if (g[0] === 0x64 && g[1] === 0xff9b && zeros(2, 6)) return blockedV4(v4From(g[6], g[7])); // NAT64
  if (g[0] === 0x2002) return blockedV4(v4From(g[1], g[2])); // 6to4
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentação
  if (g[0] === 0x100 && zeros(1, 4)) return true; // descarte
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

function isIpLiteral(host: string): boolean {
  return parseIPv4(host) !== null || host.includes(":");
}

/** Verificação estática do nome (sem rede). */
export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!host) return true;
  if (isIpLiteral(host)) return isBlockedIp(host);
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  return [".local", ".internal", ".localdomain", ".home.arpa", ".lan", ".intranet"].some((suffix) => host.endsWith(suffix));
}

export type Resolved = { address: string; family?: number };
export type Resolver = (host: string) => Promise<Resolved[]>;

const defaultResolver: Resolver = async (host) => {
  const { lookup } = await import("node:dns/promises");
  return lookup(host, { all: true, verbatim: true });
};

/**
 * Lança BlockedUrlError se a URL não puder ser buscada com segurança:
 * protocolo, credenciais, porta, nome e TODOS os IPs resolvidos.
 *
 * Limite conhecido: o `fetch` resolve o nome de novo, então um DNS malicioso
 * ainda pode trocar a resposta entre esta checagem e a conexão (DNS rebinding).
 * Fechar de vez exige fixar o IP na conexão ou controle de saída na plataforma.
 */
export async function assertPublicUrl(url: URL, resolve: Resolver = defaultResolver): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new BlockedUrlError("Use um link http ou https.");
  if (url.username || url.password) throw new BlockedUrlError("Link com usuário e senha não é aceito.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new BlockedUrlError("Esse endereço não pode ser importado.");
  const host = url.hostname;
  if (isBlockedHostname(host)) throw new BlockedUrlError("Esse endereço não pode ser importado.");
  if (isIpLiteral(host.replace(/^\[|\]$/g, ""))) return;
  let addresses: Resolved[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new BlockedUrlError("Não consegui resolver esse endereço.");
  }
  if (addresses.length === 0 || addresses.some((a) => isBlockedIp(a.address))) {
    throw new BlockedUrlError("Esse endereço não pode ser importado.");
  }
}
