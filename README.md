# Ngọc Rồng — web client

Client mới viết bằng **TypeScript + Canvas 2D + Vite**, chạy trực tiếp trong trình duyệt. Không cần cài Unity hoặc build WebGL. Source Unity chỉ được đọc để chuyển giao thức, vị trí sprite và animation; các file Unity đã được trả về nguyên trạng trước công việc này.

UI dùng trực tiếp PNG và font gốc từ `NroHihi/Assets/Resources/res/x2/mainImage` và `FontSys/x2`: logo, nút thường/được chọn, khung HP/KI, ô kỹ năng, icon kỹ năng, nút đánh, nút đóng và ba font game. Khung đăng nhập/popup ghép tám mảnh theo `PopUp.paintPopUp`, ô nhập ghép theo `TField.paintInputTf`. Hành trang dùng danh sách và màu/tab theo `Panel.cs`; không dùng font Google hay hình trang trí tự tạo.

Asset mặc định **x2**, khớp PC Unity ở 1024×600 (`Main.cs`, `MotherCanvas.checkZoomLevel`). Trong source, PC chọn x3 nếu `width * height >= 691200`, x4 nếu `>= 2073600`; nếu thấp hơn dùng x2. Bản web hiện đóng gói x2 để giữ đúng bộ mặc định PC. Không phóng ảnh x1 thành x2: nhân vật/item dùng PNG `Server/resources/normal/image/2/icon`, quái dùng `image/2/monster`, nền và tile dùng `normal/data/2`. Renderer chia kích thước PNG cho 2 để giữ tọa độ game. Đã lấy thử trực tiếp icon 17, 539, 548 ở zoom 2 từ `103.116.52.124:14445` và đối chiếu SHA-256: cả ba khớp với bộ server cục bộ.

UI gốc là asset đóng gói trong client; ảnh game tải từ server là nguồn riêng. Đây cũng là thứ tự tải của Unity: UI từ `res/x{zoom}`, ảnh nhỏ từ resource/cache cùng zoom hoặc yêu cầu server, tile từ resource hoặc cache RMS.

## Chơi trên iPhone / cài app

Bản production: **https://client-nro-remake.vercel.app/**, tự deploy từ nhánh `main` của repo GitHub. Đã thử đăng nhập thật và đọc hành trang trên Vercel; bắt tay WSS cũng qua được khi không có cookie đăng nhập Vercel.

Bấm **Cài game** ở màn chọn server hoặc đăng nhập để xem hướng dẫn. Trên iPhone mở bằng **Safari → Chia sẻ → Thêm vào Màn hình chính**, bật **Mở dưới dạng ứng dụng web** nếu có rồi thêm. App dùng icon Ngọc Rồng 4 sao từ asset gốc `public/game/icons/422.png`. Manifest dùng `standalone` và ưu tiên `landscape`; iPhone có thể cần tắt khóa xoay và xoay máy thủ công. Màn dọc trong game hiện nhắc xoay ngang, còn đăng nhập/cài app vẫn dùng được khi cầm dọc.

Chơi online cần mạng. Service worker chỉ đưa thông báo kết nối khi không mở được trang. Bộ tải riêng lưu tài nguyên game trong IndexedDB sau khi bấm Tải dữ liệu; không lưu mật khẩu hoặc packet chứa tài khoản. Đã kiểm tra bố cục 844×390 và lời nhắc xoay ở 390×844 bằng browser desktop; chưa kiểm tra cài app trên thiết bị iPhone thật.

## Chạy trên Windows

Yêu cầu Node.js 22.18+ (máy hiện tại có Node.js 24). Bấm **Start-WebGame.cmd**, rồi mở **http://127.0.0.1:5173/**. Script dùng lại hai dịch vụ của chính project nếu đã chạy, không tạo Docker hay database.

Lần đầu script chạy `npm ci` nếu thiếu dependencies. Tài nguyên game đã được xuất trong `public/game/`, có thể chuyển toàn bộ thư mục project sang máy khác mà không mang theo Unity. Bấm **Stop-WebGame.cmd** để dừng đúng những tiến trình do launcher tạo.

Chạy thủ công từ `D:\Code\game nro\nro-web`:

```powershell
npm ci
npm run gateway
# Trong terminal khác:
npm run dev
```

Gateway mặc định: `ws://127.0.0.1:8787/game`, đích game TCP: **103.116.52.124:14445**. Khi mở web, nhập **IP:port → Tải dữ liệu → Đăng nhập** bằng tài khoản game có sẵn. Mật khẩu chỉ dùng cho phiên kết nối, không lưu vào localStorage hoặc file log; không có tự động đăng ký tài khoản trên server thật.

