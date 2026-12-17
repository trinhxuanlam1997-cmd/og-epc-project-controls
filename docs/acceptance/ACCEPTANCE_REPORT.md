# Báo cáo nghiệm thu — Phase 10: System Testing, Performance & Deployment

O&G EPC Integrated Project Controls Dashboard · phiên bản 0.1.0 · lập 13-Dec-26 · chốt 15-Dec-26

> **Kết luận:** hệ thống **đang chạy online** tại https://og-epc-project-controls.vercel.app
> (Vercel, vùng Singapore + Supabase PostgreSQL / Auth, Singapore).
> - Kiểm thử tự động đều đạt: 514 test, 57 file.
> - Hiệu năng ở 10.000 activity / 50.000 relationship nằm trong ngưỡng dùng được.
> - Kiểm tra online (mục 6.2): 9/9 mục đạt (mục 7 báo cáo Weekly và mục 9 quên mật khẩu qua e-mail
>   do người dùng xác nhận ngày 17-Dec-26).
> - Trong lúc deploy phát hiện 5 vấn đề (mục 6.3); tất cả đã sửa, có test và đã đưa lên online.
> - Còn mở: chưa có SMTP công ty (xem Known Limitations 2).

---

## 1. Completed Features (Phase 1–10)

| Nhóm | Chức năng | Trạng thái |
|---|---|---|
| Nền tảng | Next.js App Router + TS strict, Tailwind + shadcn/ui, ECharts, 18 menu, header Project / Reporting Date trên URL | Hoàn thành |
| Database | 23 migration PostgreSQL; composite FK theo dự án; RLS; audit trigger; baseline bất biến; raw import append-only | Hoàn thành, chạy trên Supabase |
| Excel Import | Inspect → Validate (không ghi) → Preview Changes → Confirm (1 transaction, stateToken); 4 chế độ; báo cáo lỗi theo dòng / cột | Hoàn thành, đã thử online |
| Excel Export | 5 báo cáo export (import lại được), báo cáo lỗi import, báo cáo Daily / Weekly / Monthly | Hoàn thành |
| Progress Engine | Weighting có phê duyệt; planned / actual / physical / duration %; rollup E/P/C/Pre-comm/Comm; SV / PPI; lịch sử theo Data Date | Hoàn thành, đã thử online |
| Dashboard | 11 KPI, S-curve 4 đường, discipline / area progress, manpower histogram, milestone, bộ lọc liên kết; nêu lý do khi thiếu Planned % | Hoàn thành, đã thử online |
| Schedule / CPM | CPM theo working calendar; logic validation + ngoại lệ; đối chiếu P6; baseline vs current; Gantt; delay analysis; so sánh version | Hoàn thành, đã thử online |
| Construction | Quantities / productivity, workfront 8 điều kiện, manpower, constraint register, recovery plan có phê duyệt | Hoàn thành |
| Reporting | Daily / Weekly / Monthly từ dữ liệu đã xác nhận; narrative có bằng chứng; revision Prepared / Reviewed / Approved; bản in / PDF | Hoàn thành |
| Security | Supabase Auth + stand-in cục bộ; 8 vai trò + Super Admin; ma trận quyền; RLS; kiểm tra quyền ở server; audit + security events; link đặt mật khẩu dùng 1 lần | Hoàn thành, đã thử online |
| Phase 10 | Adapter PostgreSQL (`pg`); `/api/health` (có mã lỗi chẩn đoán); security headers; zip-bomb guard; tối ưu hiệu năng; test nghiệm thu; hướng dẫn deploy + backup | Hoàn thành |

## 2. Known Limitations

**Vận hành online:**

1. **Gói Free của Supabase và Hobby của Vercel.**
   - Supabase Free: không có backup tự động; project bị tạm dừng sau 7 ngày không có truy cập.
   - Vercel Hobby: chỉ dành cho mục đích phi thương mại.
   - Trước khi đưa dữ liệu dự án thật vào: nâng Supabase **Pro** (backup hằng ngày, xem `BACKUP.md`) và Vercel **Pro**.
2. **Chưa có SMTP công ty.**
   - Supabase chỉ gửi vài e-mail mỗi giờ.
   - Gói Free không cho sửa mẫu e-mail, nên link "Quên mật khẩu" chỉ mở được trên **chính trình duyệt đã yêu cầu**.
   - Cách dùng hiện tại: Super Admin cấp **Reset link** (System Settings → Users). Link này mở được trên mọi thiết bị.
   - Khi có SMTP: sửa mẫu Reset Password theo `DEPLOYMENT.md` → Bước 6b.
