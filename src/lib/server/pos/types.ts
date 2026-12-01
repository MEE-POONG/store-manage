/**
 * สัญญากับแอป POS เวอร์ชัน 1 (ฝั่งเราเป็นคนเรียก) รายละเอียดเต็ม: docs/pos-contract.yaml
 * ทุกคำสั่งทำซ้ำได้ (idempotent): เรียกซ้ำด้วย tenantId เดิมต้องได้ผลเดิม ไม่สร้างของซ้ำ
 */
export interface PosLimits {
  branches: number | null; // null = ไม่จำกัด
  employees: number | null;
  products: number | null;
}

export interface PosPlan {
  code: string;
  name: string;
  limits: PosLimits;
}

export interface PosCreateTenantInput {
  tenantId: string; // id ฝั่งเรา ใช้เป็น key กันสร้างซ้ำ
  slug: string;
  name: string;
  status: "active";
  plan: PosPlan;
  currentPeriodEnd: string | null; // ISO
  owner: { email: string; name: string; phone: string };
  store: {
    shopType: string;
    phone: string;
    address: { line1: string; subdistrict: string; district: string; province: string; postcode: string };
    promptPayId: string | null;
    vatRegistered: boolean;
    taxpayerName: string | null;
    taxId: string | null;
    rdBranchCode: string | null;
    vatRate: number;
    vatMode: string;
    receiptFooter: string | null;
  };
  firstBranch: { no: 1; code: "B01"; name: string };
  seed: "empty";
}

export interface PosUsage {
  activeBranches: number;
  employees: number;
  products: number;
}

export interface PosCallOptions {
  requestId: string; // = ProvisioningJob id ใช้เป็น X-Request-Id / Idempotency-Key
}

export interface PosClient {
  name: "mock" | "http";
  createTenant(input: PosCreateTenantInput, o: PosCallOptions): Promise<{ posTenantRef: string }>;
  updatePlan(tenantId: string, input: { plan: PosPlan; currentPeriodEnd: string | null }, o: PosCallOptions): Promise<void>;
  suspend(tenantId: string, input: { reason: string }, o: PosCallOptions): Promise<void>;
  resume(tenantId: string, input: { currentPeriodEnd: string | null }, o: PosCallOptions): Promise<void>;
  cancel(tenantId: string, input: { reason: string }, o: PosCallOptions): Promise<void>;
  getUsage(tenantId: string): Promise<PosUsage>;
}

/** retryable=false: ข้อมูลผิดสัญญา (4xx) ลองซ้ำก็ไม่หาย ให้คนมาดู */
export class PosError extends Error {
  constructor(message: string, public httpStatus: number | null, public retryable: boolean) {
    super(message);
  }
}
