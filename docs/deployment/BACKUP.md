# Phương án Backup & Lưu trữ

Mục tiêu: không mất dữ liệu tiến độ / lịch sử, khôi phục được về một thời điểm, giữ bằng chứng
(audit) theo yêu cầu hợp đồng EPC. Đề xuất mục tiêu: **RPO ≤ 15 phút** (khi bật PITR) hoặc ≤ 24 h
(gói Pro không PITR); **RTO ≤ 4 h**.

## 1. Database Backup

| Lớp | Cách làm | Tần suất / giữ |
|---|---|---|
| A. Supabase managed backup | Gói Pro: backup vật lý tự động hằng ngày | 7 ngày (Pro), 14 ngày (Team) |
| B. Point-in-Time Recovery (khuyến nghị cho production) | Add-on PITR (Project Settings → Add-ons) | Khôi phục tới từng giây trong 7–28 ngày |
| C. Bản logic độc lập (ngoài Supabase) | `pg_dump` theo lịch → lưu storage riêng của công ty (mã hóa) | Hằng ngày, giữ 30 bản ngày + 12 bản tháng + bản đóng mỗi milestone hợp đồng |
| D. Trước migration / import lớn | Backup thủ công (lệnh bên dưới) | Theo sự kiện |

Lệnh bản logic (chạy từ máy / CI có Supabase CLI, dùng **session pooler port 5432** hoặc direct connection, không dùng 6543):

```powershell
supabase db dump --db-url "$env:BACKUP_DATABASE_URL" -f "backup_schema_$(Get-Date -Format yyyyMMdd).sql"
```

```powershell
supabase db dump --db-url "$env:BACKUP_DATABASE_URL" --data-only -f "backup_data_$(Get-Date -Format yyyyMMdd).sql"
```

(hoặc `pg_dump --format=custom --no-owner --schema=public --schema=app --schema=auth`).
Biến `BACKUP_DATABASE_URL` đặt trong secret của CI (GitHub Actions secret), không commit.

Kiểm thử khôi phục: **mỗi quý** restore bản C vào một Supabase project riêng (staging), chạy
`/api/health` + so số dòng các bảng chính (activities, progress_updates, audit_log) với production.
Backup chưa từng restore thử = chưa có backup.

## 2. Import File Backup

Hiện trạng (đã có): mỗi lần import lưu `import_batches` (người import, thời gian, tên file,
**SHA-256** của file, data date, chế độ, trạng thái) và **toàn bộ dòng Excel gốc** ở `import_rows`
(JSONB, append-only — trigger chặn sửa / xóa, kể cả người import). Từ đó dựng lại được nội dung đã
import và báo cáo lỗi; **file .xlsx nhị phân gốc chưa được lưu** (định dạng, sheet không import).

Đề xuất (Phase sau, cần bạn đồng ý):
- Lưu file gốc vào **Supabase Storage** bucket riêng `import-files` (private, không public URL),
  đường dẫn `<project_id>/<batch_id>/<sha256>.xlsx`, chỉ server ghi (service role), RLS đọc theo
  quyền `EXPORT_DATA` của dự án; cột `import_batches.storage_path`.
- Bucket bật **versioning / không cho xóa** từ app; vòng đời: giữ suốt dự án + 10 năm sau bàn giao
  (theo yêu cầu lưu hồ sơ hợp đồng) rồi chuyển lưu trữ lạnh.
- Kiểm tra toàn vẹn: hash khi tải xuống phải bằng `file_hash`.

## 3. Schedule Version Backup

Hiện trạng (đã có):
- Mỗi lần import commit tự lưu một **schedule snapshot** (`schedule_snapshots`,
  `schedule_snapshot_activities`, `schedule_snapshot_relationships`) — append-only; có thể lưu thủ công.
- Baseline (`schedule_baselines`) khi **khóa** là bất biến (trigger); baseline mới = version mới.
- Progress: mỗi kỳ một revision mới trong `progress_updates`, không sửa kỳ cũ; kết quả engine theo kỳ
  ở `progress_snapshots`.
- Báo cáo đã phát hành (`project_reports`) đóng băng nội dung JSONB, không xóa được.

Đề xuất bổ sung:
- Xuất định kỳ (mỗi data date) file Excel "Activities + Relationships" của schedule hiện tại
  (Data Export) vào thư mục dự án của công ty — bản đọc được không cần hệ thống.
- Khi đóng dự án: xuất toàn bộ snapshot + baselines + báo cáo APPROVED thành gói lưu trữ.

## 4. Audit Log Retention

Hiện trạng: `audit_log` (mọi bảng nghiệp vụ: user, action, project, record id, old → new, thời gian)
và `security_events` (đăng nhập, khóa tài khoản, ACCESS_DENIED…) — append-only, không có cơ chế tự xóa.

Đề xuất chính sách:

| Dữ liệu | Giữ online | Sau đó |
|---|---|---|
| `audit_log` | Suốt vòng đời dự án + 2 năm | Xuất ra file (CSV/Parquet, mã hóa) lưu trữ 10 năm, rồi mới xóa khỏi DB |
| `security_events` | 2 năm | Lưu trữ 5 năm |
| `local_sessions` / phiên hết hạn | Xóa khi hết hạn + 30 ngày | — |

- Việc xóa / chuyển lưu trữ chỉ thực hiện bằng **migration hoặc job có phê duyệt** (Super Admin +
  Planning Manager), chạy với role chủ sở hữu, ghi lại vào một bảng `retention_runs`; app không có
  chức năng xóa audit.
- Theo dõi dung lượng: audit tăng theo số dòng import (mỗi activity cập nhật = một dòng). Ước tính
  10.000 activity × 52 lần cập nhật / năm ≈ 0,5 triệu dòng / năm / dự án — trong khả năng của Postgres;
  có thể partition theo tháng khi > 50 triệu dòng.

## 5. Trách nhiệm & kiểm tra

| Việc | Ai | Khi nào |
|---|---|---|
| Kiểm tra backup Supabase thành công | Super Admin | Hằng tuần (Dashboard → Database → Backups) |
| pg_dump ngoài Supabase | CI (GitHub Actions có lịch) | Hằng ngày |
| Restore thử | IT + Planning Manager | Hằng quý |
| Backup thủ công trước migration | Người deploy | Mỗi lần thay đổi schema |