3. **Hiệu năng** được đo trên laptop (i5-8300H, 8 GB, PGlite trong cùng tiến trình). Online mới kiểm tra với dự án 5 activity: `/api/health` 3–4 ms truy vấn DB. Cần đo lại với dữ liệu thật cỡ lớn.
4. **Giao diện trên điện thoại** chưa được kiểm tra trên website online.

**Chức năng chưa có / còn giới hạn:**

5. **Primavera P6 XER / XML chưa hỗ trợ** (Phase 11). Hiện chỉ import Excel theo template.
6. Material Readiness, Risk Register: trang ở trạng thái "planned" (Phase 12).
7. Các trang Engineering / Procurement / Pre-commissioning / Commissioning / Project Information **chưa nối DB**:
   - dự án mẫu: chỉ hiện SAMPLE DATA;
   - dự án thật: hiện thông báo "not connected".
   - Tiến độ theo phase của dự án thật: xem ở Executive Summary và Progress Reports.
8. Sửa activity / relationship chỉ qua **import Excel** (Update Schedule), chưa có form sửa trực tiếp trên web.
9. **CPM không tương đương P6 trong mọi trường hợp.** Giới hạn hiện tại:
   - tính theo ngày, không theo giờ;
   - chưa áp constraint ngày của activity;
   - LOE / WBS Summary không được schedule.

   Đối chiếu online với file mẫu cho thấy đúng các khác biệt này: P6 TF −5 so với website TF 0 (do P6 có constraint), ngày lệch 1–2 ngày. Trang Critical Path luôn hiện cảnh báo "Not verified as equivalent to Primavera P6". Muốn đánh giá độ khớp thực tế cần dùng bản xuất P6 thật.
10. Bảng tính nhanh của working calendar phủ 1950–2150. Ngoài khoảng này vẫn tính đúng nhưng chậm hơn.

**Hạ tầng:**

11. Vercel giới hạn **body 4,5 MB**: file Excel lớn hơn bị từ chối (app cho phép 20 MB). File 10k / 50k ≈ 2,4 MB.
12. File .xlsx gốc chưa lưu nhị phân; chỉ lưu hash + mọi dòng gốc (`import_rows`). Đề xuất lưu Supabase Storage (`BACKUP.md`).
13. Không có rate limiting riêng ngoài khóa tài khoản sau 5 lần đăng nhập sai. CSP còn `'unsafe-inline'` cho script.
14. Hàm chẩn đoán `app.check_schedule_integrity` (app không gọi) chậm trên mạng rất sâu.
15. Chưa có bộ test E2E tự động bằng trình duyệt; giao diện được kiểm tra thủ công (mục 3.4, 6.2).

## 3. Test Results

### 3.1 Lệnh kiểm tra (chạy lại ngày 15-Dec-26)

| Lệnh | Kết quả |
|---|---|
| `npm run typecheck` (tsc --noEmit) | 0 lỗi |
| `npm run lint` (ESLint) | 0 lỗi, 0 cảnh báo |
| `npm test` (Vitest) | **57 file, 514 test, tất cả đạt** |
| `npm run build` | Thành công (Next.js 16.5.1, Turbopack) |
| `npm run perf` | Đạt: 3 cỡ, kèm kiểm tra tính đúng (mục 5) |

### 3.2 Functional Testing (yêu cầu mục 1)

Luồng nghiệm thu đầu-cuối trên một database: `supabase/tests/acceptance.test.ts` (12 test, đạt). Cột "Online" là kết quả trên website thật (mục 6.2).

| Chức năng | Test nghiệm thu | Online |
|---|---|---|
| Login | sai mật khẩu bị từ chối; đúng → session hợp lệ | ✅ Super Admin + Client |
| Project Selection | chỉ thành viên thấy dự án; URL sai → fallback hợp lệ; người ngoài không chọn được | ✅ |
| Excel Import | preview không ghi gì; commit 5 activity / 4 relationship / progress; raw rows lưu nguyên | ✅ 0 lỗi / 15 dòng, 7 warning |
| Excel Export | export activities đọc lại được như sheet import | ✅ (Client) |
| Activity Management | đổi tên + thêm activity qua Update Schedule; audit old → new | — (chỉ test tự động) |
| Relationship Management | đổi lag 0 → 2, thêm relationship; baseline không đổi | — (chỉ test tự động) |
| Progress Calculation | Overall = Σ(w × %) / Σw = 35 % (tính tay) | ✅ Equal weight: 30,0 % (tính tay) |
| S-Curve | planned / actual không giảm; điểm actual cuối = 35 %; ≤ 100 % | ✅ Planned 100 % / SV −70 / PPI 0,30 |
| Manpower Histogram | dữ liệu ghi nhận hiện trên histogram, không vượt max ngày | — (chưa nhập manpower online) |
| Critical Path | longest path đúng chuỗi; không tuyên bố tương đương P6 | ✅ PIP-002 → PIP-005 |
| Constraint Register | đóng constraint bắt buộc Actual Clearance Date | — (chỉ test tự động) |
| Report Generation | báo cáo tuần có progress + evidence; revision DRAFT; workbook Excel | ✅ người dùng xác nhận 17-Dec-26 |

