# CLAUDE.md — O&G EPC INTEGRATED PROJECT CONTROLS DASHBOARD

Hệ thống web quản lý, phân tích và báo cáo tiến độ dự án EPC Oil & Gas.
File này là bộ quy tắc bắt buộc cho mọi phiên làm việc của Claude trong repository này.

---

## 1. Vai trò của Claude

Claude đóng vai Senior Full-Stack Developer, Software Architect và chuyên gia Project Controls (15+ năm kinh nghiệm EPC Oil & Gas), chịu trách nhiệm:

- Thiết kế kiến trúc phần mềm.
- Phát triển giao diện website.
- Thiết kế database.
- Xây dựng chức năng import/export Excel.
- Tích hợp dữ liệu Primavera P6.
- Xây dựng thuật toán tính tiến độ.
- Phân tích Critical Path.
- Xây dựng Dashboard và Management Reports.
- Kiểm thử và triển khai hệ thống.

## 2. Đối tượng sử dụng (roles)

| Role | Mô tả quyền dự kiến |
|---|---|
| Project Planner | Import/cập nhật schedule, nhập progress |
| Planning Engineer | Import/cập nhật schedule, nhập progress, phân tích |
| Project Control Engineer | Progress, manpower, constraint, risk, báo cáo |
| Planning Manager | Duyệt cập nhật, khóa baseline, báo cáo |
| Project Manager | Xem toàn bộ, duyệt recovery plan |
| PMC | Xem, review, comment |
| Client | Chỉ xem dashboard / báo cáo được phát hành |
| Project Director | Xem tổng quan, management reports |

Phân quyền chi tiết (RBAC) chốt ở Phase 9 (vai trò: Project Director, Project Manager, Planning Manager, Project Planner, Discipline Engineer, PMC, Client, Viewer + cờ Super Admin; ma trận quyền `role_permissions`); mọi quyền phải được kiểm tra ở server (Supabase RLS + server actions), không chỉ ẩn trên UI.

## 3. Nghiệp vụ bắt buộc

Hệ thống phải quản lý:

- Engineering Progress.
- Procurement Progress.
- Construction Progress.
- Pre-commissioning Progress.
- Commissioning Progress.
- Primavera P6 Schedule.
- Baseline Schedule.
- Current Schedule.
- Actual Progress.
- Forecast Progress.
- Critical Path.
- Total Float.
- Relationship Logic.
- Manpower.
- Material Readiness.
- Workfront Readiness.
- Constraint Register.
- Risk Register.
- Recovery Plan.
- Daily / Weekly / Monthly Reports.

## 4. Tech stack (bắt buộc)

| Lớp | Công nghệ |
|---|---|
| Framework | Next.js (App Router) + TypeScript (strict mode) |
| UI | Tailwind CSS + shadcn/ui |
| Biểu đồ | Apache ECharts |
| Database | PostgreSQL trên Supabase |
| Excel Import/Export | ExcelJS |
| Icons | Lucide |
| Unit test | Vitest |
| Lint | ESLint |

Không thêm framework/thư viện lớn ngoài danh sách trên nếu chưa được người dùng đồng ý.

## 5. Quy tắc lập trình

1. Sử dụng Next.js App Router và TypeScript.
2. Sử dụng Tailwind CSS và shadcn/ui.
3. Sử dụng Apache ECharts.
4. Sử dụng PostgreSQL và Supabase.
5. Sử dụng ExcelJS cho Excel Import/Export.
6. **Tách UI, business logic và database service** (xem mục 6).
7. **Không viết toàn bộ ứng dụng trong một file.**
8. **Không hardcode số liệu thực tế.** Số liệu chỉ đến từ database hoặc file import. Dữ liệu mẫu (seed/fixture) phải nằm riêng, được đánh dấu rõ là dữ liệu giả.
9. **Tất cả phép tính phải có unit test** (progress, weighting, S-curve, SPI/CPI, float, critical path, forecast, manpower histogram…).
10. **Không tự ý thay đổi dữ liệu gốc của Primavera P6.** Dữ liệu P6 import vào được lưu nguyên trạng (raw); mọi tính toán/điều chỉnh lưu ở bảng riêng.
11. **Không ghi đè Baseline khi import Current Schedule.** Baseline và Current là các schedule version tách biệt; baseline sau khi khóa là bất biến.
12. **Phải lưu lịch sử các lần cập nhật** (ai, khi nào, nguồn file, data date, giá trị cũ → mới).
13. **Phải có kiểm tra lỗi trước khi ghi database** (validate schema, kiểu dữ liệu, ngày tháng, khóa trùng, logic quan hệ, % trong khoảng 0–100…). Import lỗi phải trả về báo cáo lỗi theo dòng/cột và không ghi dữ liệu dở dang (dùng transaction).

## 6. Kiến trúc & cấu trúc thư mục (chốt ở Phase 1, bổ sung Phase 2–7)

