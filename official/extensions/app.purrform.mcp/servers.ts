import { mcp } from "@purrform/api"

/** 「设置 › MCP 服务器」里的一台（ADR-0052）。值由 Purrform 填好，里面可能有令牌。 */
export type Server = Awaited<ReturnType<typeof mcp.servers>>[number]

export const isHttp = (s: Server): s is Extract<Server, { url: string }> => "url" in s

export async function loadServers(): Promise<Server[]> {
  try {
    return await mcp.servers()
  } catch {
    return []
  }
}