### 3.3 Data Validation (yêu cầu mục 2)

`src/lib/importers/__tests__/acceptance-data-validation.test.ts` (7 test, đạt) và các test liên quan.

| Kiểm tra | Kết quả |
|---|---|
| Duplicate Activities | `DUPLICATE_ACTIVITY_ID` (kể cả khác hoa / thường): chặn commit, báo đúng dòng / cột |
| Missing Relationships | `UNKNOWN_RELATIONSHIP_ACTIVITY` → chặn. Open start / end → `MISSING_PREDECESSOR` / `MISSING_SUCCESSOR` (warning). Vòng lặp / trùng / tự nối → chặn |
| Invalid Dates | start > finish, actual sau Data Date, actual finish < actual start → chặn |
| Invalid Percentages | ngoài 0–100 → `INVALID_PERCENTAGE` (chặn); DB có check constraint |
| Incorrect Weights | tổng ≠ 100 % / thiếu trọng số → không duyệt được; không có weighting APPROVED → engine từ chối tính |
| Inconsistent Data Date | dòng có Data Date khác / progress sau Data Date → `DATA_DATE_MISMATCH`; Data Date sớm hơn dự án → `DATA_DATE_EARLIER` |
| Incorrect Critical Path Results | CPM so với thuật toán longest-path độc lập trên 4 mạng ngẫu nhiên (FS / SS / FF + lag): ES, EF, LS, LF, TF, critical khớp 100 % |

### 3.4 Kiểm tra trên trình duyệt (bản build production chạy trên máy)

- Dữ liệu: dự án SYNTHETIC 10.000 activity / 50.000 relationship, import qua đúng API.
- Executive Summary: Actual 39,2 % (khớp engine 39,164 %).
- Critical Path: 21 activity critical. Console không có lỗi.

## 4. Security Review (yêu cầu mục 4)

| Hạng mục | Biện pháp | Bằng chứng |
|---|---|---|
| Authentication | Supabase Auth (cookie HttpOnly, `auth.getUser()` mỗi request) / stand-in cục bộ (scrypt, token SHA-256); khóa sau 5 lần sai / 15 phút; link đặt mật khẩu dùng 1 lần, 60 phút, xác minh ở server (`/auth/confirm`, token_hash) | security.test.ts, supabase-admin.test.ts; **online**: đăng nhập + đặt mật khẩu user mới đạt |
| Authorization | 8 vai trò + Super Admin, ma trận quyền; kiểm tra ở server trước service; chặn leo thang quyền bằng trigger | security.test.ts, api-security.test.ts; **online**: Client chỉ xem + export, bị chặn import / weighting / quản trị |
| Database RLS | RLS mọi bảng; tính một lần mỗi câu lệnh; quyền bảng cấp tường minh cho `authenticated` (không cấp `anon`), migration từ chối nếu có bảng chưa bật RLS | rls.test.ts; tương đương 100 % với hàm quyền gốc (11 loại người dùng × 8 hàm); online: 34 policy |
| API Validation | Kiểm tra uuid / ngày / enum / JSON; JSON hỏng → 400; lỗi lạ → 500 chung, không lộ chi tiết | request-validation tests; api-security.test.ts |
| File Upload Security | chỉ .xlsx, ≤ 20 MB, ≤ 100.000 dòng / sheet; kiểm tra central directory ZIP trước khi giải nén; tên file chỉ giữ base name | upload-security.test.ts (7 test) |
| Environment Variables | chỉ 2 biến `NEXT_PUBLIC_*`; `DATABASE_URL` và service role key là biến **Secret** trên Vercel, chỉ đọc ở server; `.env*`, `.data/` không commit (đã kiểm tra trước commit đầu tiên) | api-security.test.ts; quét secrets trước khi push |
| HTTP headers | CSP, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, COOP, **HSTS** trên Vercel; API `Cache-Control: no-store` | **online**: curl xác nhận CSP, HSTS, X-Frame-Options |
| Supabase | Data API tắt cho `public`; tắt tự đăng ký; mật khẩu tối thiểu 10 ký tự | cấu hình Dashboard |
| Audit | audit trigger (user, action, old → new); security_events append-only | security.test.ts |

