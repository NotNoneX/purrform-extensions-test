import { describe, expect, test } from "bun:test"
import { OFFICIAL_LIFETIME_DAYS, buildIndex, keepLatest, summaryOf } from "../build-catalog.ts"
import { type CatalogEntry, emptyIndex, packageUrl, parseCatalog, signedMessage, tagOfPackageUrl } from "../lib/catalog.ts"
import type { PackedFile } from "../lib/package.ts"
import { compareVersions } from "../lib/semver.ts"
import { referencedTags } from "../referenced-tags.ts"

const REPO = "purrform/extensions"
const NOW = 1_800_000_000

function packed(id: string, version: string, ext: PackedFile["ext"] = "purrext"): PackedFile {
  return {
    path: `/tmp/${id}-${version}.${ext}`,
    ext,
    isTheme: ext === "purrtheme",
    manifest: { id, version, description: { en: `About ${id}`, "zh-Hans": `关于 ${id}` } },
    sha256: "a".repeat(64),
    size: 100,
  }
}

function entry(id: string, version: string): CatalogEntry {
  return { manifest: { id, version }, sha256: "b".repeat(64), size: 1, package: packageUrl(REPO, id, version, "purrext"), summary: {} }
}

describe("packageUrl", () => {
  test("escapes @ in the release tag", () => {
    expect(packageUrl(REPO, "com.example.hello", "1.2.0", "purrext")).toBe(
      "https://github.com/purrform/extensions/releases/download/com.example.hello%401.2.0/com.example.hello-1.2.0.purrext",
    )
  })

  test("refuses a repository that is not owner/repo", () => {
    expect(() => packageUrl("purrform", "com.example.a", "1.0.0", "purrext")).toThrow()
    expect(() => packageUrl("a/b/c", "com.example.a", "1.0.0", "purrext")).toThrow()
  })

  test("tagOfPackageUrl reads the tag back", () => {
    expect(tagOfPackageUrl(packageUrl(REPO, "com.example.a", "1.0.0-beta.1", "purrpop"))).toBe("com.example.a@1.0.0-beta.1")
    expect(tagOfPackageUrl("https://example.com/x.purrext")).toBeNull()
  })
})

describe("buildIndex", () => {
  test("starts at sequence 1 with a 30-day expiry", () => {
    const index = buildIndex(emptyIndex(), [packed("com.example.a", "1.0.0")], { repository: REPO, now: NOW })
    expect(index.format_version).toBe(1)
    expect(index.sequence).toBe(1)
    expect(index.generated_at_unix).toBe(NOW)
    expect(index.expires_at_unix).toBe(NOW + 30 * 86_400)
    expect(index.revoked).toEqual([])
    expect(index.plugins[0]!.summary).toEqual({ en: "About com.example.a", "zh-Hans": "关于 com.example.a" })
  })

  test("increments the previous sequence even with nothing new (re-sign)", () => {
    const previous = { ...emptyIndex(), sequence: 41, plugins: [entry("com.example.a", "1.0.0")] }
    const index = buildIndex(previous, [], { repository: REPO, now: NOW, lifetimeDays: 7 })
    expect(index.sequence).toBe(42)
    expect(index.expires_at_unix).toBe(NOW + 7 * 86_400)
    expect(index.plugins).toEqual(previous.plugins)
  })

  test("puts themes in themes and plugins in plugins", () => {
    const index = buildIndex(emptyIndex(), [packed("com.example.t", "1.0.0", "purrtheme"), packed("com.example.p", "1.0.0", "purrpop")], {
      repository: REPO,
      now: NOW,
    })
    expect(index.themes.map((e) => e.manifest.id)).toEqual(["com.example.t"])
    expect(index.plugins.map((e) => e.package)).toEqual([
      "https://github.com/purrform/extensions/releases/download/com.example.p%401.0.0/com.example.p-1.0.0.purrpop",
    ])
  })

  test("refuses a version that is already listed", () => {
    const previous = { ...emptyIndex(), plugins: [entry("com.example.a", "1.0.0")] }
    expect(() => buildIndex(previous, [packed("com.example.a", "1.0.0")], { repository: REPO, now: NOW })).toThrow(/already in the catalog/)
  })

  test("refuses reserved ids", () => {
    expect(() => buildIndex(emptyIndex(), [packed("app.purrform.x", "1.0.0")], { repository: REPO, now: NOW })).toThrow(/reserved/)
  })

  test("official kind lists only app.purrform ids, for 120 days, with its own sequence", () => {
    const index = buildIndex(emptyIndex(), [packed("app.purrform.calc", "1.2.0")], { repository: REPO, now: NOW, kind: "official" })
    expect(index.sequence).toBe(1)
    expect(index.expires_at_unix).toBe(NOW + OFFICIAL_LIFETIME_DAYS * 86_400)
    expect(index.revoked).toEqual([])
    expect(index.plugins.map((entry) => entry.manifest.id)).toEqual(["app.purrform.calc"])
    expect(index.plugins[0]!.package).toBe(packageUrl(REPO, "app.purrform.calc", "1.2.0", "purrext"))

    const previous = { ...emptyIndex(), sequence: 8, plugins: [entry("app.purrform.calc", "1.0.0")] }
    const next = buildIndex(previous, [packed("app.purrform.calc", "1.1.0")], { repository: REPO, now: NOW, kind: "official" })
    expect(next.sequence).toBe(9)
    expect(next.expires_at_unix).toBe(NOW + 120 * 86_400)
    expect(next.plugins.map((item) => item.manifest.version)).toEqual(["1.1.0", "1.0.0"])

    expect(() => buildIndex(emptyIndex(), [packed("com.example.a", "1.0.0")], { repository: REPO, now: NOW, kind: "official" })).toThrow(/app\.purrform\./)
    const foreign = { ...emptyIndex(), sequence: 3, plugins: [entry("com.example.a", "1.0.0")] }
    expect(() => buildIndex(foreign, [], { repository: REPO, now: NOW, kind: "official" })).toThrow(/app\.purrform\./)
  })
})

