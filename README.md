# NPD Launch Tracking 2027

Board theo tháng (Mar–Dec 2027 + On Hold) và trang so tiến độ PD&D với tháng Sales muốn bán.
Trang tĩnh trong `public/`, dữ liệu trong Supabase, deploy trên Vercel (không cần build hay biến môi trường).

## Quy tắc tự động (`public/js/logic.js`)

- **Hạn handover** = cuối tháng (tháng launch − 2). Launch tháng 5 → handover trước 31/03.
- **Kịp bán từ** = tháng PD&D dự kiến handover + 2.
- **Schedule status**: *Delayed* (quá hạn hoặc quá ngày PD&D hứa mà chưa handover), *At Risk* (ngày dự kiến trễ hơn hạn, có step quá deadline, hoặc PD&D tự báo rủi ro), *Chưa có ngày*, *On Track*, *Đã handover*, *On Hold*.
- **Project status**: *Completed* khi đã handover, *In Progress* khi có step đã chạy, còn lại *Not Started*.
- **Current step**: step đầu tiên đang *In progress*; không có thì step kế tiếp sau step *Done* cuối.
- Step *PD Handover* = Done ⇄ có *Actual Handover Date*.
- **Idea code** do database đánh số tiếp theo (27000041…).

## Bảo mật

- Ai có link cũng xem được. Muốn sửa phải nhập email + chọn team; email **không được xác minh**, chỉ dùng để ghi lịch sử.
- Trình duyệt chỉ được đọc bảng; mọi thay đổi đi qua `npd_save_project` / `npd_save_step` và được ghi vào `npd_log`.
- Không commit dữ liệu sản phẩm (Excel, seed, ảnh) vào repo này.

## Chạy và test trên máy

```bash
npm install
npm test
npm run dev
```

`npm run dev` chạy schema thật trên Postgres trong bộ nhớ; `NPD_SEED=file.json` để nạp dữ liệu.

## Cài đặt

1. Chạy `supabase/migrations/0001_npd_schema.sql` trên project Supabase.
2. Điền URL và **publishable key** vào `public/config.js`.
3. Vercel → Add New Project → chọn repo này → Deploy.
