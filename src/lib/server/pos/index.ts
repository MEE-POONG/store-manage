import { httpPosClient } from "./http";
import { mockPosClient } from "./mock";
import type { PosClient } from "./types";

export * from "./types";

/** POS_CLIENT=http (ค่าเริ่มต้น: ยิงไป POS_API_URL) | mock (จำลองในตัว ไม่ต่อเครือข่าย) */
export function posClient(): PosClient {
  return (process.env.POS_CLIENT || "http").toLowerCase() === "mock" ? mockPosClient : httpPosClient;
}