describe("keepLatest", () => {
  test("keeps the newest three versions per id, by semver", () => {
    const versions = ["1.0.0", "1.10.0", "1.2.0", "2.0.0-beta.1", "2.0.0"]
    const kept = keepLatest([...versions.map((v) => entry("com.example.a", v)), entry("com.example.b", "0.1.0")], 3)
    expect(kept.map((e) => `${e.manifest.id}@${e.manifest.version}`)).toEqual([
      "com.example.a@2.0.0",
      "com.example.a@2.0.0-beta.1",
      "com.example.a@1.10.0",
      "com.example.b@0.1.0",
    ])
  })
})

describe("compareVersions", () => {
  test("follows semver precedence", () => {
    const ordered = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.0.1", "1.10.0"]
    for (let i = 1; i < ordered.length; i++) expect(compareVersions(ordered[i - 1]!, ordered[i]!)).toBeLessThan(0)
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0)
    expect(() => compareVersions("1.0", "1.0.0")).toThrow()
  })
})

describe("summaryOf", () => {
  test("falls back to English", () => {
    expect(summaryOf({ description: { en: "Hi" } })).toEqual({ en: "Hi", "zh-Hans": "Hi" })
  })
})

describe("parseCatalog", () => {
  test("verifies an Ed25519-signed envelope", async () => {
    const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair
    const payload = new TextEncoder().encode(JSON.stringify({ ...emptyIndex(), sequence: 5 }))
    const message = signedMessage("ed25519", "purrform.plugin-catalog", payload)
    const signature = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, keys.privateKey, message))
    const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", keys.publicKey)).toString("base64url")
    const doc = JSON.stringify({
      format: "purrform.plugin-catalog",
      payload: Buffer.from(payload).toString("base64url"),
      signatures: [
        { alg: "ml-dsa-65", sig: "AAAA" },
        { alg: "ed25519", sig: Buffer.from(signature).toString("base64url") },
      ],
    })
    // 不认识的算法（以后的抗量子签名）忽略，Ed25519 那个照验。
    expect((await parseCatalog(doc, publicKey)).sequence).toBe(5)
    const onlyFuture = JSON.stringify({ ...JSON.parse(doc), signatures: [{ alg: "ml-dsa-65", sig: "AAAA" }] })
    await expect(parseCatalog(onlyFuture, publicKey)).rejects.toThrow(/does not verify/)
    const oldForm = JSON.stringify({ format: "purrform.plugin-catalog", payload: JSON.parse(doc).payload, signature: "AAAA" })
    await expect(parseCatalog(oldForm, publicKey)).rejects.toThrow(/malformed/)
    const tampered = JSON.stringify({ ...JSON.parse(doc), payload: Buffer.from(JSON.stringify({ ...emptyIndex(), sequence: 6 })).toString("base64url") })
    await expect(parseCatalog(tampered, publicKey)).rejects.toThrow(/does not verify/)
  })
})

describe("referencedTags", () => {
  test("lists each release tag once and refuses foreign hosts", () => {
    const index = { ...emptyIndex(), plugins: [entry("com.example.b", "1.0.0"), entry("com.example.a", "2.0.0")] }
    expect(referencedTags(index)).toEqual(["com.example.a@2.0.0", "com.example.b@1.0.0"])
    const foreign = { ...emptyIndex(), themes: [{ ...entry("com.example.t", "1.0.0"), package: "https://example.com/t.purrtheme" }] }
    expect(() => referencedTags(foreign)).toThrow(/GitHub Releases/)
  })
})
