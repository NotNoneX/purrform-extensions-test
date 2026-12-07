import { describe, expect, test } from "bun:test"
import { emptyIndex, packageUrl } from "../lib/catalog.ts"
import { ICON_MAX_BYTES, iconOf, latestEntries, mergeReleases, nextStats, parseStats, recent, tallyReleases } from "../site-data.ts"

const DAY = 86_400
const NOW = 1_800_000_000 + 3_600 // 某天 01:00 UTC
const TODAY = NOW - (NOW % DAY)
const iso = (unix: number) => new Date(unix * 1000).toISOString()
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

describe("tallyReleases", () => {
  test("sums every version of an id and ignores other tags", () => {
    const tallies = tallyReleases([
      { tag_name: "com.example.a@1.0.0", published_at: iso(NOW - 40 * DAY), assets: [{ download_count: 10 }] },
      { tag_name: "com.example.a@1.1.0", published_at: iso(NOW - 2 * DAY), assets: [{ download_count: 5 }, { download_count: 1 }] },
      { tag_name: "plugin-tool-v0.1.0", published_at: iso(NOW), assets: [{ download_count: 99 }] },
      { tag_name: "com.example.b@1.0.0", published_at: null, assets: [{ download_count: 3 }] },
    ])
    expect([...tallies.keys()]).toEqual(["com.example.a"])
    expect(tallies.get("com.example.a")).toEqual({ releases: { "1.0.0": 10, "1.1.0": 6 }, first: NOW - 40 * DAY, updated: NOW - 2 * DAY })
  })

  test("a pruned release keeps its count", () => {
    expect(mergeReleases({ "1.0.0": 10, "1.1.0": 4 }, { "1.1.0": 6, "1.2.0": 1 })).toEqual({ "1.0.0": 10, "1.1.0": 6, "1.2.0": 1 })
  })
})

describe("recent", () => {
  test("subtracts the snapshot from that many days ago", () => {
    const history: [number, number][] = [[TODAY - 31 * DAY, 100], [TODAY - 8 * DAY, 150], [TODAY - 1 * DAY, 190]]
    expect(recent(history, 200, 0, NOW, 30)).toBe(100)
    expect(recent(history, 200, 0, NOW, 7)).toBe(50)
  })

  test("counts everything for a new extension and estimates for an old one without history", () => {
    expect(recent([], 40, NOW - 3 * DAY, NOW, 30)).toBe(40)
    expect(recent([[TODAY - 5 * DAY, 30]], 40, NOW - 300 * DAY, NOW, 30)).toBe(10)
    expect(recent([], 40, NOW - 300 * DAY, NOW, 30)).toBe(0)
  })
})

describe("nextStats", () => {
  test("adds today's snapshot, replaces one taken earlier today and drops old ones", () => {
    const previous = nextStats(["com.example.a"], new Map([["com.example.a", { releases: { "1.0.0": 7 }, first: NOW - 50 * DAY, updated: NOW - DAY }]]), new Map(), null, NOW - 60)
    previous.extensions["com.example.a"]!.history.unshift([TODAY - 40 * DAY, 1], [TODAY - 30 * DAY, 3])
    const stats = nextStats(
      ["com.example.a", "com.example.new"],
      new Map([["com.example.a", { releases: { "1.1.0": 2 }, first: NOW - 50 * DAY, updated: NOW - DAY }]]),
      new Map([["com.example.a", "icons/com.example.a@1.1.0.png"]]),
      previous,
      NOW,
    )
    const a = stats.extensions["com.example.a"]!
    expect(a.releases).toEqual({ "1.0.0": 7, "1.1.0": 2 })
    expect(a.history).toEqual([[TODAY - 30 * DAY, 3], [TODAY, 9]])
    expect(a.recent_30d).toBe(6)
    expect(a.icon).toBe("icons/com.example.a@1.1.0.png")
    expect(stats.extensions["com.example.new"]).toMatchObject({ downloads: 0, icon: null, releases: {}, history: [[TODAY, 0]] })
    expect(parseStats(JSON.stringify(stats))).toEqual(stats)
  })

  test("a malformed previous file is ignored", () => {
    expect(parseStats("not json")).toBeNull()
    expect(parseStats(JSON.stringify({ format: "other" }))).toBeNull()
  })
})

describe("iconOf", () => {
  const pkg = (icon: string, assets: Record<string, string>) => JSON.stringify({ manifest: { icon }, assets })

  test("returns the PNG the manifest names", () => {
    expect(iconOf(pkg("icon.png", { "icon.png": PNG.toString("base64") }))).toEqual(new Uint8Array(PNG))
  })

  test("rejects symbols, missing assets, non-PNG bytes and oversize files", () => {
    expect(iconOf(pkg("hand.wave", {}))).toBeNull()
    expect(iconOf(pkg("icon.png", {}))).toBeNull()
    expect(iconOf(pkg("icon.png", { "icon.png": Buffer.from("GIF89a").toString("base64") }))).toBeNull()
    const big = Buffer.concat([PNG, Buffer.alloc(ICON_MAX_BYTES)])
    expect(iconOf(pkg("icon.png", { "icon.png": big.toString("base64") }))).toBeNull()
  })
})

test("latestEntries keeps the newest version of each id", () => {
  const entry = (id: string, version: string) => ({ manifest: { id, version }, sha256: "a".repeat(64), size: 1, package: packageUrl("o/r", id, version, "purrext"), summary: {} })
  const index = { ...emptyIndex(), plugins: [entry("com.example.a", "1.0.0"), entry("com.example.a", "1.2.0")], themes: [entry("com.example.t", "2.0.0")] }
  expect(latestEntries(index).map((e) => `${e.manifest.id}@${e.manifest.version}`)).toEqual(["com.example.a@1.2.0", "com.example.t@2.0.0"])
})
