# Báo cáo nghiệm thu — Phase 10: System Testing, Performance & Deployment

O&G EPC Integrated Project Controls Dashboard · phiên bản 0.1.0 · ngày lập 13-Dec-26

> **Kết luận ngắn:** mọi kiểm thử tự động đều đạt (504 test, 54 file). Hiệu năng ở 10.000 activity /
> 50.000 relationship nằm trong ngưỡng dùng được. **Hệ thống CHƯA được kiểm chứng trên Supabase
> và Vercel thật** (chưa có tài khoản / project). Vì vậy chưa thể tuyên bố "đã vận hành online".
> Cần chạy đủ checklist ở `docs/deployment/DEPLOYMENT.md` → Bước 8 trên môi trường thật, rồi
> ghi kết quả vào mục 6 của báo cáo này.

---

## 1. Completed Features (Phase 1–10)

| Nhóm | Chức năng | Trạng thái |
|---|---|---|
| Nền tảng | Next.js App Router + TS strict, Tailwind + shadcn/ui, ECharts, 18 menu, header Project / Reporting Date trên URL | Hoàn thành |
| Database | 22 migration PostgreSQL; composite FK theo dự án; RLS; audit trigger; baseline bất biến; raw import append-only | Hoàn thành (PGlite) |
| Excel Import | Inspect → Preview (validate + diff, không ghi) → Commit (1 transaction, stateToken); 4 chế độ; báo cáo lỗi theo dòng / cột | Hoàn thành |
| Excel Export | 5 báo cáo export (import lại được), báo cáo lỗi import, báo cáo Daily / Weekly / Monthly | Hoàn thành |
| Progress Engine | Weighting có phê duyệt; planned / actual / physical / duration %; rollup E/P/C/Pre-comm/Comm; SV / PPI; lịch sử theo Data Date | Hoàn thành |
| Dashboard | 11 KPI, S-curve 4 đường, discipline / area progress, manpower histogram, milestone, bộ lọc liên kết | Hoàn thành |
| Schedule / CPM | CPM theo working calendar; logic validation + ngoại lệ; đối chiếu P6; baseline vs current; Gantt; delay analysis; so sánh version | Hoàn thành |
| Construction | Quantities / productivity, workfront 8 điều kiện, manpower, constraint register, recovery plan có phê duyệt | Hoàn thành |
| Reporting | Daily / Weekly / Monthly từ dữ liệu đã xác nhận; narrative có bằng chứng; revision Prepared / Reviewed / Approved; bản in / PDF | Hoàn thành |
| Security | Supabase Auth + stand-in cục bộ; 8 vai trò + Super Admin; ma trận quyền; RLS; kiểm tra quyền ở server; audit + security events | Hoàn thành |
| Phase 10 | Adapter PostgreSQL (`pg`) cho Supabase; `/api/health`; security headers; zip-bomb guard; tối ưu hiệu năng; test nghiệm thu; hướng dẫn deploy + backup | Hoàn thành (trừ kiểm chứng online) |

## 2. Known Limitations

**Chưa kiểm chứng (cần làm khi deploy):**
1. **Chưa chạy trên Supabase / Vercel thật.** Migrations mới chỉ chạy trên PGlite (PostgreSQL chạy WASM) với stub `auth` / roles. Adapter `pg` đã được test qua wire protocol (pglite-socket): kết quả service giống hệt PGlite. Đăng nhập Supabase Auth thật, e-mail reset (SMTP) và cookie trên domain HTTPS chưa được thử.
2. **Số đo hiệu năng lấy trên laptop** (i5-8300H, 8 GB RAM, PGlite trong cùng tiến trình). Trên Supabase, mỗi câu SQL có thêm độ trễ mạng nhưng PostgreSQL native nhanh hơn WASM. Cần đo lại sau khi deploy.

**Chức năng chưa có / còn giới hạn:**

3. **Primavera P6 XER / XML chưa hỗ trợ** (Phase 11). Hiện chỉ import Excel theo template.
4. Material Readiness, Risk Register: trang ở trạng thái "planned" (Phase 12).
5. Các trang Engineering / Procurement / Pre-commissioning / Commissioning / Project Information **chưa nối DB**: chỉ hiện SAMPLE DATA cho dự án mẫu; dự án thật hiện thông báo "not connected". Tiến độ theo phase của dự án thật xem ở Executive Summary và Progress Reports.
6. Sửa activity / relationship chỉ qua **import Excel** (Update Schedule), chưa có form sửa trực tiếp trên web.
7. CPM theo ngày (không theo giờ), chưa áp constraint ngày của activity, LOE / WBS Summary không được schedule. Danh sách này luôn hiện trên trang Critical Path. Không tuyên bố tương đương P6.
8. Bảng tính nhanh của working calendar phủ 1950–2150. Ngày nằm ngoài khoảng này vẫn tính đúng nhưng chậm, vì quay về cách đếm từng ngày.

