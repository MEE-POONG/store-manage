/** error ที่ส่งกลับให้หน้าจอได้ตรง ๆ (ข้อความภาษาไทยสำหรับผู้ใช้) */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: "unauthorized" | "forbidden" | "no_branch" | "drawer_closed" | "suspended" | "limit" | "conflict" | "invalid" | "not_found" | "rate_limited",
    public extra?: Record<string, unknown>
  ) {
    super(message);
  }
}

export const invalid = (msg: string) => new ApiError(422, msg, "invalid");
export const forbidden = (msg = "คุณไม่มีสิทธิ์ทำรายการนี้") => new ApiError(403, msg, "forbidden");
export const notFound = (msg = "ไม่พบข้อมูล") => new ApiError(404, msg, "not_found");
