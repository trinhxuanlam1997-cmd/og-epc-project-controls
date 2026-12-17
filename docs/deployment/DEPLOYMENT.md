# Hướng dẫn triển khai — GitHub + Supabase + Vercel

Tài liệu này hướng dẫn **từng bước** đưa O&G EPC Project Controls Dashboard lên môi trường online.
Các thao tác trên tài khoản GitHub / Supabase / Vercel do **bạn** thực hiện (đăng nhập, tạo project,
nhập key). Không gửi key / mật khẩu qua chat, không commit file `.env*`.

Kiến trúc production:

```
Trình duyệt ──HTTPS──► Vercel (Next.js, server) ──pg / TLS──► Supabase PostgreSQL (RLS)
                              │
                              └──HTTPS──► Supabase Auth (đăng nhập, reset mật khẩu)
```

- App **không** dùng Supabase Data API (PostgREST) từ trình duyệt: mọi truy cập DB đi qua server
  Next.js với `DATABASE_URL`, mỗi request chạy trong transaction `set local role authenticated` +
  `request.jwt.claim.sub = <user id>` nên **RLS của Supabase áp dụng đúng như cục bộ**.
- DB cục bộ PGlite và auth cục bộ **bị từ chối ở production** (trừ khi đặt `ALLOW_LOCAL_DB` /
  `ALLOW_LOCAL_AUTH`, chỉ dùng xem thử trên máy).

---

## Bước 0 — Chuẩn bị trên máy

1. Cài: Node.js ≥ 20 (máy hiện dùng v26), Git, Supabase CLI (`npm i -g supabase` hoặc `scoop install supabase`).
2. Kiểm tra mã nguồn sạch lỗi:

   ```powershell
   npm run check
   ```

   ```powershell
   npm run build
   ```

3. Kiểm tra không có secret sẽ bị đẩy lên: `.gitignore` đã chứa `.env*` (trừ `.env.example`),
   `.data/` (DB cục bộ + `local-accounts.md`), `node_modules/`, `.next/`.

## Bước 1 — Tạo GitHub Repository

1. Vào https://github.com/new → Repository name: `og-epc-project-controls` → chọn **Private**
   (khuyến nghị: dữ liệu dự án nội bộ) → **không** tick "Add README / .gitignore / license" → Create.
2. Ghi lại URL repo, ví dụ `https://github.com/<tài-khoản>/og-epc-project-controls.git`.

## Bước 2 — Push Source Code

Chạy trong thư mục dự án (`D:\EPC Oil & Gas`):

```powershell
git init -b main
```

```powershell
git add .
```

Kiểm tra trước khi commit — danh sách KHÔNG được có `.env.local`, `.data/`, `local-accounts.md`:

```powershell
git status --short | Select-String -Pattern "\.env|\.data|local-accounts"
```

(Không in ra dòng nào = an toàn. Chỉ `.env.example` được phép.)

```powershell
git commit -m "O&G EPC Project Controls Dashboard - Phase 1-10"
```

```powershell
git remote add origin https://github.com/<tài-khoản>/og-epc-project-controls.git
```

```powershell
git push -u origin main
```

Khuyến nghị: GitHub → Settings → Branches → bảo vệ nhánh `main` (bắt buộc Pull Request), bật
**Secret scanning** và **Dependabot alerts** (Settings → Code security).

## Bước 3 — Tạo Supabase Project

1. https://supabase.com/dashboard → **New project**.
   - Name: `og-epc-controls`, Region: gần người dùng (ví dụ `Southeast Asia (Singapore)`).
   - Database password: mật khẩu mạnh, lưu vào trình quản lý mật khẩu (không gửi qua chat).
   - Plan: **Pro** nếu dùng thật (có backup hằng ngày 7 ngày, tùy chọn PITR — xem `docs/deployment/BACKUP.md`).
