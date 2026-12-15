import { test } from "node:test";
import assert from "node:assert/strict";
import { lookup } from "node:dns/promises";
import { isPublicAddress, providerFetch, resolvePublicHost } from "../src/outbound.ts";

test("ECS metadata, private/link-local/mapped/transition addresses cannot be provider destinations", async () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.100.100.200", "0.0.0.0", "::1", "::", "::ffff:169.254.169.254", "fc00::1", "fe80::1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::"]) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.equal(isPublicAddress("8.8.8.8"), true);
  assert.equal(isPublicAddress("2606:4700:4700::1111"), true);
  await assert.rejects(providerFetch("https://169.254.169.254/latest/meta-data/"), /private_ai_provider/);
  await assert.rejects(providerFetch("https://100.100.100.200/latest/meta-data/"), /private_ai_provider/);
  await assert.rejects(providerFetch("http://8.8.8.8/"), /invalid_ai_provider/);
  await assert.rejects(providerFetch("https://8.8.8.8:8443/"), /invalid_ai_provider/);
});

test("DNS mixed answers fail closed and all-public answers remain available for connection pinning", async () => {
  const mixed = (async () => [{ address: "8.8.8.8", family: 4 }, { address: "169.254.169.254", family: 4 }]) as unknown as typeof lookup;
  await assert.rejects(resolvePublicHost("provider.example", mixed), /private_ai_provider/);
  const publicOnly = (async () => [{ address: "8.8.8.8", family: 4 }]) as unknown as typeof lookup;
  assert.deepEqual(await resolvePublicHost("provider.example", publicOnly), [{ address: "8.8.8.8", family: 4 }]);
});
