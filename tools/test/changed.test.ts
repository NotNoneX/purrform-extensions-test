import { describe, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Change, checkPullRequest, namedProject, parseNameStatus, pendingProjects } from "../changed.ts"
import { versionErrors } from "../check-version.ts"
import { emptyIndex, packageUrl } from "../lib/catalog.ts"
import { isAllowedProjectFile, isValidId, projectOf } from "../lib/projects.ts"
import { diffManifests, renderMarkdown } from "../permissions-diff.ts"

const add = (path: string): Change => ({ status: "A", path })

describe("parseNameStatus", () => {
  test("reads NUL-separated git output", () => {
    expect(parseNameStatus("M\0extensions/com.a.b/main.ts\0D\0README.md\0")).toEqual([
      { status: "M", path: "extensions/com.a.b/main.ts" },
      { status: "D", path: "README.md" },
    ])
  })
})

describe("checkPullRequest", () => {
  test("accepts one project with its usual files", () => {
    const report = checkPullRequest(
      ["manifest.json", "main.ts", "lib/format.ts", "package.json", "bun.lock", "README.md", "icon.png", "tsconfig.json"].map((f) =>
        add(`extensions/com.example.hello/${f}`),
      ),
    )
    expect(report.errors).toEqual([])
    expect(report.projects).toEqual([
      {
        category: "extensions",
        id: "com.example.hello",
        dir: "extensions/com.example.hello",
        ext: "purrext",
        manifest: "extensions/com.example.hello/manifest.json",
        official: false,
      },
    ])
  })

  test("maps extensions and themes to their package kinds", () => {
    expect(checkPullRequest([add("extensions/com.example.pop/manifest.json")]).projects[0]!.ext).toBe("purrext")
    const theme = checkPullRequest([add("themes/com.example.dusk/theme.json")]).projects[0]!
    expect(theme.ext).toBe("purrtheme")
    expect(theme.manifest).toBe("themes/com.example.dusk/theme.json")
  })

  test("refuses two projects in one pull request", () => {
    const report = checkPullRequest([add("extensions/com.example.a/main.ts"), add("themes/com.example.b/theme.json")])
    expect(report.errors.join("\n")).toContain("one project")
  })

  test("refuses files outside the project", () => {
    const report = checkPullRequest([add("extensions/com.example.a/main.ts"), add(".github/workflows/check.yml")])
    expect(report.errors.join("\n")).toContain("outside extensions/com.example.a")
  })

  test("lists nothing for a repository-only change", () => {
    expect(checkPullRequest([add("docs/REVIEW.md")])).toEqual({ projects: [], errors: [] })
  })

  test("refuses unexpected files, node_modules and deep images", () => {
    const errors = checkPullRequest(
      ["run.sh", "node_modules/x/index.js", "assets/icon.png", "lib.wasm", "dist/main.purrext"].map((f) => add(`extensions/com.example.a/${f}`)),
    ).errors
    expect(errors).toHaveLength(5)
  })

  test("allows deleting files but not the manifest", () => {
    expect(checkPullRequest([{ status: "D", path: "extensions/com.example.a/old.sh" }]).errors).toEqual([])
    expect(checkPullRequest([{ status: "D", path: "extensions/com.example.a/manifest.json" }]).errors.join()).toContain("maintainers")
  })

  test("refuses bad and reserved ids", () => {
    expect(checkPullRequest([add("extensions/Hello/main.ts")]).errors.join()).toContain("reverse-DNS")
    expect(checkPullRequest([add("extensions/app.purrform.x/main.ts")]).errors.join()).toContain("reserved")
  })

  test("accepts several official projects and rejects a mix or a community id there", () => {
    const ok = checkPullRequest([
      add("official/extensions/app.purrform.calc/manifest.json"),
      add("official/extensions/app.purrform.calc/main.ts"),
      add("official/extensions/app.purrform.pop/manifest.json"),
    ])
    expect(ok.errors).toEqual([])
    expect(ok.projects.map((project) => project.dir)).toEqual([
      "official/extensions/app.purrform.calc",
      "official/extensions/app.purrform.pop",
    ])
    expect(ok.projects.every((project) => project.official)).toBe(true)
    expect(ok.projects.map((project) => project.ext)).toEqual(["purrext", "purrext"])

    const mixed = checkPullRequest([add("extensions/com.example.a/main.ts"), add("official/extensions/app.purrform.calc/main.ts")])
    expect(mixed.errors.join("\n")).toContain("not both")

    expect(checkPullRequest([add("official/extensions/com.example.calc/main.ts")]).errors.join()).toContain("app.purrform.")
    expect(checkPullRequest([add("official/extensions/app.purrform.calc/main.ts"), add("README.md")]).errors.join()).toContain("outside official/")
  })
})

