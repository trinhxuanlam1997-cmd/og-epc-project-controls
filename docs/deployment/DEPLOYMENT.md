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
   supabase login
   ```

   ```powershell
   supabase init
   ```

   (Nếu hỏi ghi đè thư mục `supabase/` thì trả lời **No** — giữ migrations hiện có.)

   ```powershell
   supabase link --project-ref <project-ref>
   ```

   (`<project-ref>` = phần đầu của URL `https://<project-ref>.supabase.co`.)

   ```powershell
   supabase db push
   ```

   Lệnh liệt kê 22 migration (`20261211000100_foundation.sql` … `20261219000100_performance.sql`) và
   hỏi xác nhận → Yes.
3. Kiểm tra ở **SQL Editor** (Supabase Dashboard):

   ```sql
   select count(*) from public.role_permissions;            -- > 0 (ma trận quyền mặc định)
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
   - SMTP: Project Settings → Auth → SMTP — cấu hình SMTP riêng của công ty (SMTP mặc định của
     Supabase giới hạn vài e-mail / giờ, không dùng cho production).
6. **Lấy thông tin kết nối** (không dán vào chat):
   - Project Settings → API: `Project URL`, `anon public` key, `service_role` key.
   - Project Settings → Database → Connection string → **Transaction pooler** (port **6543**),
     dạng `postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres`.

## Bước 4 — Cấu hình Environment Variables (Vercel)

Vercel → Project → Settings → Environment Variables, môi trường **Production** (và Preview nếu dùng):

| Biến | Giá trị | Ghi chú |
|---|---|---|
| `DATABASE_URL` | Transaction pooler URI (port 6543) | **Server only**. Dán nguyên chuỗi; app tự bật TLS (không cần `?sslmode=...`) |
| `DATABASE_POOL_MAX` | `5` | Kết nối / instance serverless |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` | Công khai (an toàn) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public key | Công khai (an toàn, RLS bảo vệ) |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key | **Server only, tuyệt đối không thêm tiền tố NEXT_PUBLIC_** |

KHÔNG đặt `ALLOW_LOCAL_AUTH`, `ALLOW_LOCAL_DB`, `LOCAL_DEMO_PASSWORD` ở production.
Để chạy thử production trên máy, tạo `.env.local` (gitignored) từ `.env.example`.

## Bước 5 — Deploy lên Vercel

1. https://vercel.com/new → **Import Git Repository** → chọn `og-epc-project-controls`.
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

3. Đăng nhập website → System Settings → Users: từ đây tạo các user khác, tạo dự án, gán vai trò.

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
| 6 | "Forgot password" | E-mail reset tới; link mở `/auth/callback` → đặt mật khẩu mới |
| 7 | Tạo dự án → Data Import → template `public/templates` | Preview → Commit thành công |
| 8 | Tạo user vai trò Client, gán dự án → đăng nhập | Chỉ xem; nút ghi bị ẩn, API ghi trả 403 |
| 9 | DevTools → Network → response headers | Có `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY` |
| 10 | DevTools → Sources: tìm `service_role` / `DATABASE_URL` | Không có |
| 11 | System Settings → Audit log | Thấy các thao tác vừa làm (user, old → new) |

Nếu `/api/health` trả `database_unreachable`: kiểm tra `DATABASE_URL` (pooler 6543, mật khẩu đã
URL-encode ký tự đặc biệt), vùng mạng Supabase (Network Restrictions). `schema_missing`: chưa chạy
`supabase db push`.

## Cập nhật phiên bản sau này

1. Thay đổi schema = **migration mới** trong `supabase/migrations` (không sửa migration đã áp dụng).
2. `npm run check` → commit → push (Vercel deploy Preview khi mở Pull Request).
3. Trước khi merge: `supabase db push` lên production (migration chạy trước code mới), tạo backup
   thủ công trước migration lớn (xem `BACKUP.md`).
4. Rollback code: Vercel → Deployments → bản trước → **Promote to Production**. Rollback dữ liệu:
   PITR / backup (migrations không có bản "down").