2. Áp dụng schema bằng migrations (KHÔNG chạy `supabase/seed.sql` — đó là SAMPLE DATA; KHÔNG chạy
   `supabase/local/*` — chỉ dành cho DB cục bộ / test):

   ```powershell
   npx supabase@latest login
   ```

   ```powershell
   npx supabase@latest init
   ```

   (Nếu hỏi ghi đè thư mục `supabase/` thì trả lời **No** — giữ migrations hiện có.)

   ```powershell
   npx supabase@latest link --project-ref <project-ref>
   ```

   (`<project-ref>` = phần đầu của URL `https://<project-ref>.supabase.co`.)

   ```powershell
   npx supabase@latest db push --remote --dry-run
   ```

   ```powershell
   npx supabase@latest db push --remote
   ```

   CLI v3 mặc định nhắm vào stack cục bộ (Docker): **bắt buộc `--remote`** để đẩy lên project đã link.
   Bản `--dry-run` liệt kê 25 migration (`20261211000100_foundation.sql` … `20261222000100_materials_and_risks.sql`)
   mà không ghi gì; lệnh thật hỏi xác nhận → chọn **Yes** (phím mũi tên rồi Enter).
   `20261220000100_api_role_grants.sql` là bắt buộc: project Supabase mới không còn tự cấp quyền bảng
   cho `authenticated`; thiếu nó app không đọc được dự án nào.
3. Kiểm tra ở **SQL Editor** (Supabase Dashboard):

   ```sql
   select count(*) from public.role_permissions;            -- 64 (8 vai trò × 8 permission)
   select has_table_privilege('authenticated', 'public.projects', 'SELECT'); -- true (migration api_role_grants)
   select has_database_privilege('authenticated', current_database(), 'TEMP'); -- nên = true
   select app.has_permission(gen_random_uuid(), 'VIEW_PROJECT'); -- false (không có user) – hàm tồn tại
   select count(*) from pg_policies where schemaname = 'public'
     and qual like '%viewable_project_ids%';                -- 34 (RLS tính một lần mỗi câu lệnh)
   ```

   Lệnh thứ hai: hàm báo cáo toàn vẹn `app.check_schedule_integrity` dùng bảng tạm (import không
   phụ thuộc vào hàm này). Lệnh cuối xác nhận migration hiệu năng đã chạy.
4. **Tắt Data API cho schema `public`** (app không dùng, giảm bề mặt tấn công):
   Project Settings → Data API → bỏ `public` khỏi "Exposed schemas" (hoặc tắt Data API).
   RLS vẫn bật trên mọi bảng như lớp bảo vệ thứ hai.
5. **Auth** (Authentication → Sign In / Providers / URL Configuration):
   - Email provider: bật; **tắt "Allow new users to sign up"** (chỉ Super Admin tạo user).
   - Site URL: `https://<domain-của-bạn>` (tạm thời `https://<tên-project>.vercel.app`).
   - Redirect URLs: thêm `https://<domain>/auth/callback` và `https://<tên-project>.vercel.app/auth/callback`.
   - Password: Minimum length 10 (app còn kiểm tra chữ + số, không chứa tên e-mail).
   - SMTP: Project Settings → Auth → SMTP (nút **Set up SMTP**) — cấu hình SMTP riêng của công ty.
     SMTP mặc định của Supabase chỉ gửi vài e-mail / giờ và gói Free **không cho sửa mẫu e-mail**
     khi chưa có SMTP riêng. Sau khi có SMTP: xem Bước 6b.
6. **Lấy thông tin kết nối** (không dán vào chat):
   - Project Settings → **API Keys**: tab *Legacy API Keys* → `anon` và `service_role`
     (hoặc *Publishable key* / *Secret key* nếu không có tab Legacy).
   - Nút **Connect** (thanh trên) → Connection String → **Transaction pooler**, Type URI, khung
     **Shared pooler** (hỗ trợ IPv4, **không** cần IPv4 add-on trả phí), dạng
     `postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-1-<region>.pooler.supabase.com:6543/postgres`.
     Thay `[YOUR-PASSWORD]` **kể cả dấu ngoặc vuông**. Nên dùng mật khẩu chỉ gồm chữ + số (Reset
     database password → Generate) để không phải URL-encode.

