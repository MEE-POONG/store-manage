import type { PosClient } from "./types";

/**
 * POS จำลองในตัว (ไม่ต่อเครือข่าย) ใช้ตอนยังไม่ได้รัน tools/mock-pos หรือในเทส
 * จำแค่ใน memory ของ process
 * POS_MOCK_FAIL=create,suspend... = ทำให้คำสั่งนั้นล้มเหลว (ทดสอบ retry)
 */
const store = new Map<string, { status: string; planCode: string }>();
const failSet = () => new Set((process.env.POS_MOCK_FAIL || "").split(",").map((s) => s.trim()).filter(Boolean));
function maybeFail(action: string) {
  if (failSet().has(action)) throw new Error(`mock POS: ${action} failed (POS_MOCK_FAIL)`);
}

export const mockPosClient: PosClient = {
  name: "mock",
  async createTenant(input) {
    maybeFail("create");
    if (!store.has(input.tenantId)) store.set(input.tenantId, { status: "active", planCode: input.plan.code });
    return { posTenantRef: `mockpos_${input.tenantId}` };
  },
  async updatePlan(tenantId, input) {
    maybeFail("update_plan");
    const t = store.get(tenantId);
    if (t) t.planCode = input.plan.code;
  },
  async suspend(tenantId) {
    maybeFail("suspend");
    const t = store.get(tenantId);
    if (t) t.status = "suspended";
  },
  async resume(tenantId) {
    maybeFail("resume");
    const t = store.get(tenantId);
    if (t) t.status = "active";
  },
  async cancel(tenantId) {
    maybeFail("cancel");
    const t = store.get(tenantId);
    if (t) t.status = "canceled";
  },
  async getUsage() {
    return { activeBranches: 1, employees: 1, products: 0 };
  },
};