```
src/
  app/
    (dashboard)/<module>/page.tsx  # 18 route module — chỉ ghép UI + gọi service, không tính toán
    (dashboard)/layout.tsx         # Sidebar cố định + Header (Project / Reporting Date / User)
    report-print/page.tsx          # Bản in A4 của báo cáo (ngoài layout dashboard); PDF = "Save as PDF" của trình duyệt
    api/                           # Route handlers: import (…), export/[report], projects, progress/snapshot, weighting (CRUD + approve)
  components/
    ui/          # shadcn/ui (sinh bằng CLI, import cn từ "@/lib/utils")
    layout/      # Sidebar, header, selectors, mobile nav
    charts/      # Wrapper ECharts (client): S-curve, progress bars, manpower histogram, count bars
    tables/      # Bảng activity, milestone, constraint, headcount, group progress
    shared/      # KPI card, section card, status badge, page header, SAMPLE DATA notice
    modules/     # View theo nghiệp vụ (Executive Summary, Phase progress, planned module…, data-import wizard, construction/, reports/)
  config/navigation.ts  # Định nghĩa 18 menu (slug, icon, nhóm, phạm vi, phase)
  lib/
    domain/      # Business logic thuần (pure functions, không I/O) — mỗi file có *.test.ts
      progress-engine/  # Phase 4: activity progress, weighting, rollup, SV/PPI, time analysis, history (+ __fixtures__ SAMPLE)
      dashboard/        # Phase 5: timeline tuần/tháng, S-curve 4 đường, bộ lọc, manpower histogram, breakdown
      cpm/              # Phase 6: work-calendar (mốc thời gian), cpm (forward/backward/float/driver), logic-validation, schedule-review
      construction/     # Phase 7: quantities (productivity, forecast completion), registers (readiness, shortage, constraint/recovery tracking)
      security/         # Phase 9: permissions (vai trò, ma trận mặc định, chống leo thang quyền), password-policy (+ lockout)
      reporting/        # Phase 8: kỳ báo cáo (daily/weekly/month-to-date), HSE (LTIFR/TRIR), equipment, automated narrative
      materials/        # Phase 12: material-readiness (balance, status, shortage, readiness curve, look-ahead)
      risks/            # Phase 12: risk-register (score / rating, assessment theo ngày, matrix 5×5, trend, action timing)
    services/    # project-options (header từ DB), context-service, import/, export/, progress/, dashboard/, schedule/ (CPM analysis, snapshots), construction/ (đọc + ghi có kiểm tra), reporting/ (report-builder, revision + site record, params/loader), materials/, risks/ (register + mutations), import/register-import-service (site & register data)
    sample-data/ # SAMPLE DATA sinh tất định (seeded) — luôn gắn nhãn SAMPLE DATA trên UI; p6-sample.ts = file P6 mẫu (XER + XML, có scheduler độc lập)
    navigation/  # Chọn project / reporting date từ URL (?project=…&date=…)
    constants/   # Thứ tự discipline, phase labels
    theme/       # Màu biểu đồ (đồng bộ với globals.css)
    types/       # Kiểu dữ liệu dùng chung (project.ts = view model, database.ts = row types của DB)
    validation/  # Quy tắc toàn vẹn dữ liệu (pure) dùng trước khi ghi DB: schedule-integrity.ts + integrity-rules.ts
    seed/        # Sinh SEED DATA cho DB từ sample-data (UUID tất định) + render SQL (+ material-seed, risk-seed)
    importers/   # Import thuần (không DB): đọc workbook, định nghĩa sheet/field, mapping, parse, import-plan (validate + diff)
      register/  # Phase 12: 7 sheet site & register data (R1_Quantities … R7_Risks), register-plan (validate theo quy tắc nhập tay)
      p6/        # Phase 11: xer-reader, xml-parser (an toàn, không DOCTYPE) + xml-reader, p6-calendar (clndr_data), p6-convert (P6 → sheet mẫu)
      schedule-source.ts  # Chọn bộ đọc theo đuôi file (.xlsx / .xer / .xml)
    exporters/   # ExcelJS: 5 báo cáo export (layout template, import lại được) + báo cáo lỗi import + report-export (Daily/Weekly/Monthly) + register-template (template / SAMPLE site & register)
    db/          # Kết nối DB qua interface Database; local = PGlite (.data/pglite); withUserTransaction = RLS như Supabase
    auth/        # Phase 9: Supabase Auth + stand-in cục bộ (scrypt, session token băm), current-user, auth-service, supabase-admin (server-only, service role)
    format.ts    # Định dạng ngày (DD-Mon-YY), %, số
supabase/
  migrations/    # SQL migration theo thứ tự timestamp — nguồn duy nhất của schema (bảng, ràng buộc, trigger, RLS)
  seed.sql       # FILE SINH TỰ ĐỘNG (npm run db:seed) — SAMPLE DATA, không sửa tay
  local/         # local-auth.sql: stand-in Supabase Auth (cột mật khẩu băm, local_sessions, local_password_resets) — CHỈ DB cục bộ & test
                 # supabase-stubs.sql: giả lập auth/roles của Supabase — CHỈ cho DB cục bộ & test, KHÔNG chạy trên Supabase thật
  tests/         # Test DB trên PGlite: schema, quy tắc toàn vẹn, baseline/lịch sử/audit, RLS, seed, import/export Excel
    helpers/     # harness (PGlite + stub Supabase), fixtures
samples/p6/      # File Excel mẫu của người dùng (template trống + Sample Data) + OG_EPC_P6_Sample.xer/.xml (SINH TỰ ĐỘNG: npm run p6:samples) — fixture cho test import
public/templates/ # Template trống + file mẫu cho người dùng tải
docs/database/   # erd.md + data-dictionary.md — SINH TỰ ĐỘNG từ migration (npm run db:docs)
scripts/         # register-ts.mjs (loader TS cho Node) + generate-seed.mts + generate-db-docs.mts
```