Nút **Chơi thử ngoại tuyến** không gửi tài khoản, không kết nối server và không lưu tiến trình. Có di chuyển, nhảy, đánh quái, nhặt vàng, hồi phục, nhiệm vụ tập sự và đổi map qua cổng. Đây là thế giới mô phỏng để thử client, không phải tiến trình online.

## Điều khiển

| Thao tác | Điều khiển |
| --- | --- |
| Di chuyển | A/D, mũi tên trái/phải, hoặc bấm vào map |
| Nhảy | Space / W |
| Đánh quái | Chọn quái và J; 1–5 chọn kỹ năng |
| NPC / nhặt đồ / qua cổng | Bấm đối tượng hoặc đứng gần rồi nhấn E |
| Hành trang / Nhân vật / Nhiệm vụ / Bản đồ | B / C / T / M |
| Chat | Enter; nhập tin nhắn và Enter lần nữa |
| Điện thoại | Kéo joystick trái/phải để đi, kéo lên để nhảy; nút đánh và tương tác dùng asset gốc |

## Phạm vi hiện tại và kiểm chứng

- Client xử lý giao thức nhị phân và khóa XOR trong trình duyệt; gateway chỉ chuyển tiếp byte WebSocket ↔ TCP.
- Đã có đăng nhập, màn hình tạo nhân vật khi server yêu cầu, tải map, render nhân vật/quái/NPC từ sprite gốc, cập nhật HP/KI, di chuyển, đánh quái, nhặt đồ, tương tác NPC/menu, cửa hàng thường, hành trang/trang bị/rương, nhiệm vụ, chat và hiển thị người chơi khác.
- Đã kiểm tra đăng nhập thật qua gateway tới **103.116.52.124:14445**: nhận nhân vật ở Đảo Kamê, HP/KI, hành trang, trang bị, đối thoại NPC và kéo joystick để di chuyển/nhảy. Phiên kiểm thử đã ngắt sau khi kiểm tra; không lưu thông tin đăng nhập vào project.
- Đây là bản triển khai đầu tiên của client mới, **chưa tương đương toàn bộ tính năng Unity**. Bang hội, giao dịch, đệ tử/pet, thú cưỡi, cải trang đặc biệt nhiều lớp, hiệu ứng chiến đấu đầy đủ, PvP và các loại shop đặc biệt chưa được chuyển đầy đủ. Những packet chưa hỗ trợ được bỏ qua.
- Tài nguyên hiện xuất 2.085 part, 159 cấu hình map, các icon x2 của server và bộ UI/font gốc. Số ảnh có/thiếu được ghi trong `public/game/export-report.json`. Map 167 trong SQL nguồn bị cấu hình sai `[0,2,0,,32,22]` nên bị bỏ qua. Một số cấu hình map không có file tile cục bộ, cần bổ sung từ server để hiển thị.
- Online đọc trực tiếp `update_data` (-87), map/NPC/mob template, skill và các chunk item (-28) từ server trước đăng nhập. Bộ đang chạy trả về data/map/skill/item **41/6/5/39**, **2.687 part**, **3.114 item**. Bộ seed đi kèm chỉ dùng cho bản demo/ảnh xem trước.
- Tài nguyên x2 tải qua -74: **1.261 file, 9.176.195 byte** ở version 47243325. File được lưu trong IndexedDB riêng theo server, zoom và version; chỉ ghi trạng thái hoàn tất sau khi đủ file và template. Lượt mở sau kiểm tra version và tải lại template; không tải lại bộ ảnh khi version giữ nguyên. Big atlas được cắt theo bảng NR_image của server; icon còn thiếu (-67), mob PNG/frame (11) và tile map (-28/10) lấy theo nhu cầu từ server, không thay bằng template seed khi online.
- Animation đứng/chạy dùng nhịp frame của Char.cs; tư thế đánh và hiệu ứng dùng NR_skill/NR_effect tải từ server. Hỗ trợ gói cải trang -90 với type 0/1 và sentinel part -1; chưa chuyển đầy đủ mọi lớp trang trí, trạng thái bay và hiệu ứng boss.
- Di chuyển/va chạm và animation là bản chuyển ban đầu; đã thử di chuyển/nhảy trên tài khoản thật nhưng chưa kiểm tra đầy đủ mọi map và trạng thái chiến đấu.

## Kiểm tra và build

```powershell
npm test
npm run build
npm run check:server
```

