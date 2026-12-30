# Data Plan

## Context provenance
- `Tôi muốn tạo không gian để làm video theo luồng repo này: https://github.com/geminipro0911-web/video` (verbatim build request; repo là nguồn định nghĩa luồng)
- Repo README (đọc qua browser.open https://github.com/geminipro0911-web/video, commit 6324111, fork của kenhgt247/video): "Xưởng video: dán kịch bản, ra video" — biến một kịch bản chữ thành video hoàn chỉnh có hình, nhân vật diễn, giọng đọc tiếng Việt, phụ đề, nhạc nền và ảnh bìa. Bốn loại phim: Anime (anime/), Kịch tính (tong_tai/), Kể chuyện người que (ke_chuyen/), Vẽ tay (engine/). Cách dùng 3 bước: 1) Lấy câu lệnh chép sang AI viết kịch bản đúng dạng; 2) Dán kịch bản, phần mềm báo chỗ chưa vẽ được; 3) Xem thử rồi dựng phim. Định dạng kịch bản anime/kể chuyện: `TÊN:`, `VAI: Tên = mô tả;`, `CẢNH: nơi, sáng/đêm + nơi hai | Vai1, Vai2`, `[Tên: cử chỉ, nét mặt]`, `Tên (nét mặt): lời thoại`, `KỂ: lời kể`, `BẢNG: tiêu đề | ghi chú:` + dòng `+ Khoản = số`, `KẾT: chữ | chữ`, `NHẠC: nhẹ`, `NGUỒN:`. Trang Anime nhận cả truyện viết thường không định dạng. Vẽ tay: mỗi Ô cách nhau dòng trống, dòng đầu `chữ to | chữ nhỏ`, dòng sau là lời đọc, `1.` đánh số ý.
- Kịch bản mẫu đọc dạng text thuần qua raw.githubusercontent.com: anime/mau/nhieu_vai.txt ("Ba năm ở Đài, một ngày về làng"), anime/mau/co_tich.txt, anime/mau/truyen_thuong.txt ("Bát mì của mẹ"), KICH_BAN_MAU.txt (vẽ tay), docs/CHI_TIET_KICH_BAN.md. Chỉ đọc để hiểu định dạng; không chép mã nguồn của repo vào artifact (mã vẽ/parser tự viết mới). Kịch bản mẫu đưa vào app được viết lại ngắn gọn theo đúng định dạng, ghi rõ là mẫu.
- Không gian cũ của người dùng `luong-tao-video` (Luồng tạo video): tái dùng hai file của chính người dùng `client/src/durationFix.ts` + `mp4Remux.ts` (vá thời lượng MP4/WebM từ MediaRecorder, sửa lỗi file hiện 0:00) — chép nguyên văn vì là mã của chính không gian trước của người dùng, đã kiểm chứng.
- Quy tắc phụ đề đã chốt của người dùng (MEMORY.md 2026-12-24): bản ghép xong tự gắn phụ đề vào hình + gửi kèm file .srt riêng → app xuất video có phụ đề cháy sẵn và nút tải .srt.

## Tested sources
### GitHub repo geminipro0911-web/video (chỉ đọc lúc dựng, runtime không gọi mạng)
**Used by**: định nghĩa luồng/định dạng kịch bản/bốn loại phim trong client; link repo hiển thị trong app
**Test command**: `browser.open https://github.com/geminipro0911-web/video` + `curl -s https://raw.githubusercontent.com/geminipro0911-web/video/main/anime/mau/nhieu_vai.txt`
**Sample output**: README outline + bảng 4 loại phim + kịch bản mẫu đầy đủ cú pháp CẢNH/KỂ/BẢNG/KẾT như trên
**Processing**: tự viết parser + máy vẽ canvas theo định dạng đó; không chạy/chép mã repo, không cần Cloudflare Worker/GitHub Actions/khóa API như bản gốc — dựng phim ngay trên máy người dùng bằng canvas + MediaRecorder

## Long-term data behavior
- **Refresh policy**: không có dữ liệu ngoài lúc chạy; không lịch làm mới
- **Growth**: dự án (tên, loại phim, khổ dọc/ngang, kịch bản, cài đặt giọng/nhạc/phụ đề) lưu trong DB của Space; video xuất ra tải về máy, không lưu blob nặng trong DB (chỉ lưu lịch sử lần dựng: thời lượng, khổ, định dạng)
- **Ordering**: dự án mới sửa gần nhất lên đầu
- **Time semantics**: thời gian tạo/sửa hiển thị theo giờ máy người xem

## Rejected approaches
- **Tried**: dựng đúng kiến trúc gốc Cloudflare Worker + GitHub Actions + VieNeu-TTS + ffmpeg
  **Why rejected**: cần khóa GH_PAT/CF_API_TOKEN/mật khẩu và máy dựng ngoài; trong Muse Space không có các khóa đó và người dùng chỉ xin "không gian để làm video theo luồng repo" — giữ nguyên luồng 3 bước và định dạng kịch bản, thay máy dựng bằng canvas trên thiết bị (xem thử có giọng đọc tiếng Việt của máy, xuất MP4/WebM có phụ đề cháy + nhạc nền tổng hợp + file .srt). Giới hạn giọng trong file xuất được ghi rõ trong app.
- **Tried**: git clone repo về máy
  **Why rejected**: chậm và không cần; chỉ đọc text qua GitHub/raw, tự viết mã mới.

## Giọng đọc Avibi (2026-12-28)
- Yêu cầu verbatim của người dùng: nối giọng đọc tới provider bằng request `POST https://gateway.avibi.ai/v1/audio/speech`, model `avibi-tts-pro-1.0`, `response_format: mp3`, Bearer API key; luôn chọn giọng nam `vi_south_male_hai_nam_podcast`, nữ `vi_north_female_khanh_linh_callbot`. Người dùng đã nhập key qua trang nhập an toàn ("Kết nối xong"); key nằm trong kho bảo mật dưới connector `custom.avibi`, không nằm trong mã hay DB của Space.
- Kiểm chứng thật 2026-12-28: `python3 ~/workspace/custom-connectors/custom.avibi/bin/tts.py female|male <file> <text>` trả MP3 thật (nữ 34.988 byte, nam 36.908 byte, audio/mpeg 24kHz) cho câu chào mẫu; mỗi câu mất khoảng 20 giây.
- Đường gọi từ Space: server action/privileged của Space không chạm được kho khóa (đã thử: privileged sandbox không thấy file helper ngoài Space và không có `/run/hatch/auth/authd.sock`), nên action `requestVoices` giao việc cho Muse của chủ Space qua `ctx.agent.spawnTask` (expectsAction `saveVoiceClips`); agent chạy helper connector (khóa gắn dạng surrogate, chỉ thay khóa thật khi gọi đúng host gateway.avibi.ai) rồi lưu MP3 vào `ctx.blobs` khóa `tts/<gender>-<sha256(text)>.mp3`. Câu giống nhau dùng lại bộ nhớ đệm, không tốn quota lần hai. Chỉ chủ Space gọi được `requestVoices`/`saveVoiceClips`.
- Client: thoại theo vai (tự đoán nam/nữ, người dùng đổi được từng vai), lời kể/mở/kết theo giọng kể đã chọn (mặc định nữ Khánh Linh); thời lượng từng câu canh theo độ dài MP3 thật; xem thử phát giọng thật, dựng video trộn giọng + nhạc nền vào file, phụ đề cháy + .srt theo mốc giọng thật.

## Giọng nam CIT offline (2026-12-28, thay Hải Nam/Avibi)
- Người dùng đổi ý: giọng nam không dùng Avibi nữa; xin giọng Nhật Phong từ CIT Voice Studio (https://github.com/Cuongyd196/cit-voice-studio), xác nhận repo an toàn và đồng ý cài/chạy. Kiểm tra thực tế: Nhật Phong không có trong CIT (là giọng VieNeu v4 hosted trên vieneu.io, quota miễn phí đã hết hôm đó), người dùng chọn "Dùng giọng nam CIT có sẵn, chạy offline".
- CIT đã cài tại ~/workspace/cit-voice-studio, máy chủ cục bộ 127.0.0.1:8001 (mô hình VieNeu-TTS-v3-Turbo int8), helper `tts_nhat_phong.py --voice "Hải Đăng" <file.mp3> <text>` tự khởi động máy chủ nếu chưa chạy. Giọng nam cố định: Hải Đăng (giọng mẫu đã đọc thử gửi người dùng nghe). Kiểm chứng lại 2026-12-28 trong bản sửa này: helper trả MP3 thật 37.085 byte, 3,52 giây, khoảng 9 giây gồm khởi động máy chủ.
- Đường gọi từ Space giữ nguyên cơ chế giao việc cho Muse của chủ Space qua `ctx.agent.spawnTask` + token một lần + `saveVoiceClips`, chỉ tách nguồn theo giới tính: câu nữ chạy helper connector custom.avibi (Khánh Linh, song song tối đa 6), câu nam chạy helper CIT offline lần lượt từng câu (không mạng, không khóa, không quota). Khóa bộ nhớ đệm: nữ giữ `tts/female-<sha256>.mp3` (dùng lại clip Khánh Linh đã tải), nam đổi sang `tts/cit-hai-dang-<sha256>.mp3` để không lẫn clip Hải Nam cũ.

## Nhân vật anime mới + thẻ nhân vật (2026-12-28)
- Người dùng chê nhân vật cũ xấu (đầu to chibi, mắt chấm, tóc/áo một mảng). Vẽ lại toàn bộ nhân vật Anime/Kịch tính: tỉ lệ ~4,5 đầu, mắt anime có tròng màu/con ngươi/ánh sáng/mi, mày theo cảm xúc, mũi miệng nhỏ, má hồng, tóc nhiều lớp có highlight, cel-shading 2-3 tông + viền sạch, trang phục theo vai (phóng viên vest+thẻ PRESS+micro, bình luận viên/tổng tài vest+cà vạt+kính, học sinh, áo bà ba mẹ quê, công nhân, váy, hoodie, thường ngày), 5 kiểu tóc nữ + 5 kiểu nam, màu tóc/mắt/trang phục chọn được.
- Luồng thẻ nhân vật: từ dòng VAI tự sinh look cho từng vai, xem trước động (vẫy tay/chỉ tay/khoanh tay/nói) trên nền trung tính, đổi giới tính/tóc/trang phục/màu, "Tạo lại" ra biến thể, "Chốt" khóa diện mạo xuyên suốt mọi cảnh + xuất video + ảnh bìa; look lưu trong settings của dự án (settings tối đa nâng 2000→9000 ký tự). Kể chuyện giữ người que nhưng tỉ lệ gọn, có tóc/mặt rõ; Vẽ tay giữ nguyên.
- Biểu cảm/cử chỉ bổ sung: nghiêm túc, lo lắng, chỉ tay, khoanh tay; miệng nói có răng/lưỡi, chớp mắt, nhún thở nhẹ.

## Cảnh 2D minh họa trau chuốt (2026-12-28)
- Bối cảnh vẽ lại nhiều lớp: hậu cảnh (đồi/skyline mờ, parallax nhẹ), trung cảnh đồ vật theo địa điểm, tiền cảnh (cỏ lau, sương chân trời, hạt bụi/đom đóm), phối cảnh một điểm tụ cho sàn phòng/vỉa hè/lối đi, gradient trời sáng/chiều/đêm, quầng sáng mặt trời/trăng, đèn đường/đèn treo/đèn studio hắt sáng + vệt sáng, bóng đổ mềm, phản chiếu mặt nước (cảng/sông/biển), khói xa, chim bay, sao nhấp nháy.
- Địa điểm mới nhận diện từ kịch bản: cảng (cần cẩu, container, tàu hàng, đèn cảng, phản chiếu), phòng tin tức (màn hình bản đồ chấm lục địa, điểm nóng nhấp nháy, thanh TIN NÓNG + chữ chạy, đèn studio), đường phố/Hà Nội/Havana (nhà, biển hiệu không thương hiệu, cột đèn, cây, xe chạy, vạch đường). Các cảnh cũ đều thêm chi tiết: quán cà phê (cửa kính, quầy, menu, đèn treo, bàn ghế), sân quê (mái ngói, hàng rào, giếng, lối đi, hoa), phòng/bếp (rèm, vệt nắng, tranh, kệ sách, đèn bàn), chợ (mái sọc, dây đèn), văn phòng/trường/bệnh viện/xưởng (bảng biểu đồ, đồng hồ, giường bệnh, băng chuyền), sân bay (tường kính, máy bay cất cánh, bảng cửa ra), tàu đêm (cảnh lướt qua cửa sổ, tay vịn), rừng/công viên (cây nhiều lớp, ghế đá, đèn).
- Chuyển cảnh fade 0,38 giây đầu mỗi câu + zoom nhẹ sẵn có; phụ đề giữ ở đáy, không che nhân vật. Vẽ tay giữ phong cách bảng.

## Kể chuyện 2D (2026-12-28)
- Người dùng gửi ảnh chụp màn hình TikTok kênh kể chuyện công nhân và xin thêm 1 loại video kể chuyện nhân vật 2D như ảnh. Thêm loại phim thứ 5 "Kể chuyện 2D" (`ke_2d`): nhân vật gốc vẽ theo phong cách (đầu to tròn ~2,7 đầu, mặt trắng, mắt tròn hai vòng đồng tâm, má hồng, tóc đen mảng lớn, thân chữ nhật bo góc áo màu trơn rực, quần sẫm, tay que bàn tay tròn, vạch trắng dưới chân), không sao chép nhân vật/thương hiệu kênh trong ảnh.
- Biểu cảm ngơ ngác/ngạc nhiên miệng O/tức giận (gân đỏ, nghiến răng)/vui/buồn/khóc/lo lắng giọt mồ hôi; cử chỉ chỉ tay/kéo tay/khoanh tay/vẫy; miệng cử động khi nói, chớp mắt, nhún nhẹ. Thẻ nhân vật dùng chung luồng: đổi giới tính/tóc/màu tóc/màu áo/màu quần, tạo lại, chốt, lưu theo dự án (look thêm `pantsColor`).
- Bối cảnh phẳng pastel: cổng khu công nghiệp/nhà xưởng, phòng trọ, quán cơm, đường phố, chợ, quê nhà, văn phòng, lớp học; biển hiệu chữ lớn qua dòng `BIỂN:`, nhãn tập qua dòng `TẬP:` (hoặc "Tập N" trong tên) + tiêu đề giật tít ở đầu video, nhân vật phụ nhỏ phía sau khi từ 3 vai, bong bóng thoại trắng viền đen trên đầu người nói (bật/tắt được, lưu theo dự án).
- Phụ đề cháy video dọc loại này ở vùng an toàn TikTok: kết thúc trên ~72% chiều cao khung, chừa lề phải cột nút, tối đa 2 dòng; .srt, ảnh bìa, giọng Hải Đăng CIT/Khánh Linh Avibi giữ nguyên. Kịch bản mẫu "Tan ca, ví rỗng" (Tập 2, cổng khu công nghiệp) nạp sẵn khi chọn loại.
- Sửa kèm: nhận diện giới tính/tuổi theo ranh giới từ ("công nhân" không còn bị hiểu là cô/ông) và dịch bit không dấu khi sinh look mặc định (tránh chỉ số màu âm).