## Bước 4 — Cấu hình Environment Variables (Vercel)

Vercel → Project → Settings → Environment Variables, môi trường **Production** (và Preview nếu dùng):

| Biến | Giá trị | Ghi chú |
|---|---|---|
| `DATABASE_URL` | Transaction pooler URI (port 6543) | Type **Secret**. Dán nguyên chuỗi; app tự bật TLS (không cần `?sslmode=...`) |
| `DATABASE_POOL_MAX` | `5` | Kết nối / instance serverless (Config) |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` | Type **Config** (công khai) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon / publishable key | Type **Config** (công khai, RLS bảo vệ) |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role / secret key | Type **Secret**. Tuyệt đối không thêm tiền tố NEXT_PUBLIC_ |

KHÔNG đặt `ALLOW_LOCAL_AUTH`, `ALLOW_LOCAL_DB`, `LOCAL_DEMO_PASSWORD` ở production. Soát kỹ tên biến
(ví dụ `DATABASE_UR` thiếu chữ L → app không thấy database). Sửa biến xong phải **Redeploy**
(Deployments → ⋯ → Redeploy): biến mới không áp vào bản đang chạy.
Để chạy thử production trên máy, tạo `.env.local` (gitignored) từ `.env.example`.

## Bước 5 — Deploy lên Vercel

1. https://vercel.com/new → bấm **GitHub** để cài Vercel GitHub App (chọn *Only select repositories*
   → repo này) → **Import** `og-epc-project-controls`. Ở *Optional Integrations* **không** bấm "Add"
   Supabase (sẽ tạo database mới và biến `POSTGRES_*` không dùng tới).
2. Framework Preset: **Next.js** (tự nhận). Build Command / Output: để mặc định
   (`npm run build`). Root Directory: `./`.
3. Nhập Environment Variables (Bước 4) → **Deploy**.
4. Region của Functions: Project → Settings → Functions → chọn cùng vùng với Supabase
   (ví dụ `sin1` Singapore) để giảm độ trễ DB.
5. Mỗi lần push lên `main` Vercel tự deploy lại; Pull Request tạo Preview deployment.
6. Giới hạn của Vercel cần biết:
   - **Body request tối đa 4,5 MB** cho Functions: file Excel lớn hơn bị Vercel từ chối (HTTP 413)
     trước khi tới app, dù app cho phép 20 MB. File 10.000 activity / 50.000 relationship ≈ 2,4 MB
     (đo ở benchmark). File lớn hơn: tách sheet (import Activities trước, Relationships / Progress sau).
   - Các route import / export / báo cáo khai báo `maxDuration = 300` giây. Kiểm tra trong
     Project → Settings → Functions rằng gói của bạn cho phép thời lượng này (Fluid Compute bật).

## Bước 6 — Tạo Super Admin đầu tiên

1. Supabase → Authentication → Users → **Add user** → nhập e-mail của bạn + mật khẩu mạnh
   (tick "Auto Confirm User"). Trigger `auth_users_create_profile` tự tạo `user_profiles`.
2. SQL Editor:

   ```sql
   update public.user_profiles set is_super_admin = true where email = '<e-mail-của-bạn>';
   ```

   Phải trả về 1 dòng (`returning email, is_super_admin`); nhớ thay đúng e-mail.
3. Đăng nhập website. Tạo dự án ở **Data Import → + New project**; tạo user ở **System Settings →
   Users** (để trống mật khẩu → hiện **link đặt mật khẩu** dùng 1 lần, 60 phút, mở được trên mọi
   thiết bị; gửi qua kênh an toàn), gán vai trò ở **Project members**.

## Bước 6b — Mẫu e-mail "Reset Password" (sau khi có SMTP riêng)

Mẫu mặc định gửi link PKCE: chỉ mở được trên chính trình duyệt đã bấm "Forgot password". Sau khi
cấu hình SMTP, vào Authentication → Emails → **Reset Password**, thay `{{ .ConfirmationURL }}` bằng:

```
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password
```

Link khi đó được xác minh ở server (`/auth/confirm`) và mở được trên mọi thiết bị. Khi chưa có
SMTP: người dùng quên mật khẩu → Super Admin cấp **Reset link** (System Settings → Users).

## Bước 7 — Cấu hình Domain

1. Vercel → Project → Settings → **Domains** → Add `controls.<công-ty>.com`.
2. Tại nhà cung cấp DNS:
   - Subdomain: bản ghi `CNAME controls → cname.vercel-dns.com`.
   - Domain gốc: bản ghi `A @ → 76.76.21.21` (theo giá trị Vercel hiển thị).
3. Chờ Vercel báo "Valid Configuration" — chứng chỉ HTTPS cấp tự động. HSTS đã bật trong
   `next.config.ts` (production).
4. Quay lại Supabase → Auth → URL Configuration: đổi **Site URL** sang domain mới và thêm
   `https://controls.<công-ty>.com/auth/callback` vào Redirect URLs.