`npm test` dùng fixture cục bộ, không dùng tài khoản, database hoặc dữ liệu game thật. `check:server` chỉ bắt tay qua gateway đang chạy, không đăng nhập. Build tạo **dist/** cho client; `api/game.mjs` là entry point gateway trên Vercel.

Để kiểm thử browser riêng với server giả lập (chỉ chạy khi cần):

```powershell
node --experimental-strip-types tests/mock-server.mjs
```

Trong Cài đặt kết nối, nhập `ws://127.0.0.1:8788/game`, dùng `webtest` / `testpass`. Sau kiểm thử đổi lại `ws://127.0.0.1:8787/game`, dừng fixture bằng Ctrl+C.

## Deploy Vercel

Trong Vercel chọn **Add New → Project**, import repo **thanhbui27/Client-Nro-Remake**, chọn preset **Vite** và giữ Root Directory là **./**. Repo này chứa trực tiếp nội dung thư mục `nro-web`. `vercel.json` đã khai báo lệnh build, output `dist` và gateway Function ở Singapore.

Client tự kết nối **wss://<domain-web>/api/game**. Máy chủ nhập trên web phải nằm trong danh sách gateway cho phép; mặc định chỉ có **103.116.52.124:14445**. Muốn thêm server, đặt biến **ALLOWED_GAME_SERVERS** thành danh sách `host:port` cách nhau bằng dấu phẩy ở Vercel/gateway. Việc này giữ endpoint khỏi trở thành TCP proxy tới địa chỉ bất kỳ. Gateway dùng lại `gateway/server.mjs`, chuyển tiếp tới **103.116.52.124:14445** và chỉ chấp nhận origin của deployment/domain production. Không cần nhập tài khoản game vào cấu hình deploy. Nếu dùng custom domain khác, thêm origin HTTPS chính xác vào **ALLOWED_ORIGINS**; không dùng wildcard.

[Vercel hiện hỗ trợ WebSocket trên Functions](https://vercel.com/docs/functions/websockets). Bật **Fluid compute** (mặc định trên project mới). Function cấu hình `maxDuration: 300`: phiên kết nối sẽ đóng khi hết giới hạn khoảng 5 phút và người chơi cần đăng nhập lại. Muốn phiên chơi lâu hơn, dùng gateway riêng trên VPS như phần dưới. Gateway trên Vercel đã qua kiểm thử fixture cục bộ, bắt tay WSS công khai và đăng nhập tài khoản thật sau deployment.

Để dùng gateway riêng, đặt **VITE_GATEWAY_URL=wss://game.example.com/game** trước khi build hoặc sửa `public/config.json`. Không đưa mật khẩu game vào biến Vite: các biến `VITE_*` được công khai trong client.

Nếu deploy bằng CLI sau khi đăng nhập Vercel:

```powershell
npx vercel deploy --prod --archive=tgz
```

Nếu đặt gateway riêng cạnh server game trên VPS, đặt `ALLOWED_ORIGINS` thành đúng URL Vercel/domain web; không dùng wildcard. Cấu hình HTTPS/WSS ở reverse proxy. `gateway/.env.example`, `gateway/nro-web-gateway.service` và `gateway/Caddyfile.example` là cấu hình mẫu.

Ví dụ VPS với Node.js 22+ đã cài:

```sh
cd /opt/nro-web
npm ci --omit=dev
cp gateway/.env.example gateway/.env
# Sửa ALLOWED_ORIGINS, GAME_HOST và GAME_PORT.
node --env-file=gateway/.env gateway/server.mjs
```

Gateway mặc định bind loopback, chỉ mở qua reverse proxy. Giới hạn 50 kết nối, 64 KB mỗi WebSocket message, 256 KB/giây và 150 message/giây mỗi client. Có heartbeat, giới hạn bộ đệm, tự đóng TCP khi tab đóng, không ghi nội dung gói/tài khoản/mật khẩu vào log.

Gateway standalone và gateway Function dùng chung phần chuyển tiếp byte, không cần database bổ sung. `.vercel/`, file `.env`, cache và log được loại khỏi Git/deployment; không cần đổi source Unity hoặc reset dữ liệu server.

## Cập nhật tài nguyên từ workspace gốc

```powershell
npm run assets
npm run build
```

Exporter dùng lại bộ đọc `Folder Server/bot-manager/routes.py`, đọc part/item/skill/map từ seed, đọc PNG từ `Server/resources`, và lấy bảng 33 pose trong `NroHihi/Assets/Scripts/Char.cs`. Chỉ xuất asset/template cần cho trình duyệt; không đóng gói database, tài khoản hoặc file cấu hình riêng của server.
