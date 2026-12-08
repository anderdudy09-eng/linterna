import assert from "node:assert/strict";
import test from "node:test";
import { assertPublicUrl, BlockedUrlError, isBlockedHostname, isBlockedIp, parseIPv6 } from "./net-guard.ts";

test("IPv4 privado, loopback e metadata são bloqueados", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1", "255.255.255.255"]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
});

test("IPv4 público passa", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.15.0.1", "172.32.0.1", "100.63.0.1"]) {
    assert.equal(isBlockedIp(ip), false, ip);
  }
});

test("regressão: IPv4 mapeado em IPv6 não burla o filtro", () => {
  // Estes três passavam no filtro antigo.
  assert.equal(isBlockedIp("::ffff:7f00:1"), true);
  assert.equal(isBlockedIp("::ffff:a9fe:a9fe"), true);
  assert.equal(isBlockedIp("::ffff:a00:5"), true);
  assert.equal(isBlockedIp("::ffff:127.0.0.1"), true);
  assert.equal(isBlockedIp("[0:0:0:0:0:ffff:7f00:1]"), true);
  assert.equal(isBlockedIp("::ffff:808:808"), false); // 8.8.8.8 mapeado é público
});

test("IPv6 especial é bloqueado", () => {
  for (const ip of ["::", "::1", "fe80::1", "fe80::1%eth0", "fc00::1", "fd12:3456::1", "ff02::1", "2001:db8::1", "64:ff9b::7f00:1", "2002:7f00:1::", "2002:a9fe:a9fe::1", "2001:0:4136:e378::1"]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
  for (const ip of ["2606:4700:4700::1111", "2001:4860:4860::8888", "64:ff9b::808:808"]) {
    assert.equal(isBlockedIp(ip), false, ip);
  }
});

test("entrada ilegível falha fechada", () => {
  for (const ip of ["", "abc", "1.2.3", "1.2.3.256", "::g", "1:2:3:4:5:6:7:8:9", "1::2::3"]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
  assert.equal(parseIPv6("::1")?.length, 8);
});

test("nomes internos são bloqueados sem rede", () => {
  for (const h of ["localhost", "LOCALHOST.", "app.localhost", "printer.local", "db.internal", "metadata.google.internal", "x.localdomain", "router.lan", ""]) {
    assert.equal(isBlockedHostname(h), true, h);
  }
  for (const h of ["example.com", "docs.google.com", "localhostx.com"]) assert.equal(isBlockedHostname(h), false, h);
});

test("o parser de URL normaliza formas numéricas e o filtro as pega", () => {
  for (const raw of ["http://2130706433/", "http://127.1/", "http://0x7f.1/", "http://[::ffff:127.0.0.1]/", "http://[::1]/"]) {
    assert.equal(isBlockedHostname(new URL(raw).hostname), true, raw);
  }
});

const publicDns = async () => [{ address: "93.184.216.34", family: 4 }];

test("URL pública passa", async () => {
  await assertPublicUrl(new URL("https://example.com/roteiro.pdf"), publicDns);
  await assertPublicUrl(new URL("http://example.com:80/a"), publicDns);
  await assertPublicUrl(new URL("https://8.8.8.8/a"), publicDns);
});

test("DNS público que resolve para IP privado é bloqueado", async () => {
  // localtest.me e nip.io caem aqui: o nome parece público, o destino não.
  await assert.rejects(assertPublicUrl(new URL("http://localtest.me/"), async () => [{ address: "127.0.0.1" }]), BlockedUrlError);
  await assert.rejects(assertPublicUrl(new URL("http://x.example/"), async () => [{ address: "::ffff:10.0.0.5" }]), BlockedUrlError);
});

test("um único IP privado entre vários resolvidos já bloqueia", async () => {
  const mixed = async () => [{ address: "93.184.216.34" }, { address: "10.0.0.7" }];
  await assert.rejects(assertPublicUrl(new URL("http://x.example/"), mixed), BlockedUrlError);
});

test("falha de DNS e resposta vazia bloqueiam", async () => {
  await assert.rejects(assertPublicUrl(new URL("http://x.example/"), async () => { throw new Error("ENOTFOUND"); }), BlockedUrlError);
  await assert.rejects(assertPublicUrl(new URL("http://x.example/"), async () => []), BlockedUrlError);
});

test("porta não padrão, credenciais e protocolo inválido bloqueiam", async () => {
  await assert.rejects(assertPublicUrl(new URL("http://example.com:6379/"), publicDns), BlockedUrlError);
  await assert.rejects(assertPublicUrl(new URL("http://example.com:8080/"), publicDns), BlockedUrlError);
  await assert.rejects(assertPublicUrl(new URL("https://user:pw@example.com/"), publicDns), BlockedUrlError);
  await assert.rejects(assertPublicUrl(new URL("ftp://example.com/"), publicDns), BlockedUrlError);
  await assert.rejects(assertPublicUrl(new URL("http://[::ffff:7f00:1]/"), publicDns), BlockedUrlError);
});