**Hạ tầng:**

9. Vercel giới hạn **body 4,5 MB**: file Excel lớn hơn bị từ chối trước khi tới app (app cho phép 20 MB). File 10k / 50k ≈ 2,4 MB.
10. File .xlsx gốc chưa lưu nhị phân; chỉ lưu hash + mọi dòng gốc (`import_rows`). Đề xuất lưu Supabase Storage (`BACKUP.md`).
11. Không có rate limiting riêng ngoài khóa tài khoản sau 5 lần đăng nhập sai. CSP còn `'unsafe-inline'` cho script (Next.js App Router chưa dùng nonce).
12. Hàm chẩn đoán `app.check_schedule_integrity` (không được app gọi) vẫn chậm trên mạng rất sâu.
13. Chưa có bộ test E2E tự động bằng trình duyệt. Giao diện được kiểm tra thủ công trên trình duyệt (mục 3.4).

## 3. Test Results

### 3.1 Lệnh kiểm tra (chạy ngày 13-Dec-26)

| Lệnh | Kết quả |
|---|---|
| `npm run typecheck` (tsc --noEmit) | 0 lỗi |
| `npm run lint` (ESLint) | 0 lỗi, 0 cảnh báo |
| `npm test` (Vitest) | **54 file, 504 test — tất cả đạt** |
| `npm run build` | Thành công (Next.js 16.5.1, Turbopack) |
| `npm run perf` | Đạt — 3 cỡ, kèm kiểm tra tính đúng (mục 5) |

### 3.2 Functional Testing (yêu cầu mục 1)

Luồng nghiệm thu đầu-cuối trên một database: `supabase/tests/acceptance.test.ts` (12 test, đạt).

| Chức năng | Test nghiệm thu | Test bổ sung đã có |
|---|---|---|
| Login | sai mật khẩu bị từ chối; đúng → session hợp lệ | security.test.ts (hash, session, reset, lockout) |
| Project Selection | chỉ thành viên thấy dự án; URL sai → fallback hợp lệ; người ngoài không chọn được | navigation/selection.test.ts |
| Excel Import | preview không ghi gì; commit 5 activity / 4 relationship / 3 progress; raw rows lưu nguyên | excel-import.test.ts, validation-rules.test.ts (36) |
| Excel Export | export activities đọc lại được như sheet import | excel-import.test.ts |
| Activity Management | đổi tên + thêm activity qua Update Schedule; audit old → new | history-and-baselines.test.ts |
| Relationship Management | đổi lag 0 → 2, thêm relationship; baseline không đổi | integrity.test.ts |
| Progress Calculation | Overall = Σ(w × %) / Σw = 35 % (tính tay) | engine.test.ts (39), progress-engine.test.ts (tái tạo seed < 0,01) |
| S-Curve | planned / actual không giảm; điểm actual cuối = 35 %; ≤ 100 % | s-curve.test.ts, dashboard.test.ts |
| Manpower Histogram | dữ liệu ghi nhận hiện trên histogram, không vượt max ngày | manpower.test.ts |
| Critical Path | longest path đúng chuỗi PIP-002 → PIP-006; không tuyên bố tương đương P6 | cpm.test.ts (23), **cpm-oracle.test.ts** (4 mạng ngẫu nhiên tới 1.000 / 4.000) |
| Constraint Register | đóng constraint bắt buộc Actual Clearance Date | construction.test.ts |
| Report Generation | báo cáo tuần có progress 35 % + evidence; revision DRAFT; workbook Excel | reporting.test.ts |

### 3.3 Data Validation (yêu cầu mục 2)

`src/lib/importers/__tests__/acceptance-data-validation.test.ts` (7 test, đạt) và các test liên quan.