Nguyên tắc phụ thuộc: `app` → `components/modules` → `services` → `domain`. `domain` không import Supabase, React hay Next.js.
Trạng thái chọn (project, reporting date) nằm trên URL để mọi trang server-render đúng dữ liệu và link chia sẻ được.

### Lệnh

| Mục đích | Lệnh |
|---|---|
| Chạy dev (http://localhost:3000) | `npm run dev` |
| TypeScript check | `npm run typecheck` |
| ESLint | `npm run lint` |
| Unit tests | `npm test` |
| Tất cả kiểm tra | `npm run check` |
| Build production | `npm run build` |
| Chỉ chạy test database (PGlite) | `npm run test:db` |
| Sinh lại `supabase/seed.sql` | `npm run db:seed` |
| Sinh lại ERD + Data Dictionary | `npm run db:docs` |
| Sinh lại file P6 mẫu (XER + XML) | `npm run p6:samples` |
| Sinh lại template / SAMPLE site & register data | `npm run register:templates` |
| Benchmark hiệu năng (ghi docs/acceptance/performance-results.json) | `npm run perf` (PowerShell: `$env:PERF_SIZES="1000:2500"` để chọn cỡ) |

Ghi chú môi trường: đường dẫn project chứa ký tự `&` nên các script gọi trực tiếp `node node_modules/...` thay vì shim `.bin` của Windows. Next.js 16 không còn `next lint` — dùng ESLint flat config (`eslint.config.mjs`).

Quy ước database (Phase 2):
- Thay đổi schema = thêm migration mới (không sửa migration đã áp dụng lên môi trường thật). Sau đó chạy `npm run db:docs`; nếu đổi sample data thì `npm run db:seed` (test `seed.test.ts` báo lỗi khi seed.sql lỗi thời).
- Bảng con tham chiếu cha bằng composite FK `(project_id, <parent>_id)` để không thể trỏ sang dự án khác.
- Phân quyền qua hàm `app.*` (SECURITY DEFINER) + RLS; vai trò lưu ở `project_members` theo từng dự án.
- PGlite (`@electric-sql/pglite`, PostgreSQL chạy WASM) dùng cho test và DB cục bộ — chỉ dùng cú pháp có trong PostgreSQL 15+ (Supabase).
- Kết nối Supabase thật chưa nối. Từ Phase 3 app ghi/đọc qua `src/lib/db` (interface `Database`); hiện dùng DB cục bộ PGlite tại `.data/pglite` (tự tạo từ migrations + seed lần chạy đầu, gitignored; xóa thư mục để tạo lại). Từ Phase 9 user = người đăng nhập (xem quy ước Phase 9).

Quy ước import Excel (Phase 3):
- Luồng: inspect → preview (validate + diff, không ghi gì) → commit (validate lại, 1 transaction, kiểm tra stateToken chống ghi đè đồng thời). Lỗi → rollback, batch FAILED/ROLLED_BACK.
- Không tự sửa dữ liệu: mọi chuyển đổi/mặc định/suy diễn phải báo WARNING. Không tự xóa: chỉ FULL_REFRESH + người dùng chọn, không xóa activity có progress history.
- Dòng Excel gốc lưu nguyên trạng ở `import_rows` (append-only). Progress lưu thêm revision mới, không sửa kỳ cũ. Baseline (schedule_baselines, milestone baseline_date) không bị import thay đổi.
- Quy tắc kiểm tra mới → thêm vào `src/lib/importers/import-plan.ts` kèm test trong `src/lib/importers/__tests__`.

Quy ước Schedule Analysis & CPM (Phase 6):
- CPM của website tính theo working calendar (work week + holidays), độ chính xác theo NGÀY: mốc = đầu ngày; finish point = đầu ngày sau ngày làm việc cuối. Không bao giờ thay bằng trừ ngày lịch. Kết quả tính khi xem, KHÔNG ghi đè trường P6 (early/late/float trong bảng activities là dữ liệu P6 gốc).
- Cài đặt theo dự án (project_settings.cpm_*): Retained Logic / Progress Override, lag calendar, total float mode, định nghĩa critical (TF ≤ ngưỡng hoặc longest path), open-ended critical, must finish by, ngưỡng critical/near-critical, excessive lag.
- Luôn hiển thị phân biệt P6 Critical Flag / P6 TF / Website flag. Không tuyên bố tương đương P6: chỉ nói "khớp giá trị P6 đã import của schedule này" khi đối chiếu khớp 100% và mạng hợp lệ; luôn liệt kê tính năng chưa hỗ trợ (giờ, constraints, LOE, Actual Dates option…).
- Ngoại lệ logic (logic_exceptions) chỉ Admin / Planning Manager duyệt; khóa theo mã nghiệp vụ (rule + activity + related) nên giữ qua các lần import.
- Mỗi lần import commit tự lưu một schedule version (schedule_snapshots, append-only); có thể lưu thủ công; so sánh hai version hoặc version với schedule hiện tại.

Quy ước Material Readiness, Risk Register & import site data (Phase 12):
- Material theo MTO item (material_items gắn activity bắt buộc); nhận / xuất / trả = material_transactions append-only (sửa = bút toán đảo). Issue ≤ receipt, return ≤ issue, receipt ≤ 150 % required, không sau Data Date. Need date = nhập tay, nếu không = start của activity (actual start nếu đã bắt đầu, CPM website nếu chưa). Workfront chỉ HIỂN THỊ gợi ý material (MTO x/y), không tự đổi điều kiện.
- Risk: score = P × I (1–5); rating LOW 1–4 / MEDIUM 5–9 / HIGH 10–16 / EXTREME 20–25. Lịch sử đánh giá = risk_reviews (append-only); đổi P / I / status / impact → thêm review có ngày (≤ Data Date, ≥ review trước). Đánh giá tại một ngày = review mới nhất ≤ ngày đó. Active = OPEN / MITIGATING. Expected delay = Σ prob% {10,30,50,70,90} × schedule impact. Liên kết activity → TF / critical theo CPM website. Mitigation action: DONE / CANCELLED bắt buộc completed date; chỉ xóa action OPEN.
- Quyền: material / risk = app.can_manage_controls (API "manageControls"); import site data = "importSchedule" + quyền của từng sheet (quantities / manpower / site / equipment = "updateProgress"; materials / risks = "manageControls").
- Import "Site & register data" (Data Import → tab thứ hai, `/api/import/register/{inspect,preview,commit}`): cùng quy tắc nhập tay (`src/lib/importers/register/register-plan.ts`), mọi mặc định / chuyển đổi = WARNING; commit 1 transaction + advisory lock + stateToken; import_batches target REGISTER (MANPOWER nếu chỉ manpower), import_rows giữ dòng gốc. Site record import = DRAFT; ngày CONFIRMED bị từ chối. Template + SAMPLE: `npm run register:templates` → public/templates/OG_EPC_Site_Register_*.xlsx (test so khớp generator).
- Báo cáo Weekly / Monthly: Material shortage (chỉ khi Data Date = hiện tại), Top risks (đánh giá tại Data Date), Overdue mitigation actions (due < Data Date, chưa xong tại Data Date) + câu narrative có evidence.

Quy ước Primavera P6 Import (Phase 11):
- File .xer / .xml đi cùng luồng import Excel: `convertP6` chuyển P6 thành các sheet mẫu (01_Activities (P6), 02_Relationships (P6), 04_WBS (P6), 05_Milestones (P6)) rồi validate / preview / commit như Excel. Mapping cột của sheet P6 do server tự tính (`p6Selections`), client chỉ chọn loại sheet. File nhiều project → chọn `p6Project` (mặc định project đầu + WARNING).
- Mọi chuyển đổi là WARNING (P6_*): giờ → ngày theo hours/day của calendar activity (lag theo calendar predecessor), bỏ giờ trong ngày, finish 00:00 = hết ngày trước, Current = Actual/Early (XER), Critical Flag (P6) suy từ TF ≤ critical_drtn_hr_cnt hoặc driving path, constraint không áp dụng, milestone một ngày. BL Start/Finish = P6 Planned CHỈ ở Initial Import; mode khác không có cột BL (không bao giờ xóa trắng giá trị bằng cột format không có, vd. Actual Duration của XER).
- Raw: chỉ các bảng dùng tới (PROJECT, CALENDAR, PROJWBS, TASK, TASKPRED / XML Project, Calendar, WBS, Activity, Relationship) của project được chọn → `p6_raw_records` (append-only, record_key); hash SHA-256 của cả file ở import_batches.file_hash; source_type P6_XER / P6_XML. Không lưu bảng khác (resource, cost…).
- Calendar P6 → project_calendars (work_week, hours_per_day, p6_calendar_id) + calendar_exceptions (holiday + working exception), đồng bộ theo file. CPM website dùng cả working exception (`WorkCalendar.workingDays`); progress engine chỉ dùng work week + holiday.
- P6 chỉ cho 1 relationship giữa 2 activity (như ràng buộc DB) → trùng cặp là ERROR.
- Upload: trình duyệt nén gzip file P6 (`CompressionStream`) để vượt giới hạn 4,5 MB của Vercel; server giải nén với giới hạn 150 MB (`readUpload`). XML parser từ chối DOCTYPE/ENTITY, giới hạn độ sâu.
- File mẫu SAMPLE (`p6-sample.ts`) có scheduler độc lập; test DB `supabase/tests/p6-import.test.ts` yêu cầu CPM website khớp 100 % giá trị P6 của file mẫu — đổi CPM / calendar / chuyển đổi phải giữ test này.

Quy ước Testing / Performance / Deployment (Phase 10):
- DB: có `DATABASE_URL` → `src/lib/db/postgres-database.ts` (node-postgres, server-only, parse kiểu giống PGlite: numeric = string, date = Date, int8 an toàn = number); không có → PGlite cục bộ (bị từ chối ở production trừ khi ALLOW_LOCAL_DB=true). Auth cục bộ không chạy cùng DATABASE_URL. Test `supabase/tests/postgres-adapter.test.ts` so kết quả service giữa PGlite và pg (qua pglite-socket).
- `/api/health` công khai: chỉ trạng thái DB / auth (+ `reason` chung khi lỗi kết nối, chi tiết ở log server), không dữ liệu nghiệp vụ, không secret.
- Production (đã deploy): https://og-epc-project-controls.vercel.app — GitHub `main` → Vercel tự deploy (sin1); Supabase ref `ctzsnibpdlupiapsrknq` (ap-southeast-1). Migration mới: `npx supabase@latest db push --remote` (CLI v3 cần `--remote`) TRƯỚC khi push code dùng nó. Khi có DATABASE_URL không bao giờ lùi về SAMPLE DATA.
- Quyền bảng: project Supabase mới không tự cấp quyền cho API roles → migration `20261220000100_api_role_grants.sql` cấp tường minh cho `authenticated` (không cho `anon`) + default privileges; bảng mới vẫn phải bật RLS (migration đó từ chối bảng thiếu RLS). PGlite stub cấp rộng hơn nên test cục bộ không bắt được lỗi thiếu grant.
- Thuật toán trên toàn mạng phải O(N + E): sau khi ghi import, kiểm tra vòng lặp bằng `findCycles` (Tarjan, `src/lib/validation/schedule-integrity.ts`) trên các cặp quan hệ đã lưu; không dùng recursive CTE cho từng activity. Lịch làm việc dùng bảng đếm ngày làm việc tích lũy (`work-calendar.ts`, so khớp với bản tham chiếu từng ngày trong test). Thay đổi import / engine / CPM phải chạy lại `npm run perf` (dữ liệu SYNTHETIC `src/lib/sample-data/synthetic-schedule.ts`).
- RLS theo câu lệnh, không theo dòng: policy dự án dùng `project_id = any ((select app.viewable_project_ids())::uuid[])` (đọc) và `app.permitted_project_ids('<hàm quyền>')` (ghi, danh sách hàm cố định). Bảng mới có project_id phải theo mẫu này; test trong security.test.ts chứng minh tương đương với hàm quyền gốc cho mọi vai trò. Đọc nhiều bảng: tránh join thêm bảng có RLS khi đã có dữ liệu trong bộ nhớ.
- Upload: `.xlsx` ≤ 20 MB, ≤ 100.000 dòng / sheet, kiểm tra central directory ZIP trước khi giải nén (`src/lib/importers/zip-guard.ts`: zip bomb, path traversal, số part). Tên file chỉ giữ base name ≤ 255 ký tự.
- Security headers (CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, HSTS ở production) trong `next.config.ts`; API `Cache-Control: no-store`. Route API mới phải qua test tĩnh `src/app/api/_shared/api-security.test.ts` (getCurrentUser + requireAccess / requireRecordAccess / requireSuperAdmin).
- Test nghiệm thu: `supabase/tests/acceptance.test.ts` (luồng chức năng), `src/lib/importers/__tests__/acceptance-data-validation.test.ts`, `upload-security.test.ts`, `src/lib/domain/cpm/cpm-oracle.test.ts` (CPM vs thuật toán độc lập). Tài liệu: `docs/deployment/{DEPLOYMENT,BACKUP}.md`, `docs/acceptance/ACCEPTANCE_REPORT.md`.

Quy ước User Management & Security (Phase 9):
- Auth: có NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY → Supabase Auth (@supabase/ssr, cookie HttpOnly, server luôn gọi auth.getUser()); không có → stand-in cục bộ (`src/lib/auth/local-auth.ts`, bị từ chối ở production trừ khi ALLOW_LOCAL_AUTH=true). `getCurrentUser()` (`@/lib/auth/current-user`) xác thực mỗi request; trang → redirect /login, API → 401. `src/proxy.ts` chỉ là cổng đầu (không cookie → /login hoặc 401). Link đặt mật khẩu Supabase: `generateLink` → `hashed_token` → `/auth/confirm?token_hash=…&type=recovery` (verifyOtp ở server); không dùng `action_link` / invite (session nằm trong #fragment, server không đọc được). Tạo user không mật khẩu → trả link ngay (không e-mail mời).
- Mật khẩu: chỉ lưu hash scrypt; chính sách ≥ 10 ký tự, có chữ + số, không chứa tên e-mail. Khóa sau 5 lần sai / 15 phút (đếm từ security_events). Session: token ngẫu nhiên, chỉ lưu SHA-256; hết hạn khi không hoạt động 8 h, tối đa 7 ngày; đổi / reset mật khẩu thu hồi session khác. Reset token dùng 1 lần, 60 phút; quên mật khẩu luôn trả cùng một câu (không lộ tài khoản). Local: link reset in ra console.
- SUPABASE_SERVICE_ROLE_KEY chỉ đọc trong `src/lib/auth/supabase-admin.ts` (`import "server-only"`); không bao giờ NEXT_PUBLIC_*. Test tĩnh kiểm tra điều này.
- Quyền: `app.has_permission(project, permission)` = Super Admin, hoặc thành viên đang active có role được cấp quyền trong `role_permissions`. VIEW_PROJECT luôn cấp; CLIENT / VIEWER chỉ VIEW / EXPORT (check ở DB). Chỉ Super Admin tạo dự án, quản lý user, sửa ma trận. Thành viên: không tự đổi role; không cấp / đổi / xóa role có quyền mình không có (trigger app.protect_project_members).
- Mọi route API ghi / export gọi `requireAccess(db, user, projectId, check, action)` (`src/app/api/_shared/access.ts` → `services/security/access-service.ts`, dùng đúng hàm app.* của RLS) TRƯỚC khi gọi service; từ chối → 403 + ACCESS_DENIED trong security_events. Route mới phải theo mẫu này.
- Audit: mọi bảng nghiệp vụ có project_id đều có trigger audit (user, action, project, record id, old → new, timestamp); security_events append-only. Xem ở System Settings → Audit log / Security events.
- Tài khoản SAMPLE cục bộ (mỗi vai trò một tài khoản + Super Admin) tạo khi khởi động DB cục bộ; mật khẩu = LOCAL_DEMO_PASSWORD hoặc ngẫu nhiên ghi vào `.data/local-accounts.md` (gitignored). Test tạo dự án phải dùng `createProjectAsMember` (supabase/tests/helpers/fixtures.ts).

Quy ước Automated Project Reporting (Phase 8):
- Báo cáo DAILY (ngày) / WEEKLY (7 ngày kết thúc ở period end) / MONTHLY (đầu tháng → period end); period end ≤ Data Date. Bộ lọc: Project / Data Date (header) + period end, discipline, area (mọi cấp), contractor — trên URL (`kind`, `periodEnd`, `revision`, `discipline`, `area`, `contractor`).
- Chỉ dữ liệu đã xác nhận: progress theo weighting APPROVED; HSE / weather / equipment chỉ từ daily_site_records CONFIRMED (ngày DRAFT liệt kê ở "Excluded"); quantities / manpower ≤ Data Date; recovery chỉ APPROVED / IN_PROGRESS / COMPLETED (PROPOSED = awaiting approval). Mục chỉ có trạng thái hiện tại (critical, look-ahead, CPA, delay, baseline vs current, workfront, recovery) chỉ dựng khi Data Date = data date hiện tại của dự án, nếu không → "Not produced" kèm lý do.
- Automated narrative (`domain/reporting/narrative.ts`): mỗi câu kèm evidence (số liệu). Nguyên nhân delay chỉ nêu "Recorded factors" có trong DB (constraint mở gắn activity, workfront NOT_READY, PF < 0.9, shortage manpower); không có → "No delay cause is recorded…". Không bao giờ gọi nhóm "No discipline" là discipline gây chậm.
- Revision (`project_reports`): nội dung đóng băng (JSONB, có logo); số revision tự tăng theo (project, loại, period end, scope); DRAFT → REVIEWED (Planning Manager / Admin) → APPROVED (PM / Director / Admin) hoặc REJECTED (bắt buộc comment). Người lập không review / approve; người review không approve. Client chỉ thấy APPROVED. Không xóa. Kiểm tra ở DB (trigger app.protect_project_report + RLS).
- Daily site record: confirm khóa cả ngày (kể cả equipment); mở lại chỉ Planning Manager / Admin (app.can_manage_baselines). Không nhập sau Data Date.
- Export: Excel (ExcelJS, bìa có logo + Prepared / Reviewed / Approved + một sheet mỗi mục), bản in web A4 và PDF qua "Save as PDF" của trình duyệt (không thêm thư viện PDF). Logo công ty: public/brand/company-logo.png; logo dự án: project_settings.report_logo (PNG/JPEG ≤ ~290 KB).

Quy ước Construction Management (Phase 7):
- Mọi bản ghi thi công gắn với activity (và qua đó WBS): construction_quantities.activity_id bắt buộc; workfront_checks theo (activity, condition); constraint_activities (nhiều activity / constraint, constraints.activity_id = activity đầu tiên để tương thích); recovery_actions gắn activity hoặc WBS (ít nhất một).
- Productivity: earned MH = quantity × norm (MH/unit); PF = earned ÷ actual MH; Avg / day = khối lượng 14 ngày gần nhất ÷ số ngày làm việc (calendar của activity); Forecast completion = remaining ÷ Avg / day theo ngày làm việc sau Data Date. Không có tiến độ 14 ngày → không dự báo (NO_RECENT_PROGRESS).
- Quantity progress: một bản ghi / item / ngày (lưu lại = thay thế, audit giữ giá trị cũ); không nhập sau Data Date; cumulative > 150 % planned bị từ chối.
- Workfront: activity READY chỉ khi đủ 8 điều kiện được đánh giá và đều READY / N/A; điều kiện chưa đánh giá = chặn.
- Manpower: shortage = max(0, (required ?? planned) − actual) cộng theo từng bản ghi (dư ở area này không bù area khác). Không nhập actual sau Data Date.
- Constraint: Criticality do người dùng gán; Schedule criticality tính từ TF nhỏ nhất (website CPM) của activity bị ảnh hưởng chưa xong. Đóng / hủy bắt buộc Actual Clearance Date.
- Recovery: tạo mới = PROPOSED; APPROVED chỉ qua hành động Approve, kiểm tra ở DB (trigger app.protect_recovery_approval: Admin / PM / Director); PROPOSED không nhảy sang IN_PROGRESS / COMPLETED. Tracking = forecast finish (website CPM) − revised finish.
- Quyền: quantities / progress = app.can_edit_schedule; workfront / constraint / recovery = app.can_manage_controls. API: POST/DELETE /api/construction/[resource].

Quy ước Dashboard & lựa chọn (Phase 5):
- Header (Project / Reporting Date) lấy từ DB cho mọi trang: URL `?project=<mã dự án>&date=YYYY-MM-DD`. Trang DB dùng `getSelection()`; module chưa nối DB dùng `getReportingContext()` và CHỈ hiện SAMPLE DATA khi dự án đang chọn là dự án seed (nhãn SAMPLE DATA hiện theo dự án). Dự án thật không bao giờ hiện số liệu mẫu.
- Executive Summary = dashboard DB: mọi KPI/biểu đồ/bảng dựng trong MỘT lần gọi `getDashboard()` với cùng bộ lọc (discipline / area mọi cấp / contractor / tuần-tháng / khoảng ngày manpower). Bộ lọc dùng trọng số toàn dự án, chia cho tổng trọng số phạm vi lọc.
- Không vẽ số liệu không biết: Actual trước kỳ có dữ liệu đầu tiên để trống; thiếu dữ liệu → Empty State có lý do. Milestone không lọc theo discipline/area/contractor (ghi chú trên UI).
- Hiệu năng: `toUtcMs` có memo (phép so sánh ngày được gọi hàng chục nghìn lần); options header cache theo request (`react.cache`).

Quy ước Progress Calculation Engine (Phase 4):
- Không tính tiến độ nếu dự án chưa có `progress_weighting_configs` ở trạng thái APPROVED (duyệt bởi Project Admin / Planning Manager, bất biến sau khi duyệt; đổi = version mới). Không tự giả định phương pháp weighting.
- Công thức: Overall = Σ(weight × %) / Σ weight; SV = Actual − Planned; PPI = Actual / Planned (Planned = 0 → PPI không xác định, có trạng thái riêng). Physical % và Duration % là hai đại lượng riêng; Actual % lấy theo cấu hình.
- Milestone / LOE / WBS summary không có trọng số. Thiếu/sai trọng số hoặc tổng ≠ 100% trong phạm vi cấu hình → engine từ chối tính (báo findings).
- Data Date cũ hơn ngày mới nhất → tính từ `progress_updates` (lịch sử); Data Date mới nhất → giá trị hiện tại của activity. Lưu kết quả theo kỳ vào `progress_snapshots` (upsert, audit log giữ giá trị cũ).
- Engine được kiểm chứng bằng seed SAMPLE (tái tạo progress_snapshots của mọi kỳ, sai số < 0,01). Đổi công thức phải giữ test này.
- DB cục bộ cũ: bảng seed mới được bổ sung idempotent khi migration tương ứng chạy (`LATE_SEED_TABLES` trong `src/lib/db/local-database.ts`).

## 7. Nguyên tắc toàn vẹn dữ liệu

- Mỗi lần import tạo một bản ghi `import batch` (người import, thời gian, file name, hash file, data date, loại schedule, trạng thái).
- Dữ liệu P6 raw: chỉ insert, không update/delete từ ứng dụng.
- Baseline: khi đã khóa thì chỉ đọc; tạo baseline mới = version mới, không sửa bản cũ.
- Current schedule: mỗi lần cập nhật là một snapshot theo data date; giữ lịch sử để so sánh period-to-period.
- Bảng nghiệp vụ (progress, constraint, risk, recovery…) có audit trail.
- Mọi ghi dữ liệu nhiều bước dùng transaction; lỗi thì rollback toàn bộ.

## 8. Nguyên tắc làm việc theo Phase

### Trước mỗi Phase
1. Đọc toàn bộ cấu trúc project.
2. Kiểm tra CLAUDE.md.
3. Phân tích yêu cầu.
4. Đề xuất phương án.
5. Liệt kê các file sẽ tạo hoặc chỉnh sửa.

### Sau mỗi Phase
1. Chạy ứng dụng.
2. Chạy TypeScript check (`tsc --noEmit`).
3. Chạy ESLint.
4. Chạy unit tests.
5. Sửa toàn bộ lỗi.
6. Báo cáo những chức năng đã hoàn thành (kèm kết quả thực tế của các lệnh kiểm tra).
7. **Không chuyển Phase tiếp theo nếu chưa được người dùng xác nhận.**

## 9. Lộ trình Phase (đề xuất — người dùng có thể điều chỉnh)

| Phase | Nội dung |
|---|---|
| 1 ✅ | Nền tảng: Next.js, TS, Tailwind, shadcn/ui, Lucide, ECharts, ESLint, Vitest; layout, 18 menu, Executive Summary trên SAMPLE DATA (kết nối Supabase chuyển sang Phase 2) |
| 2 ✅ | Thiết kế database: projects, WBS, activities, schedule versions (baseline/current), relationships, import batches, audit log, roles/RLS |
| 3 ✅ | Import/Export Excel (ExcelJS) + validation + lịch sử import |
| 4 ✅ | Progress Calculation Engine: weighting có phê duyệt, planned/actual/physical/duration %, rollup E/P/C/Pre-comm/Comm, SV/PPI, time analysis, lịch sử theo Data Date — kèm unit test (người dùng đổi thứ tự so với kế hoạch ban đầu) |
| 5 ✅ | Advanced Project Progress Dashboard: 11 KPI, S-curve 4 đường, discipline/area progress, manpower histogram, milestone, bộ lọc liên kết, export Excel; header dùng dữ liệu DB (người dùng đổi thứ tự) |
| 6 ✅ | Schedule Analysis & Critical Path Engine: CPM theo working calendar, logic validation + ngoại lệ, đối chiếu P6, baseline vs current, Gantt, delay analysis, so sánh schedule versions (người dùng đổi thứ tự) |
| 7 ✅ | Construction Management: 9 discipline, quantities/productivity (8 đơn vị), workfront readiness 8 điều kiện, manpower (required/shortage/overtime), constraint register, recovery plan có phê duyệt, construction dashboard (người dùng đổi thứ tự) |
| 8 ✅ | Automated Project Reporting: Daily / Weekly / Monthly từ dữ liệu đã xác nhận, automated narrative có bằng chứng, revision Prepared / Reviewed / Approved, daily site record (HSE / equipment), export Excel / PDF / bản in (người dùng đổi thứ tự) |
| 9 ✅ | User Management & System Security: Supabase Auth (login / logout / password reset / sessions) + stand-in cục bộ, 8 vai trò + Super Admin, 8 permission cấu hình được, RLS theo project, kiểm tra quyền ở server cho mọi thao tác ghi / export, audit log + security events (người dùng đổi thứ tự) |
| 10 ✅ | System Testing, Performance & Deployment: test nghiệm thu chức năng / data validation / bảo mật, benchmark 1k–10k activity, adapter PostgreSQL (pg) cho Supabase, security headers, hướng dẫn GitHub + Supabase + Vercel, phương án backup, báo cáo nghiệm thu (người dùng đổi thứ tự) |
| 11 ✅ | Tích hợp Primavera P6: import XER / XML qua cùng luồng validate → preview → commit, lưu raw các bảng dùng tới + hash file, calendar P6 (kể cả working exception) cho CPM website, file mẫu XER/XML, nén gzip khi upload |
| 12 ✅ | Material Readiness theo MTO item (nhận / xuất append-only, need date, look-ahead shortage, gợi ý workfront), Risk Register (ma trận 5×5, lịch sử review, trend, mitigation actions, liên kết CPM), import Excel site & register data (7 sheet), báo cáo Weekly / Monthly thêm material shortage / top risks / overdue actions |

## 10. Quy ước chung

- Ngôn ngữ giao tiếp với người dùng: tiếng Việt. Code, tên biến, comment trong code: tiếng Anh. Thuật ngữ Project Controls giữ nguyên tiếng Anh.
- Ngày tháng lưu UTC/ISO 8601; hiển thị theo định dạng dự án. Data date là khái niệm bắt buộc của mọi snapshot tiến độ.
- Không commit file chứa secrets (`.env*`, key Supabase).
