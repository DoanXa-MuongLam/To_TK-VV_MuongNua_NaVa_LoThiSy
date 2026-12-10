// Tiện ích tính toán, định dạng tiền tệ, không dấu, VietQR và đọc số thành chữ tiếng Việt

window.VbspUtils = (function () {
  function removeVietnameseTones(str) {
    if (!str) return "";
    return String(str)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .replace(/\s+/g, " ")
      .trim();
  }

  function formatVND(amount, withUnit = true) {
    const num = Math.round(Number(amount) || 0);
    const formatted = num.toLocaleString("vi-VN");
    return withUnit ? formatted + " đ" : formatted;
  }

  function roundUpToThousand(amount) {
    const num = Math.max(0, Number(amount) || 0);
    if (num === 0) return 0;
    return Math.ceil(num / 1000) * 1000;
  }

  function isLeaderExemptHousehold(h) {
    if (!h) return false;
    const normName = removeVietnameseTones(h.hoTen).toLowerCase();
    return (
      normName === "lo thi sy" ||
      String(h.maKhachHang || "").toUpperCase() === "KH0138714-56" ||
      String(h.soTaiKhoanTienGui || "").trim() === "0011152517"
    );
  }

  function getDefaultSavingsForHousehold(h) {
    const monVay = Array.isArray(h && h.monVay) ? h.monVay : [];
    const tongDuNo = monVay.reduce((sum, m) => sum + (Number(m.duNo) || 0), 0);
    if (tongDuNo === 0 && !isLeaderExemptHousehold(h)) {
      return 0;
    }
    return window.VBSP_GROUP_INFO.defaultSavings;
  }

  function isPaidStatus(status) {
    return (
      status === "paid_vbsp" ||
      status === "paid_leader" ||
      status === "paid_leader_qr" ||
      status === "paid_leader_cash"
    );
  }

  function computeHouseholdTotals(h) {
    const monVay = Array.isArray(h.monVay) ? h.monVay : [];
    const tongDuNo = monVay.reduce((sum, m) => sum + (Number(m.duNo) || 0), 0);
    const tongLai = monVay.reduce((sum, m) => sum + (Number(m.laiThangNay) || 0), 0);
    const isLeaderExempt = isLeaderExemptHousehold(h);
    const defaultSavings = getDefaultSavingsForHousehold(h);
    const tienTietKiem =
      h.tienTietKiem !== undefined && h.tienTietKiem !== null
        ? Math.max(0, Number(h.tienTietKiem) || 0)
        : defaultSavings;
    const tongGoc = tongLai + tienTietKiem;
    const tongLamTron = roundUpToThousand(tongGoc);
    const chenhLechLamTron = tongLamTron - tongGoc;
    const isZeroDebtNoCollect = tongDuNo === 0 && !isLeaderExempt && tienTietKiem === 0 && tongLai === 0;

    const dot2Deposits = Array.isArray(h.dot2Deposits) ? h.dot2Deposits : [];
    const tienTietKiemDot2 = dot2Deposits.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
    const isPaidDot1 = isPaidStatus(h.paymentStatus);
    const isPaidDot2 = dot2Deposits.length > 0;
    const paidDot1Total = isPaidDot1 ? (h.paidAmount !== null && h.paidAmount !== undefined ? Number(h.paidAmount) : tongLamTron) : 0;
    const tongTietKiemThucThu = (isPaidDot1 ? tienTietKiem : 0) + tienTietKiemDot2;
    const tongTietKiemDuKien = tienTietKiem + tienTietKiemDot2;
    const tongThucThu = paidDot1Total + tienTietKiemDot2;

    return {
      tongDuNo,
      tongLai,
      tienTietKiem,
      tongGoc,
      tongLamTron,
      chenhLechLamTron,
      isLeaderExempt,
      isZeroDebtNoCollect,
      isPaidDot1,
      isPaidDot2,
      dot2Deposits,
      tienTietKiemDot2,
      tongTietKiemThucThu,
      tongTietKiemDuKien,
      paidDot1Total,
      tongThucThu
    };
  }

  function buildVbspQrUrl(household, period, amountRounded, useBinFallback = false, customMemo = null) {
    const cleanName = removeVietnameseTones(household.hoTen);
    const addInfo = customMemo || `${cleanName} nop lai va tiet kiem thang ${period}`;
    const accountName = cleanName.toUpperCase();
    const bankKey = useBinFallback ? "999888" : "VBSP";
    const acc = String(household.soTaiKhoanTienGui || "").trim();
    const params = new URLSearchParams({
      amount: String(amountRounded),
      addInfo: addInfo,
      accountName: accountName
    });
    return {
      url: `https://img.vietqr.io/image/${bankKey}-${acc}-compact2.png?${params.toString()}`,
      addInfo,
      accountName,
      accountNo: acc,
      bankCode: "VBSP",
      bankBin: "999888"
    };
  }

  function buildLeaderQrUrl(household, amountRounded, customMemo = null) {
    const leader = window.VBSP_GROUP_INFO.taiKhoanToTruong;
    const cleanName = removeVietnameseTones(household.hoTen);
    const addInfo = customMemo || `Thu ho ${cleanName} to ${window.VBSP_GROUP_INFO.maTo}`;
    const params = new URLSearchParams({
      amount: String(amountRounded),
      addInfo: addInfo,
      accountName: leader.accountNameNoAccent
    });
    return {
      url: `https://img.vietqr.io/image/${leader.bankBin}-${leader.accountNo}-compact2.png?${params.toString()}`,
      addInfo,
      accountName: leader.accountName,
      accountNo: leader.accountNo,
      bankCode: leader.bankCode,
      bankBin: leader.bankBin
    };
  }

  function buildDot2VbspQrUrl(household, period, amountRounded, useBinFallback = false) {
    const cleanName = removeVietnameseTones(household.hoTen);
    const memo = `${cleanName} nop them tiet kiem dot 2 thang ${period}`;
    return buildVbspQrUrl(household, period, amountRounded, useBinFallback, memo);
  }

  function buildDot2LeaderQrUrl(household, amountRounded) {
    const cleanName = removeVietnameseTones(household.hoTen);
    const memo = `Thu ho ${cleanName} TK dot 2 to ${window.VBSP_GROUP_INFO.maTo}`;
    return buildLeaderQrUrl(household, amountRounded, memo);
  }

  function formatTimeOnlyVN(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return "";
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${min}`;
  }

  function getNextPeriod(periodStr) {
    const match = String(periodStr || "").match(/^(\d{1,2})\/(\d{4})$/);
    if (!match) return "01/2027";
    let m = parseInt(match[1], 10);
    let y = parseInt(match[2], 10);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    return String(m).padStart(2, "0") + "/" + String(y);
  }

  function formatDateTimeVN(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
  }

  // Đọc số tiền bằng chữ tiếng Việt chuẩn cho Biên lai Mẫu 01/BL
  const DIGITS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];

  function readThreeDigits(num, showZeroHundred) {
    const hundred = Math.floor(num / 100);
    const ten = Math.floor((num % 100) / 10);
    const unit = num % 10;
    let res = "";

    if (hundred > 0 || showZeroHundred) {
      res += DIGITS[hundred] + " trăm";
      if (ten === 0 && unit > 0) res += " linh";
    }
    if (ten > 1) {
      res += (res ? " " : "") + DIGITS[ten] + " mươi";
      if (unit === 1) res += " mốt";
      else if (unit === 4) res += " tư";
      else if (unit === 5) res += " lăm";
      else if (unit > 0) res += " " + DIGITS[unit];
    } else if (ten === 1) {
      res += (res ? " " : "") + "mười";
      if (unit === 5) res += " lăm";
      else if (unit > 0) res += " " + DIGITS[unit];
    } else if (ten === 0 && unit > 0) {
      res += (res ? " " : "") + DIGITS[unit];
    }
    return res.trim();
  }

  function numberToVietnameseWords(amount) {
    const num = Math.round(Number(amount) || 0);
    if (num === 0) return "Không đồng";
    const units = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ"];
    let remaining = num;
    const groups = [];
    while (remaining > 0) {
      groups.push(remaining % 1000);
      remaining = Math.floor(remaining / 1000);
    }
    const parts = [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if (g > 0) {
        const showZeroHundred = i < groups.length - 1;
        const text = readThreeDigits(g, showZeroHundred);
        parts.push(text + (units[i] ? " " + units[i] : ""));
      }
    }
    const sentence = parts.join(" ").replace(/\s+/g, " ").trim();
    return sentence.charAt(0).toUpperCase() + sentence.slice(1) + " đồng chẵn";
  }

  function parseCurrencyNumber(val) {
    if (typeof val === "number") return isNaN(val) ? 0 : Math.round(val);
    if (!val) return 0;
    const cleaned = String(val).replace(/[^\d]/g, "");
    return cleaned ? parseInt(cleaned, 10) : 0;
  }

  return {
    removeVietnameseTones,
    formatVND,
    roundUpToThousand,
    isLeaderExemptHousehold,
    getDefaultSavingsForHousehold,
    isPaidStatus,
    computeHouseholdTotals,
    buildVbspQrUrl,
    buildLeaderQrUrl,
    buildDot2VbspQrUrl,
    buildDot2LeaderQrUrl,
    getNextPeriod,
    formatDateTimeVN,
    formatTimeOnlyVN,
    numberToVietnameseWords,
    parseCurrencyNumber
  };
})();