| Kiểm tra | Kết quả |
|---|---|
| Duplicate Activities | `DUPLICATE_ACTIVITY_ID` (cả khác hoa / thường), chặn commit, báo đúng dòng / cột |
| Missing Relationships | `UNKNOWN_RELATIONSHIP_ACTIVITY` chặn; open start / end → `MISSING_PREDECESSOR` / `MISSING_SUCCESSOR` (warning); vòng lặp / trùng / tự nối bị chặn |
| Invalid Dates | start > finish, actual sau Data Date, actual finish < actual start → chặn |
| Invalid Percentages | ngoài 0–100 → `INVALID_PERCENTAGE` (chặn); DB có check constraint |
| Incorrect Weights | tổng ≠ 100 % / thiếu trọng số → không duyệt được; không có weighting APPROVED → engine từ chối tính |
| Inconsistent Data Date | dòng có Data Date khác / progress sau Data Date → `DATA_DATE_MISMATCH`; Data Date sớm hơn dự án → `DATA_DATE_EARLIER` |
| Incorrect Critical Path Results | CPM so với thuật toán longest-path độc lập trên 4 mạng ngẫu nhiên (FS / SS / FF + lag): ES, EF, LS, LF, TF, critical khớp 100 % |

### 3.4 Kiểm tra trên trình duyệt (bản build production, `next start`)

Dữ liệu dùng: dự án SYNTHETIC 10.000 activity / 50.000 relationship, import qua đúng API, DB tạm riêng (không đụng DB dev).
- Đăng nhập → Executive Summary: 10.000 activity, Actual 39,2 % (khớp engine 39,164 %).
- Critical Path: critical path 21 activity, project finish 24-Apr-28, cảnh báo "Not verified as equivalent to Primavera P6". Console không có lỗi.
- Chưa đăng nhập: trang → 307 `/login`, API → 401. `/api/health` → `{"status":"ok"}`.

## 4. Security Review (yêu cầu mục 4)

| Hạng mục | Biện pháp | Bằng chứng |
|---|---|---|
| Authentication | Supabase Auth (cookie HttpOnly, `auth.getUser()` mỗi request) / stand-in cục bộ (scrypt, token SHA-256); khóa sau 5 lần sai / 15 phút; reset dùng 1 lần, 60 phút; không lộ tài khoản | security.test.ts (8 test auth) |
| Authorization | 8 vai trò + Super Admin, ma trận quyền; kiểm tra ở server trước service (`requireAccess` / `requireRecordAccess` / `requireSuperAdmin`); chặn leo thang quyền bằng trigger | security.test.ts; **api-security.test.ts**: quét tĩnh mọi route — route ghi / export đều có kiểm tra |
| Database RLS | RLS mọi bảng nghiệp vụ; Phase 10 đổi sang dạng tính một lần mỗi câu lệnh (`viewable_project_ids`, `permitted_project_ids`) | rls.test.ts; test mới chứng minh **tương đương 100 %** với hàm quyền gốc cho 11 loại người dùng × 8 hàm |
| API Validation | Kiểm tra uuid / ngày / enum / JSON; JSON hỏng → 400; lỗi lạ → 500 chung, không lộ chi tiết | 4 file request-validation.test.ts; api-security.test.ts |
| File Upload Security | chỉ .xlsx, ≤ 20 MB, ≤ 100.000 dòng / sheet; chữ ký ZIP; **kiểm tra central directory trước khi giải nén** (zip bomb, tỷ lệ nén, số part, path traversal); tên file chỉ giữ base name ≤ 255; công thức chỉ đọc giá trị, không thực thi | **upload-security.test.ts** (7 test: CSV / .xls / HTML / EXE, file hỏng, zip bomb 40 MB → 40 KB, vượt dòng) |
| Environment Variables | chỉ 2 biến `NEXT_PUBLIC_*` (URL + anon key); service role key chỉ đọc trong module `server-only`; `DATABASE_URL` chỉ ở server; `.env*` và `.data/` bị gitignore; `.env.example` không có giá trị | api-security.test.ts, security.test.ts |
| HTTP headers | CSP, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, COOP; HSTS + upgrade-insecure-requests trên HTTPS (Vercel); API `Cache-Control: no-store`; ẩn `X-Powered-By` | curl trên bản production; api-security.test.ts |
| Audit | audit trigger (user, action, old → new) trên bảng nghiệp vụ; security_events append-only | security.test.ts |

Rủi ro còn lại: xem Known Limitations 1, 11.

## 5. Performance Results (yêu cầu mục 3)