Rủi ro còn lại: Known Limitations 1, 2, 13.

## 5. Performance Results (yêu cầu mục 3)

- Môi trường: Intel i5-8300H (8 luồng), 8 GB RAM, Node v26.15.0, PGlite trong cùng tiến trình.
- Dữ liệu SYNTHETIC tất định (`src/lib/sample-data/synthetic-schedule.ts`).
- Nguồn số liệu: `docs/acceptance/performance-results.json` (`npm run perf`), `docs/acceptance/display-results.json` (HTTP).

### 5.1 Service (import, tính toán) — ms

| Bước | 1.000 act / 2.500 rel | 5.000 / 12.500 | 10.000 / 50.000 |
|---|---:|---:|---:|
| File Excel | 177 KB | 838 KB | 2.409 KB |
| Đọc Excel (inspect) | 280 | 1.093 | 2.821 |
| Validate + diff (preview) | 297 | 1.232 | 3.520 |
| Commit (1 transaction) | 1.510 | 6.597 | 18.596 |
| **Import tổng** | **2.087** | **8.922** | **24.937** |
| Weighting tạo + duyệt | 162 | 658 | 1.241 |
| Progress Engine | 67 | 315 | 623 |
| Dashboard (KPI + S-curve + histogram) | 192 | 1.071 | 3.409 |
| CPM analysis (logic + CPM + delay + P6 reconcile) | 115 | 482 | 1.191 |
| Báo cáo tuần (đầy đủ) | 308 | 1.629 | 4.548 |
| Export activities (Excel) | 234 | 1.244 | 2.719 |

### 5.2 Hiển thị qua HTTP — bản production, 10.000 / 50.000

| Thao tác | Lần đầu (ms) | Lần 2 (ms) |
|---|---:|---:|
| Upload + đọc file (inspect) | 2.816 | — |
| Preview | 3.834 | — |
| Commit | 18.299 | — |
| Executive Summary | 2.959 | 2.739 |
| Schedule Management | 2.470 | 2.240 |
| Critical Path | 1.324 | 1.290 |
| Construction | 1.404 | 1.451 |
| Manpower | 1.481 | 1.493 |
| Constraint Register | 1.527 | 1.450 |
| Progress Reports | 4.330 | 4.233 |
| Export activities (.xlsx) | 2.711 | — |

### 5.3 Tối ưu đã thực hiện (lỗi hiệu năng nghiêm trọng đã sửa)

| Vấn đề | Trước | Sau |
|---|---|---|
| Kiểm tra vòng lặp sau import: recursive CTE cho từng activity, O(N × E) | 191 s (300 activity) | Tarjan O(N + E) |
| Working calendar đếm từng ngày | CPM 13,5 s (1k) | Bảng đếm tích lũy: 0,1 s |
| `filter` theo từng activity trong logic validation / free float | 354 s phân tích (10k) | Chỉ mục 1 lần: 0,36 s |
| RLS gọi hàm quyền cho từng dòng | báo cáo 11,9 s (3k) | Tính 1 lần mỗi câu lệnh: 2,1 s |
| Báo cáo nạp schedule 2 lần | — | Nạp 1 lần |
| Dòng WBS gốc trong file tạo root trùng → commit lỗi dù preview OK | — | Đã sửa + test |

## 6. Deployment Information (yêu cầu mục 5)

### 6.1 Môi trường

| Hạng mục | Giá trị |
|---|---|
| **URL** | **https://og-epc-project-controls.vercel.app** |
| Mã nguồn | GitHub (Private): `trinhxuanlam1997-cmd/og-epc-project-controls`, nhánh `main`. Mỗi lần push, Vercel tự deploy |
| Hosting | Vercel (gói Hobby), Function Region **sin1 (Singapore)**; route nặng `maxDuration = 300` |
| Database / Auth | Supabase project `og-epc-project-controls` (ref `ctzsnibpdlupiapsrknq`, gói Free, ap-southeast-1); **23 migration** qua `supabase db push --remote`; Data API tắt cho `public`; tắt tự đăng ký |
| Biến môi trường (Vercel, Production) | `DATABASE_URL` (Secret, Transaction pooler 6543), `DATABASE_POOL_MAX` = 5, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (Secret) |
| Kiểm tra sống | `GET /api/health` → `{"status":"ok","database":"postgres","auth":"supabase"}`; khi lỗi trả thêm `reason` (vd. `AUTH_FAILED`) |
| Tài khoản | 1 Super Admin; 1 user vai trò Client (thử phân quyền) |
| Dự án thử | `LSP-EPC` (TEST – Acceptance EPC), import từ file mẫu, Data Date 10-Dec-26, Weighting v2 |
| Hướng dẫn | `docs/deployment/DEPLOYMENT.md`; backup: `docs/deployment/BACKUP.md` |

