import type { Kind } from "./engine";

export const SAMPLES: Record<Kind, { label: string; script: string }> = {
  anime: {
    label: "Mẫu: Bát mì của mẹ",
    script: `TÊN: Bát mì của mẹ
NHẠC: nhẹ
VAI: Nam = du học sinh nam; Mẹ = mẹ quê

CẢNH: phòng trọ, đêm | Nam
[Nam: mệt, thở dài]
KỂ: Ba tháng xa nhà, hôm ấy trong túi tôi chỉ còn mấy đồng xu lẻ.
Nam (buồn): Còn đúng một gói mì thôi sao?

CẢNH: phòng trọ, đêm + bếp nhà quê | Nam, Mẹ
[Nam: gọi điện, cười]
[Mẹ: gọi điện]
Mẹ (ấm áp): Con ăn cơm chưa?
Nam (cười): Con ăn rồi. Có cả canh cá mẹ ạ.
KỂ: Mẹ im một lúc.
Mẹ (ấm áp): Canh cá mà mẹ nghe tiếng xé gói mì?

CẢNH: quán cà phê, sáng | Nam
[Nam: làm việc, mệt]
KỂ: Tối hôm sau, tôi đi làm thêm. Ông chủ nhìn tôi rồi hỏi nhỏ.
Nam (ngạc nhiên): Cháu… cháu ăn rồi ạ.
KỂ: Ông không nói gì, chỉ bê ra một bát mì nóng hổi.

CẢNH: sân bay, sáng | Nam
[Nam: kéo vali, cười]
KỂ: Ba năm sau, tôi cầm vé về nhà. Tim đập thình thịch.

CẢNH: sân nhà quê, chiều | Mẹ, Nam
[Nam: vẫy tay, cười]
Nam (cười): Mẹ ơi, con về rồi!
Mẹ (ngạc nhiên, che miệng): Ơ… thằng Nam!
[Nam: ôm]
Mẹ (ấm áp): Ăn cơm chưa con?

KẾT: Đi xa mấy năm, | mẹ vẫn hỏi một câu.
NGUỒN: Kịch bản mẫu của Xưởng video.`,
  },
  kich_tinh: {
    label: "Mẫu: Cuộc gọi lúc nửa đêm",
    script: `TÊN: Cuộc gọi lúc nửa đêm — Tập 1
NHẠC: kịch tính
VAI: Linh = thư ký; Khang = tổng tài; Bà Hoa = mẹ chồng

CẢNH: văn phòng, đêm | Linh, Khang
KỂ: Mười một giờ đêm. Cả tòa nhà chỉ còn một phòng sáng đèn.
Khang (lạnh lùng): Cô là người cuối cùng rời khỏi phòng này.
Linh (lo): Tôi chỉ quay lại lấy chiếc USB thôi ạ.

CẢNH: văn phòng, đêm | Linh
[ Linh: ngạc nhiên, che miệng ]
KỂ: Màn hình máy tính bỗng tự sáng lên. Một đoạn video cũ bắt đầu chạy.
Linh (sốc): Đây là… vụ tai nạn ba năm trước?

CẢNH: thành phố đêm, đêm | Linh, Khang
Khang (buồn): Ba năm nay, tôi vẫn tìm người đã cứu mình hôm đó.
Linh (ngạc nhiên): Anh nói… người đó là ai?
Khang (cười): Là cô.

CẢNH: phòng khách, đêm | Bà Hoa, Linh
Bà Hoa (chống nạnh): Cô tưởng bước vào nhà này dễ vậy sao?
Linh (cười): Cháu không bước vào. Cháu được mời vào ạ.

KẾT: Bà Hoa mở chiếc hộp cũ… | Bên trong là gì? Tập 2 sẽ rõ.`,
  },
  ke_chuyen: {
    label: "Mẫu: Một tháng của tôi",
    script: `TÊN: Một tháng của tôi
NHẠC: nhẹ
VAI: Nam = lao động xa nhà; Mẹ = mẹ quê

CẢNH: xưởng, sáng | Nam
[Nam: làm việc, mệt]
KỂ: Ba năm ở Đài, hôm nào gọi về, tôi cũng bảo con khỏe.
[Nam: lau mồ hôi, mệt]
KỂ: Tan ca mười giờ đêm, áo ướt hai lần.

CẢNH: chuyến tàu đêm, đêm | Nam
[Nam: thở dài, buồn]
KỂ: Chuyến tàu cuối, cả toa chỉ có mình tôi.

BẢNG: Một tháng của tôi | ghi chú: Ví dụ, đơn vị Đài tệ
+ Lương làm thêm = 15.680
+ Ăn, ở, bảo hiểm = -12.326
+ Còn lại = 3.354
KỂ: Còn hơn ba nghìn Đài tệ, tôi bỏ riêng vào phong bì.

CẢNH: cổng làng, chiều | Nam
[Nam: đi, cười]
KỂ: Đường làng vẫn thế, chỉ có tôi là khác.

CẢNH: sân nhà quê, chiều | Mẹ, Nam
[Nam: vẫy tay, cười]
Nam (cười): Mẹ ơi, con về rồi!
Mẹ (ngạc nhiên, che miệng): Ơ… thằng Nam!
Mẹ (ấm áp): Ăn cơm chưa con?

KẾT: Đi xa mấy năm, | mẹ vẫn hỏi một câu.
NGUỒN: Con số trong bảng chỉ là ví dụ.`,
  },
  ke_2d: {
    label: "Mẫu: Tan ca, ví rỗng",
    script: `TÊN: Tan ca, ví rỗng — bị thằng em báo mất tiền tăng ca!
TẬP: 2
NHẠC: nhẹ
VAI: Tuấn = công nhân nam; Hùng = công nhân nam tóc dựng; Mai = công nhân nữ

CẢNH: cổng khu công nghiệp, chiều | Tuấn, Hùng, Mai
BIỂN: KHU CÔNG NGHIỆP AN PHÚ
KỂ: Tan ca, ba đứa đứng trước cổng xưởng, bụng kêu còn to hơn còi xe.
Mai (ngơ ngác, chỉ tay): Ăn gì trước đã, đói quá rồi!
Hùng (cười): Quán cơm đầu ngõ, anh bao hết!
Tuấn (ngạc nhiên): Thật không? Hôm qua mày còn vay tao năm chục!
Hùng (lo lắng): Ờ thì… nay có tiền tăng ca mà.
[Tuấn: khoanh tay]
Tuấn (tức giận): Tiền tăng ca của mày, tổ trưởng trừ hết rồi!
Hùng (hốt hoảng): Hả? Sao anh biết?
Mai (ngạc nhiên, che miệng): Trời đất, vậy ai bao cơm đây?

CẢNH: quán cơm, chiều | Tuấn, Hùng, Mai
BIỂN: QUÁN CƠM BÀ TƯ
KỂ: Cuối cùng, bà Tư cho ba đứa ăn chịu, ghi sổ cuối tháng.
Hùng (cười, vẫy tay): Bà Tư là nhất! Mai con trả gấp đôi!
Mai (cười): Trả gấp đôi thì tháng sau lại ăn chịu tiếp.
Tuấn (cười, kéo tay): Ăn nhanh còn về, mai ca sớm đó!

CẢNH: phòng trọ, đêm | Hùng, Tuấn
KỂ: Tối đó, Hùng ngồi tính lại từng đồng, quyết không báo anh nữa.
Hùng (buồn): Anh Tuấn, mai em đi làm sớm bù lại.
Tuấn (ấm áp): Ừ, anh em mình cùng cố.

KẾT: Ví rỗng mà bụng no, | tình anh em vẫn đầy!
NGUỒN: Kịch bản mẫu của Xưởng video.`,
  },
  ve_tay: {
    label: "Mẫu: 3 điều trước khi đi du học",
    script: `TIÊU ĐỀ: 3 điều cần chuẩn bị trước khi đi du học
NGUỒN: Kinh nghiệm du học sinh chia sẻ

Đi du học | chuẩn bị gì trước?
Đi du học không chỉ là đậu visa. Chuẩn bị kỹ ba điều này, những tháng đầu sẽ nhẹ nhàng hơn nhiều.

1. Tiếng thật vững | trước khi bay
Ngôn ngữ là chìa khóa. Học chắc tiếng trước khi đi, bạn sẽ tự tin hơn khi học và làm thêm.

2. Tiền dự phòng | ít nhất 3 tháng
Hãy để dành khoản dự phòng cho ba tháng đầu: tiền nhà, ăn uống và những khoản phát sinh.

3. Giấy tờ | chụp sao lưu hết
Chụp và lưu bản sao mọi giấy tờ quan trọng lên điện thoại và email, phòng khi thất lạc.

Bạn chuẩn bị đến đâu rồi? | Bình luận nhé!
Bạn đang chuẩn bị điều nào nhất? Bình luận chia sẻ với mọi người nhé.`,
  },
};

