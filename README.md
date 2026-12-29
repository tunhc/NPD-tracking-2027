# NPD Launch Tracking 2027

Board theo tháng (Mar–Dec 2027 + On Hold) và trang so tiến độ PD&D với tháng Sales muốn bán.
Trang tĩnh trong `public/`, API là một hàm Vercel (`api/npd.js`), dữ liệu trong Postgres gắn từ tab **Storage** của Vercel (Neon).

## Deadline tự động (`CHAIN` trong `public/js/logic.js`)

Tính theo ngày lịch từ ngày PD&D handover (H). Đổi số trong `CHAIN` là mọi deadline, hạn handover và status đổi theo.

| Step | Deadline | Cách tính |
|---|---|---|
| Market Research | H−35 | trước Product Design 7 ngày |
| Patent Check | H−30 | sau Market Research 5 ngày |
| Product Design | H−28 | trước Mold 15 ngày |
| RFQ | H−27 | sau Product Design 1 ngày |
| 3D Printed Prototype | H−25 | đề xuất: sau Product Design 3 ngày |
| Quotation | H−20 | sau RFQ 7 ngày |
| Internal Meeting / Financial Analysis / BOD Approval | H−18 / H−16 / H−14 | đề xuất: mỗi bước 2 ngày sau Quotation |
| Mold | H−13 | trước Sample Review 5 ngày |
| Sample | H−10 | đề xuất: sau Mold 3 ngày |
| Sample Review, Performance Test (đề xuất) | H−8 | trước Vendor Confirmation 7 ngày |
| Vendor Confirmation | H−1 | |
| **PD Handover** | **H** | |
| Chemical, SIOC, Technical Doc, PO Issued, Initial Order Plan (đề xuất) | H+5 | song song |
| First Mass Production | H+35 | sau PO 30 ngày |
| Shipment | H+42 | sau production 7 ngày |
| Commercialized | H+72 | đi biển 30 ngày |

Deadline sửa tay được giữ nguyên và kéo theo các step tính từ nó.

## Status tự động

- **Hạn handover** = ngày 1 của tháng launch − 72 ngày. **Kịp bán từ** = tháng đầu tiên có ngày 1 không sớm hơn ngày lên kệ dự kiến.
- **Schedule status**: *Delayed* (quá hạn handover hoặc quá ngày PD&D hứa), *At Risk* (lên kệ trễ hơn ngày 1 của tháng launch, có step quá deadline, hoặc PD&D tự báo rủi ro), *Chưa có ngày*, *On Track*, *Đã handover*, *On Hold*.
- **Project status**: *Completed* khi đã handover, *In Progress* khi có step đã chạy, còn lại *Not Started*.
- **Current step**: step đầu tiên đang *In progress*; không có thì step kế tiếp sau step *Done* cuối.
- Step *PD Handover* = Done ⇄ có *Actual Handover Date*.
- **Idea code** do database đánh số tiếp theo.

## Bảo mật

- Ai có link cũng xem được. Muốn sửa phải nhập email + chọn team; email **không được xác minh**, chỉ dùng để ghi lịch sử.
- Trình duyệt chỉ gọi API; mọi thay đổi đi qua `npd_save_project` / `npd_save_step` và được ghi vào `npd_log`.
- Không commit dữ liệu sản phẩm (Excel, seed, ảnh) vào repo này.

## Deploy

1. Vercel → Add New Project → chọn repo này → Deploy.
2. Trong project: Storage → Create Database → Neon (Postgres) → Connect, rồi Redeploy. Bảng tự tạo ở lần mở đầu tiên.
3. Mở trang, đăng nhập, bấm **Nạp dữ liệu** và chọn file dữ liệu ban đầu.

## Chạy và test trên máy

```bash
npm install
npm test
npm run dev
```

`npm run dev` dùng Postgres trong bộ nhớ; `NPD_SEED=file.json` để nạp dữ liệu, `DATABASE_URL=…` để dùng database thật.