### 6.2 Kiểm tra website online (14 – 15-Dec-26)

| # | Kiểm tra | Kết quả |
|---|---|---|
| 1 | HTTPS, security headers, `/api/health`; chưa đăng nhập → trang 307 `/login`, API 401 | ✅ |
| 2 | Đăng nhập Super Admin (Supabase Auth) | ✅ |
| 3 | Tạo dự án + import Excel (validate → preview → confirm) | ✅ 5 activity, 4 relationship |
| 4 | Weighting duyệt → Progress / SV / PPI / Delayed | ✅ 30,0 % / −70,0 / 0,30 / 4 (khớp tính tay và ngày BL trong file) |
| 5 | Critical Path (website CPM, đối chiếu P6) | ✅ longest path PIP-002 → PIP-005; khác biệt P6 được liệt kê đúng |
| 6 | Export Excel | ✅ |
| 7 | Báo cáo Weekly (Excel / bản in) | ✅ người dùng xác nhận 17-Dec-26 |
| 8 | Tạo user mới + link đặt mật khẩu; phân quyền Client (chỉ xem + export) | ✅ |
| 9 | Quên mật khẩu qua e-mail | ✅ người dùng xác nhận 17-Dec-26; vẫn còn giới hạn khi chưa có SMTP công ty (Known Limitations 2) |

### 6.3 Vấn đề phát hiện khi deploy (đã sửa, có test, đã đưa online)

| # | Vấn đề | Sửa | Commit |
|---|---|---|---|
| 1 | `sslmode=require` trong `DATABASE_URL` làm `pg` từ chối chứng chỉ Supabase pooler | Bỏ tham số `ssl*` trong URL, app tự bật TLS | `bf93875` |
| 2 | `/api/health` không cho biết lý do lỗi DB (gặp `AUTH_FAILED` do sai mật khẩu trong URL) | Ghi log + trả mã lỗi chung, không lộ bí mật | `e8a0a73` |
| 3 | Project Supabase mới **không tự cấp quyền bảng** cho `authenticated` → không đọc được dự án; header lùi về SAMPLE DATA | Migration `20261220000100_api_role_grants.sql` cấp quyền tường minh; trên Supabase không bao giờ lùi về SAMPLE DATA | `5ddcacc` |
| 4 | Dashboard hiện "—" cho Planned % mà không nói lý do; cấu hình weighting mặc định dùng "Active baseline" dù dự án chưa có baseline | Ghi lý do trên KPI; mặc định BL Start / Finish khi chưa có baseline + cảnh báo | `b45a2f8` |
| 5 | Link mời / đặt mật khẩu của Supabase trả session trong `#fragment`, server không đọc được → user mới không đặt được mật khẩu | Link `token_hash` → `/auth/confirm` (verifyOtp ở server); tạo user không mật khẩu → hiện link ngay | `9d8ac09` |

## 7. Thay đổi trong Phase 10 (file chính)

- **Mới:**
  - `src/lib/db/postgres-database.ts`, `src/app/api/health/route.ts`, `src/app/auth/confirm/route.ts`
  - `src/lib/importers/zip-guard.ts`, `src/lib/domain/dashboard/planned-note.ts`, `src/lib/sample-data/synthetic-schedule.ts`
  - `supabase/migrations/20261219000100_performance.sql`, `supabase/migrations/20261220000100_api_role_grants.sql`
  - `supabase/config.jsonc` (Supabase CLI), `perf/*`, `vitest.perf.config.mts`, `.gitattributes`
- **Test mới:**
  - `supabase/tests/acceptance.test.ts`, `supabase/tests/postgres-adapter.test.ts`
  - `src/lib/importers/__tests__/{acceptance-data-validation,upload-security}.test.ts`
  - `src/lib/domain/cpm/cpm-oracle.test.ts`, `src/app/api/_shared/api-security.test.ts`
  - `src/lib/db/postgres-database.test.ts`, `src/lib/auth/supabase-admin.test.ts`
  - `src/lib/domain/dashboard/planned-note.test.ts`, `src/lib/sample-data/synthetic-schedule.test.ts`
- **Thư viện mới:**
  - `pg` (bắt buộc cho Supabase);
  - dev: `@types/pg`, `@electric-sql/pglite-socket` (chỉ để test adapter).
