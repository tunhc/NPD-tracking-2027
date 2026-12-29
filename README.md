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

Step nào không cần thì chọn *Cancel* (N/A trong Excel cũng thành *Cancel*); chuỗi ngày không đổi. Step thêm riêng cho một thẻ không có deadline tự động.

## Status tự động

- **Mốc là ngày PD&D handover.** Lên kệ dự kiến = handover + 72 ngày. **Kịp bán từ** = tháng đầu tiên có ngày 1 không sớm hơn ngày đó.
- **Cột của thẻ** = tháng Sales plan (Target Launch Date). Thẻ không tự nhảy khi trễ; chỉ đổi cột khi có team kéo thẻ (hoặc đổi *Tháng trên board*). Sales plan vẫn giữ nguyên, thẻ ghi team, người và ngày dời.
- **Team nào làm thay đổi so với Sales plan** (trang Tiến độ): mọi lần dời thẻ, On Hold, đổi ngày handover, đổi Sales plan, kèm team, người và mức ảnh hưởng.
- **So với Sales** = số ngày lên kệ sau ngày 1 của Target Launch Date.
- **Schedule status** so PD&D với chính ngày PD&D hẹn: *Delayed* (quá ngày handover), *At Risk* (có step quá deadline; step chưa đụng tới nhưng nằm trước step hiện tại thì coi như đã qua, hoặc PD&D tự báo), *Chưa có ngày*, *On Track*, *Đã handover*, *On Hold*.
- **Thứ tự thẻ**: chuỗi Priority trong tab Meeting Notes (`[Mar] - 01`…), sau đó theo Sale Priority, rồi idea code.
- **Project status**: *Completed* khi đã handover, *In Progress* khi có step đã chạy, còn lại *Not Started*.
- **Current step**: step đầu tiên đang *In progress*; không có thì step kế tiếp sau step *Done* cuối.
- Step *PD Handover* = Done ⇄ có *Actual Handover Date*.
- **Idea code** do database đánh số tiếp theo.

## Cập nhật từ Excel

Đọc 4 tab: NPD Plan 2027, NPD Plan 2026 (chỉ hàng launch trong 03–12/2027), Meeting Notes (Market Size, Priority), Step-In-Progess. Mỗi lần chỉ áp dụng ô **đã đổi trong Excel** từ lần trước, nên phần sửa trên dash được giữ; nếu hai bên cùng đổi một ô thì Excel thắng.

- Ghép thẻ theo Idea Code, không có thì theo tên. Tab Step-In-Progess cũng nên điền Idea Code. Hàng bị xóa trong Excel không tự xóa thẻ. Ảnh không được đồng bộ.
- Tìm cột theo tên tiêu đề: dời cột được, đổi tên tiêu đề thì không.
- Ngày kiểu date có ngày ≤ 12 được đảo lại ngày/tháng, vì file đang gõ dd/mm trong workbook mm/dd.

Có 3 cách, dùng chung một API (`POST /api/npd?op=sync`):

1. **Trên dash**: nút *Cập nhật từ Excel*, chọn file, xem trước rồi bấm *Cập nhật dash*.
2. **Nút trong Excel**: Automate → New Script, dán `excel/sync-dash.osts.ts`, sửa 3 dòng đầu, lưu trong OneDrive, rồi *Add in workbook*.
3. **Power Automate tự chạy** (action HTTP cần license Premium của chủ flow):
   1. Trigger *Recurrence*, ví dụ mỗi 1 giờ.
   2. *Excel Online (Business) → Run script*: chọn file và script ở cách 2.
   3. *HTTP*: Method `POST`, URI `https://TEN-DASH.vercel.app/api/npd?op=sync`, Header `Content-Type: application/json`, Body = *result* của bước 2.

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