describe("pendingProjects and namedProject", () => {
  const root = mkdtempSync(join(tmpdir(), "community-repo-"))
  const project = (dir: string, file: string, version: string) => {
    mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, dir, file), JSON.stringify({ id: dir.split("/")[1], version }))
  }
  project("extensions/com.example.a", "manifest.json", "1.1.0")
  project("extensions/com.example.b", "manifest.json", "1.0.0")
  project("themes/com.example.t", "theme.json", "1.0.0")
  mkdirSync(join(root, "extensions/com.example.empty"), { recursive: true })

  test("lists projects whose current version is not published", () => {
    const published = (id: string, version: string) => ({ manifest: { id, version }, sha256: "", size: 1, package: "", summary: {} })
    const index = { ...emptyIndex(), plugins: [published("com.example.a", "1.0.0"), published("com.example.b", "1.0.0")] }
    expect(pendingProjects(root, index).projects.map((p) => p.dir)).toEqual(["extensions/com.example.a", "themes/com.example.t"])
    expect(pendingProjects(root, emptyIndex()).projects).toHaveLength(3)
  })

  test("resolves a named directory", () => {
    expect(namedProject("extensions/com.example.a/", root).projects.map((p) => p.dir)).toEqual(["extensions/com.example.a"])
    expect(namedProject("extensions/com.example.a/", root).projects[0]?.official).toBe(false)
    expect(namedProject("extensions/com.example.none", root).errors).toHaveLength(1)
    expect(namedProject("README.md", root).errors).toHaveLength(1)
  })

  test("compares official projects with the official catalog only", () => {
    const officialRoot = mkdtempSync(join(tmpdir(), "community-repo-official-"))
    const write = (dir: string, version: string) => {
      mkdirSync(join(officialRoot, dir), { recursive: true })
      writeFileSync(join(officialRoot, dir, "manifest.json"), JSON.stringify({ id: dir.split("/").at(-1), version }))
    }
    write("extensions/com.example.a", "1.0.0")
    write("official/extensions/app.purrform.calc", "1.0.0")
    write("official/extensions/app.purrform.pop", "2.0.0")
    const published = (id: string, version: string) => ({ manifest: { id, version }, sha256: "", size: 1, package: "", summary: {} })
    const community = { ...emptyIndex(), plugins: [published("com.example.a", "1.0.0"), published("app.purrform.calc", "9.0.0")] }
    const official = { ...emptyIndex(), plugins: [published("app.purrform.calc", "1.0.0")] }
    const pending = pendingProjects(officialRoot, community, official)
    expect(pending.errors).toEqual([])
    expect(pending.projects.map((project) => `${project.dir} official=${project.official}`)).toEqual(["official/extensions/app.purrform.pop official=true"])
    expect(pendingProjects(officialRoot, community).projects.map((project) => project.dir)).toEqual([
      "official/extensions/app.purrform.calc",
      "official/extensions/app.purrform.pop",
    ])
    expect(namedProject("official/extensions/app.purrform.calc", officialRoot).projects[0]?.official).toBe(true)
    write("official/extensions/com.example.nope", "1.0.0")
    expect(namedProject("official/extensions/com.example.nope", officialRoot).errors.join()).toContain("app.purrform.")
  })
})

describe("project rules", () => {
  test("ids and official paths", () => {
    expect(isValidId("com.example.hello")).toBe(true)
    expect(isValidId("example.hello")).toBe(false)
    expect(isValidId("com.Example.hello")).toBe(false)
    expect(isAllowedProjectFile("src/a.ts")).toBe(true)
    expect(isAllowedProjectFile("../a.ts")).toBe(false)
    expect(projectOf("official/extensions/app.purrform.calc/main.ts")).toEqual({
      category: "extensions",
      id: "app.purrform.calc",
      dir: "official/extensions/app.purrform.calc",
      inner: "main.ts",
      official: true,
    })
    expect(projectOf("extensions/com.example.a/main.ts")?.official).toBe(false)
    expect(projectOf("official/themes/app.purrform.dusk/theme.json")).toBeNull()
    expect(projectOf("official/README.md")).toBeNull()
  })
})

describe("versionErrors", () => {
  const index = {
    ...emptyIndex(),
    plugins: [{ manifest: { id: "com.example.a", version: "1.2.0" }, sha256: "", size: 1, package: packageUrl("o/r", "com.example.a", "1.2.0", "purrext"), summary: {} }],
  }

  test("requires a newer version, a matching directory and kind", () => {
    expect(versionErrors("extensions/com.example.a", "com.example.a", "1.3.0", "purrext", index)).toEqual([])
    expect(versionErrors("extensions/com.example.a", "com.example.a", "1.2.0", "purrext", index).join()).toContain("greater")
    expect(versionErrors("extensions/com.example.a", "com.example.a", "1.2.0-rc.1", "purrext", index).join()).toContain("greater")
    expect(versionErrors("extensions/com.example.a", "com.example.b", "1.0.0", "purrext", index).join()).toContain("directory")
    expect(versionErrors("themes/com.example.a", "com.example.a", "2.0.0", "purrext", index).join()).toContain("top-level")
  })
})

describe("permissions-diff", () => {
  const published = { version: "1.0.0", permissions: ["write_clipboard"], declares: { network: ["api.example.com"] } }
  const current = { version: "1.1.0", permissions: ["write_clipboard", "send_keys"], declares: { network: [], processes: true } }

  test("reports added and removed entries", () => {
    const diff = Object.fromEntries(diffManifests(current, published).map((d) => [d.label, d]))
    expect(diff.permissions!.added).toEqual(["send_keys"])
    expect(diff.permissions!.kept).toEqual(["write_clipboard"])
    expect(diff["declares.network"]!.removed).toEqual(["api.example.com"])
    expect(diff["declares (processes / native)"]!.added).toEqual(["processes"])
  })

  test("renders a warning when the new version asks for more", () => {
    const markdown = renderMarkdown("extensions/com.example.a", current, published)
    expect(markdown).toContain("1.0.0 → **1.1.0**")
    expect(markdown).toContain("[!WARNING]")
    expect(markdown).toContain("`send_keys` ⚠️")
  })
})
