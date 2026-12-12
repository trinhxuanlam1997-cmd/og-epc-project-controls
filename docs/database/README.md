# Database — O&G EPC Integrated Project Controls

| File | Nội dung |
|---|---|
| [erd.md](erd.md) | ERD (Mermaid): tổng quan + 7 nhóm nghiệp vụ |
| [data-dictionary.md](data-dictionary.md) | Bảng, cột, kiểu, ràng buộc, index, trigger, enum, quy tắc toàn vẹn, ma trận phân quyền RLS |
| `../../supabase/migrations/*.sql` | Nguồn duy nhất của schema |
| `../../supabase/seed.sql` | SAMPLE DATA (2 dự án giả lập) — file sinh tự động |

Hai file tài liệu được sinh từ migration: `npm run db:docs`.

## Áp dụng lên Supabase

Cách 1 — Supabase CLI (khuyến nghị):

```powershell
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push            # chạy toàn bộ supabase/migrations theo thứ tự
```

Seed (chỉ cho môi trường dev/test, KHÔNG chạy trên production):

```powershell
npx supabase db reset           # trên local stack: migrations + supabase/seed.sql
```

Cách 2 — SQL Editor trên dashboard: chạy lần lượt từng file trong `supabase/migrations` theo thứ tự tên,
sau đó (tùy chọn) chạy `supabase/seed.sql`.

Lưu ý:
- KHÔNG chạy `supabase/tests/helpers/supabase-stubs.sql` trên Supabase thật (chỉ giả lập `auth` cho test).
- Seed không tạo `project_members` (cần user thật). Sau khi đăng ký user, thêm quyền, ví dụ:
  `insert into public.project_members (project_id, user_id, role) select id, '<auth user uuid>', 'PROJECT_ADMIN' from public.projects;`