export const PROMPTS: Record<Kind, string> = {
  anime: `Hãy viết cho tôi một kịch bản phim hoạt hình ngắn tiếng Việt (45–75 giây) theo đúng định dạng sau, chỉ trả về kịch bản, không giải thích:

TÊN: <tên phim>
NHẠC: nhẹ
VAI: Tên1 = mô tả ngắn; Tên2 = mô tả ngắn
CẢNH: <nơi chốn>, sáng|chiều|đêm | Tên1, Tên2
[Tên1: cử chỉ, nét mặt]
KỂ: <lời kể>
Tên1 (nét mặt): <lời thoại ngắn dưới 18 từ>
KẾT: <chữ to> | <chữ nhỏ>

Nơi chốn chỉ dùng: phòng trọ, bếp nhà quê, sân nhà quê, cổng làng, đường làng, chợ quê, bến sông, rừng, sân bay, chuyến tàu đêm, xưởng, ký túc xá, quán cà phê, văn phòng, trường học, thành phố đêm, biển, nhà tranh, phòng khách, bệnh viện, công viên.
Cử chỉ/nét mặt chỉ dùng: cười, buồn, khóc, ngạc nhiên, lo, mệt, thở dài, vẫy tay, gọi điện, ôm, đi, chạy, ăn, làm việc, lau mồ hôi, che miệng, gật đầu, lắc đầu, chống nạnh, nhảy mừng, quỳ, ôm đầu, đưa tay, ấm áp, hiền.
Viết 4–7 cảnh, mở đầu cuốn hút, kết đọng lại. Ý tưởng của tôi là: `,
  kich_tinh: `Hãy viết cho tôi kịch bản phim ngắn kịch tính tiếng Việt (tổng tài / trọng sinh / gia đình), 45–60 giây, theo đúng định dạng sau, chỉ trả về kịch bản:

TÊN: <tên phim> — Tập 1
NHẠC: kịch tính
VAI: Tên1 = mô tả; Tên2 = mô tả
CẢNH: <nơi chốn>, đêm | Tên1, Tên2
KỂ: <lời kể gay cấn>
Tên1 (nét mặt): <thoại ngắn, sắc>
KẾT: <câu bỏ lửng tập sau> | <chữ nhỏ>

Nơi chốn chỉ dùng: văn phòng, phòng khách, thành phố đêm, quán cà phê, bệnh viện, sân bay, phòng trọ, công viên, biển.
Cử chỉ/nét mặt chỉ dùng: cười, buồn, khóc, ngạc nhiên, lo, mệt, thở dài, gọi điện, ôm, đi, chạy, chống nạnh, gật đầu, lắc đầu, che miệng, ngạc nhiên.
4–6 cảnh, có một cú twist cuối. Ý tưởng của tôi là: `,
  ke_chuyen: `Hãy viết cho tôi kịch bản kể chuyện người que tiếng Việt (45–75 giây) theo công thức 30% hài, 30% kiến thức thật, 40% tình người, đúng định dạng sau, chỉ trả về kịch bản:

TÊN: <tên phim>
NHẠC: nhẹ
VAI: Tên1 = mô tả; Tên2 = mô tả
CẢNH: <nơi chốn>, sáng|chiều|đêm | Tên1, Tên2
[Tên1: cử chỉ, nét mặt]
KỂ: <lời kể>
Tên1 (nét mặt): <thoại ngắn>
BẢNG: <tiêu đề> | ghi chú: <ghi chú>
+ <khoản> = <số>
KẾT: <chữ to> | <chữ nhỏ>

Nơi chốn chỉ dùng: phòng trọ, bếp nhà quê, sân nhà quê, cổng làng, đường làng, chợ quê, bến sông, rừng, sân bay, quán cà phê, văn phòng, trường học, thành phố đêm, biển, công viên, xưởng, chuyến tàu đêm.
Cử chỉ chỉ dùng: cười, buồn, khóc, ngạc nhiên, lo, mệt, thở dài, vẫy tay, gọi điện, ôm, đi, chạy, ăn, làm việc, lau mồ hôi, che miệng, gật đầu, lắc đầu, nhảy mừng.
Ý tưởng của tôi là: `,
  ke_2d: `Hãy viết cho tôi kịch bản kể chuyện 2D hài hước tiếng Việt (nhân vật đầu to mắt tròn, bong bóng thoại, kiểu truyện công nhân khu công nghiệp đăng TikTok), 45–75 giây, theo đúng định dạng sau, chỉ trả về kịch bản:

TÊN: <tiêu đề tập kiểu giật tít nhưng đúng nội dung>
TẬP: 1
NHẠC: nhẹ
VAI: Tên1 = mô tả ngắn; Tên2 = mô tả ngắn; Tên3 = mô tả ngắn
CẢNH: <nơi chốn>, sáng|chiều|đêm | Tên1, Tên2, Tên3
BIỂN: <chữ biển hiệu lớn của cảnh, ví dụ KHU CÔNG NGHIỆP AN PHÚ>
KỂ: <lời kể ngắn>
Tên1 (nét mặt, cử chỉ): <thoại ngắn dưới 14 từ>
KẾT: <chữ to> | <chữ nhỏ>

Nơi chốn chỉ dùng: cổng khu công nghiệp, xưởng, phòng trọ, quán cơm, quán cà phê, đường phố, chợ quê, sân nhà quê, văn phòng, lớp học, trường học, công viên, bến sông.
Nét mặt/cử chỉ chỉ dùng: ngơ ngác, ngạc nhiên, tức giận, cười, buồn, khóc, lo lắng, hốt hoảng, chỉ tay, kéo tay, khoanh tay, vẫy tay, che miệng, chống nạnh, nhảy mừng, ôm đầu.
Viết 3–5 cảnh, thoại hài, có một cú twist nhỏ, kết ấm áp. Ý tưởng của tôi là: `,
  ve_tay: `Hãy viết cho tôi kịch bản video vẽ tay kiến thức tiếng Việt theo đúng định dạng sau, chỉ trả về kịch bản. Chỉ dùng thông tin chính thức, ghi nguồn, không bịa số liệu:

TIÊU ĐỀ: <tiêu đề>
NGUỒN: <nguồn>

<chữ to tối đa 18 ký tự> | <chữ nhỏ>
<câu lời đọc>
<câu lời đọc>

1. <ý một> | <chữ nhỏ>
<câu lời đọc>

2. <ý hai> | <chữ nhỏ>
<câu lời đọc>

Bạn nghĩ sao? | Bình luận nhé!
<câu kêu gọi cuối>

Mỗi ô cách nhau một dòng trống, tổng 5–7 ô. Chủ đề của tôi là: `,
};