## Bước 8 — Kiểm tra Website Online

| # | Kiểm tra | Kết quả mong đợi |
|---|---|---|
| 1 | Mở `https://<domain>/api/health` | `{"status":"ok","database":"postgres","auth":"supabase",…}` |
| 2 | Mở `https://<domain>/` khi chưa đăng nhập | Chuyển tới `/login` |
| 3 | `https://<domain>/api/projects` khi chưa đăng nhập | HTTP 401 |
| 4 | Đăng nhập Super Admin | Vào Executive Summary (chưa có dự án → Empty State) |
| 5 | Sai mật khẩu 5 lần với một user thử | Bị khóa 15 phút |
| 6 | "Forgot password" | E-mail reset tới; mở link (cùng trình duyệt nếu chưa làm Bước 6b) → đặt mật khẩu mới |
| 7 | Tạo dự án → Data Import → template `public/templates` | Preview → Commit thành công |
| 8 | Tạo user vai trò Client, gán dự án → đăng nhập | Chỉ xem; nút ghi bị ẩn, API ghi trả 403 |
| 9 | DevTools → Network → response headers | Có `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY` |
| 10 | DevTools → Sources: tìm `service_role` / `DATABASE_URL` | Không có |
| 11 | System Settings → Audit log | Thấy các thao tác vừa làm (user, old → new) |

Nếu `/api/health` trả `database_unreachable`, xem trường `reason`:
- `AUTH_FAILED`: sai mật khẩu trong `DATABASE_URL` (còn dấu `[ ]`, ký tự đặc biệt chưa encode) → sửa
  biến rồi Redeploy.
- `TENANT_OR_USER_NOT_FOUND`: sai user (`postgres.<ref>`) hoặc sai host pooler.
- `HOST_NOT_FOUND` / `TIMEOUT`: sai host, hoặc Network Restrictions của Supabase chặn.
- Chi tiết đầy đủ: Vercel → Logs, dòng `[health] database unreachable`.

`schema_missing`: chưa chạy `supabase db push --remote`. Header hiện lỗi / không thấy dự án dù đã
import: kiểm tra `has_table_privilege('authenticated','public.projects','SELECT')` = true.

## Cập nhật phiên bản sau này

1. Thay đổi schema = **migration mới** trong `supabase/migrations` (không sửa migration đã áp dụng).
2. `npm run check` → commit → push (Vercel deploy Preview khi mở Pull Request).
3. Trước khi merge: `supabase db push` lên production (migration chạy trước code mới), tạo backup
   thủ công trước migration lớn (xem `BACKUP.md`).
4. Rollback code: Vercel → Deployments → bản trước → **Promote to Production**. Rollback dữ liệu:
   PITR / backup (migrations không có bản "down").