Môi trường: Intel i5-8300H (8 luồng), 8 GB RAM, Node v26.15.0, PGlite trong cùng tiến trình.
Dữ liệu SYNTHETIC tất định (`src/lib/sample-data/synthetic-schedule.ts`): 10 area × 8 discipline, logic khớp ngày kế hoạch, Data Date ở 40 % thời lượng.
Nguồn: `docs/acceptance/performance-results.json` (`npm run perf`), `docs/acceptance/display-results.json` (HTTP).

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

Kiểm tra tính đúng trong benchmark (tự động): đủ số activity / relationship đã import; Actual 37,0 % / 38,4 % / 39,2 % (trong 0–100); CPM không lỗi; có critical path.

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

### 5.3 Tối ưu đã thực hiện trong Phase 10 (lỗi hiệu năng nghiêm trọng đã sửa)

| Vấn đề | Trước | Sau |
|---|---|---|
| Kiểm tra vòng lặp sau import: recursive CTE cho từng activity, O(N × E) | 191 s (300 activity) | Tarjan O(N + E) trong transaction |
| Phép tính working calendar đếm từng ngày | CPM 13,5 s (1k) | Bảng đếm tích lũy, O(1) / O(log n): 0,1 s |
| `filter` theo từng activity trong logic validation / free float, `Array.shift` | 354 s phân tích (10k) | Chỉ mục 1 lần: 0,36 s |
| RLS gọi hàm quyền cho từng dòng (đọc + ghi) | báo cáo 11,9 s (3k) | Tính 1 lần mỗi câu lệnh: 2,1 s |
| Báo cáo nạp schedule 2 lần; join thừa bảng có RLS | — | Nạp 1 lần, ánh xạ trong bộ nhớ |
| Lỗi tìm thấy nhờ benchmark: dòng WBS gốc trong file tạo root trùng → commit lỗi dù preview OK | — | Đã sửa + test |

## 6. Deployment Information (yêu cầu mục 5)

| Hạng mục | Giá trị |
|---|---|
| Mã nguồn | GitHub repository (Private) — **chưa tạo** (thư mục chưa là git repo) |
| Hosting | Vercel (Next.js), Functions cùng vùng với Supabase; route nặng `maxDuration = 300` |
| Database / Auth | Supabase (PostgreSQL + Auth); schema = 22 migration qua `supabase db push`; Data API tắt cho `public` |
| Biến môi trường | `DATABASE_URL` (pooler 6543), `DATABASE_POOL_MAX`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only) |
| Kiểm tra sống | `GET /api/health` |
| Hướng dẫn | `docs/deployment/DEPLOYMENT.md` (8 bước + checklist 11 mục) |
| Backup | `docs/deployment/BACKUP.md` (DB backup / PITR / pg_dump, import file, schedule version, audit retention) |
| URL online | **Chưa có** — điền sau khi deploy |
| Kết quả checklist online | **Chưa chạy** — điền sau khi deploy |

## 7. Thay đổi trong Phase 10 (file chính)

- Mới: `src/lib/db/postgres-database.ts`, `src/app/api/health/route.ts`, `src/lib/importers/zip-guard.ts`, `src/lib/sample-data/synthetic-schedule.ts`, `supabase/migrations/20261219000100_performance.sql`, `perf/benchmark.perf.ts`, `perf/http-display.mts`, `vitest.perf.config.mts`.
- Test mới: `supabase/tests/acceptance.test.ts`, `supabase/tests/postgres-adapter.test.ts`, `src/lib/importers/__tests__/{acceptance-data-validation,upload-security}.test.ts`, `src/lib/domain/cpm/cpm-oracle.test.ts`, `src/app/api/_shared/api-security.test.ts`, `src/lib/sample-data/synthetic-schedule.test.ts`, test mới trong `security.test.ts`, `work-calendar.test.ts`, `validation-rules.test.ts`.
- Sửa: `src/lib/db/index.ts`, `src/proxy.ts`, `next.config.ts`, `work-calendar.ts`, `cpm.ts`, `logic-validation.ts`, `schedule-review.ts`, `schedule-repository.ts`, `import-writer.ts`, `import-plan.ts`, `report-builder.ts`, `construction-service.ts`, `_shared/http.ts`, `excel-reader.ts`, route import / export (`maxDuration`), `.env.example`, `CLAUDE.md`.
- Thư viện mới: `pg` (bắt buộc cho Supabase, vì PGlite không chạy được trên serverless), dev: `@types/pg`, `@electric-sql/pglite-socket` (chỉ để test adapter).
