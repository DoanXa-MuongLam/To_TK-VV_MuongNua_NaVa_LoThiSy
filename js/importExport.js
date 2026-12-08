// Nhập Bảng kê (Excel / CSV / PDF) và Xuất Báo cáo tổng hợp / File Excel mẫu

window.VbspImportExport = (function () {
  const {
    removeVietnameseTones,
    getDefaultSavingsForHousehold,
    isPaidStatus,
    computeHouseholdTotals,
    parseCurrencyNumber,
    formatDateTimeVN
  } = window.VbspUtils;

  const LOAN_PROGRAMS = ["GQVL", "NSVSMT", "DTTSMN", "HSXVKK", "HTN", "HCN", "NHNTQ"];

  function getStatusLabel(h) {
    if (!h.paymentStatus || h.paymentStatus === "unpaid") {
      const calc = computeHouseholdTotals(h);
      if (calc.isZeroDebtNoCollect) return "Đã hết dư nợ - Không thu";
      return "Chưa nộp";
    }
    if (h.paymentStatus === "paid_vbsp") {
      return h.reconciled ? "Đã nộp QR VBSP (Đã đối soát)" : "Đã nộp QR VBSP (Chờ đối soát)";
    }
    if (h.paymentStatus === "paid_leader_qr") return "Đã nộp (CK qua Tổ trưởng Agribank)";
    if (h.paymentStatus === "paid_leader_cash") return "Đã nộp (Tổ trưởng thu tiền mặt)";
    if (h.paymentStatus === "paid_leader") return "Đã nộp (Qua Tổ trưởng)";
    return "Chưa nộp";
  }

  // 1. Tải file Excel mẫu (đổ sẵn danh sách hiện tại để tiện cập nhật tháng mới)
  function downloadExcelTemplate(households, nextPeriod) {
    if (!window.XLSX) {
      alert("Thư viện Excel chưa sẵn sàng. Vui lòng kiểm tra kết nối mạng.");
      return;
    }

    const rows = [];
    households.forEach((h) => {
      const loans = h.monVay && h.monVay.length > 0 ? h.monVay : [null];
      loans.forEach((loan, idx) => {
        rows.push({
          "STT": h.stt,
          "Họ tên khách hàng": h.hoTen,
          "Mã khách hàng": h.maKhachHang,
          "Số tài khoản tiền gửi": h.soTaiKhoanTienGui,
          "Mã món vay": loan ? loan.maMonVay : "",
          "Chương trình": loan ? loan.chuongTrinh : "",
          "Dư nợ": loan ? loan.duNo : 0,
          "Hạn trả": loan ? loan.hanTra : "",
          "Lãi tháng này": loan ? loan.laiThangNay : 0,
          "Số dư tiền gửi kỳ trước": idx === 0 ? h.soDuKyTruoc : ""
        });
      });
    });

    const ws = window.XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
      { wch: 6 },
      { wch: 22 },
      { wch: 16 },
      { wch: 20 },
      { wch: 15 },
      { wch: 14 },
      { wch: 15 },
      { wch: 10 },
      { wch: 15 },
      { wch: 22 }
    ];

    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, "Bang_Ke_Mau_13TD");
    const safePeriod = String(nextPeriod || "Moi").replace(/\//g, "_");
    window.XLSX.writeFile(wb, `Mau_Bang_Ke_Thu_Lai_13TD_T${safePeriod}.xlsx`);
  }

  // 2. Xuất Báo cáo tổng hợp cuối tháng ra Excel để đối chiếu ngân hàng
  function exportMonthlyReport(households, period) {
    if (!window.XLSX) {
      alert("Thư viện Excel chưa sẵn sàng. Vui lòng kiểm tra kết nối mạng.");
      return;
    }

    const info = window.VBSP_GROUP_INFO;
    const summaryHeader = [
      ["NGÂN HÀNG CHÍNH SÁCH XÃ HỘI - " + info.donVi.toUpperCase()],
      [`BÁO CÁO TỔNG HỢP THU LÃI VÀ TIỀN GỬI TIẾT KIỆM - KỲ THÁNG ${period}`],
      [`Tổ TK&VV: ${info.maTo} | Hội quản lý: ${info.hoiQuanLy} | Tổ trưởng: ${info.toTruong} | Địa chỉ: ${info.diaChi}`],
      []
    ];

    const colHeaders = [
      "STT",
      "Họ tên khách hàng",
      "Mã khách hàng",
      "Số TK tiền gửi VBSP",
      "Số món vay",
      "Tổng dư nợ (đ)",
      "Số dư TK kỳ trước (đ)",
      "Lãi tháng này (đ)",
      "Tiền gửi TK Đợt 1 (đ)",
      "Nộp thêm TK Đợt 2 (đ)",
      "Tổng TK thực thu (đ)",
      "Tổng phải nộp Đợt 1 gốc (đ)",
      "Tổng Đợt 1 làm tròn (đ)",
      "Trạng thái nộp",
      "Tổng tiền thực thu Đợt 1+2 (đ)",
      "Thời gian xác nhận",
      "Ghi chú"
    ];

    let sumDuNo = 0;
    let sumSoDuTruoc = 0;
    let sumLai = 0;
    let sumTK1 = 0;
    let sumTK2 = 0;
    let sumTKThucThu = 0;
    let sumGoc = 0;
    let sumLamTron = 0;
    let sumThucThu = 0;
    let paidVbspCount = 0;
    let paidVbspAmount = 0;
    let paidLeaderQrCount = 0;
    let paidLeaderQrAmount = 0;
    let paidLeaderCashCount = 0;
    let paidLeaderCashAmount = 0;
    let collectibleCount = 0;
    let exemptZeroDebtCount = 0;

    const dataRows = households.map((h) => {
      const calc = computeHouseholdTotals(h);
      const isPaid = calc.isPaidDot1;
      const actualPaidTotal = calc.tongThucThu;

      if (calc.isZeroDebtNoCollect && !isPaid) {
        exemptZeroDebtCount += 1;
      } else {
        collectibleCount += 1;
      }

      sumDuNo += calc.tongDuNo;
      sumSoDuTruoc += Number(h.soDuKyTruoc) || 0;
      sumLai += calc.tongLai;
      sumTK1 += calc.tienTietKiem;
      sumTK2 += calc.tienTietKiemDot2;
      sumTKThucThu += calc.tongTietKiemThucThu;
      sumGoc += calc.tongGoc;
      sumLamTron += calc.tongLamTron;
      sumThucThu += actualPaidTotal;

      if (h.paymentStatus === "paid_vbsp") {
        paidVbspCount += 1;
        paidVbspAmount += calc.paidDot1Total;
      } else if (h.paymentStatus === "paid_leader_qr" || h.paymentStatus === "paid_leader") {
        paidLeaderQrCount += 1;
        paidLeaderQrAmount += calc.paidDot1Total;
      } else if (h.paymentStatus === "paid_leader_cash") {
        paidLeaderCashCount += 1;
        paidLeaderCashAmount += calc.paidDot1Total;
      }

      // Cộng dồn tiền Đợt 2 vào kênh tương ứng trong đối chiếu
      (calc.dot2Deposits || []).forEach((d) => {
        const amt = Number(d.amount) || 0;
        if (d.method === "paid_vbsp") paidVbspAmount += amt;
        else if (d.method === "paid_leader_qr") paidLeaderQrAmount += amt;
        else paidLeaderCashAmount += amt;
      });

      return [
        h.stt,
        h.hoTen,
        h.maKhachHang,
        h.soTaiKhoanTienGui,
        (h.monVay || []).length,
        calc.tongDuNo,
        Number(h.soDuKyTruoc) || 0,
        calc.tongLai,
        calc.tienTietKiem,
        calc.tienTietKiemDot2,
        calc.tongTietKiemThucThu,
        calc.tongGoc,
        calc.tongLamTron,
        getStatusLabel(h),
        actualPaidTotal,
        h.paidAt ? formatDateTimeVN(h.paidAt) : "",
        h.note || ""
      ];
    });

    const totalPaidCount = paidVbspCount + paidLeaderQrCount + paidLeaderCashCount;

    const totalRow = [
      "",
      "TỔNG CỘNG (" + households.length + " hộ)",
      "",
      "",
      households.reduce((s, h) => s + (h.monVay || []).length, 0),
      sumDuNo,
      sumSoDuTruoc,
      sumLai,
      sumTK1,
      sumTK2,
      sumTKThucThu,
      sumGoc,
      sumLamTron,
      `Đã nộp: ${totalPaidCount}/${collectibleCount} hộ cần thu (${exemptZeroDebtCount} hộ hết dư nợ không thu)`,
      sumThucThu,
      "",
      ""
    ];

    const reconRows = [
      [],
      ["ĐỐI CHIẾU NGUỒN THU (ĐỢT 1 + ĐỢT 2)"],
      ["Tổng số hộ trong Tổ:", `${households.length} hộ (${collectibleCount} hộ thu kỳ này, ${exemptZeroDebtCount} hộ hết dư nợ không thu)`],
      ["1. QR vào TK tiền gửi VBSP:", `${paidVbspCount} hộ Đợt 1 (+ Đợt 2 nếu có)`, paidVbspAmount],
      ["2. CK qua Tổ trưởng (Agribank):", `${paidLeaderQrCount} hộ Đợt 1 (+ Đợt 2 nếu có)`, paidLeaderQrAmount],
      ["3. Tổ trưởng thu tiền mặt trực tiếp:", `${paidLeaderCashCount} hộ Đợt 1 (+ Đợt 2 nếu có)`, paidLeaderCashAmount],
      ["Tổng thực thu toàn Tổ (Đợt 1 + Đợt 2):", `${totalPaidCount} hộ hoàn thành`, sumThucThu],
      ["Còn chưa thu Đợt 1 (dự kiến làm tròn):", `${Math.max(0, collectibleCount - totalPaidCount)} hộ`, Math.max(0, sumLamTron - (sumThucThu - sumTK2))]
    ];

    const aoa1 = [...summaryHeader, colHeaders, ...dataRows, totalRow, ...reconRows];
    const ws1 = window.XLSX.utils.aoa_to_sheet(aoa1);
    ws1["!cols"] = [
      { wch: 6 },
      { wch: 22 },
      { wch: 15 },
      { wch: 18 },
      { wch: 10 },
      { wch: 16 },
      { wch: 18 },
      { wch: 15 },
      { wch: 16 },
      { wch: 16 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 30 },
      { wch: 20 },
      { wch: 18 },
      { wch: 22 }
    ];

    // Sheet 2: Chi tiết món vay + Thống kê theo chương trình
    const loanRows = [
      ["CHI TIẾT CÁC MÓN VAY THEO MẪU 13/TD - KỲ THÁNG " + period],
      [],
      ["STT Hộ", "Họ tên khách hàng", "Mã khách hàng", "Số TK tiền gửi", "Mã món vay", "Chương trình", "Dư nợ (đ)", "Hạn trả", "Lãi tháng này (đ)", "Trạng thái hộ"]
    ];
    const progMap = {};
    households.forEach((h) => {
      (h.monVay || []).forEach((m) => {
        loanRows.push([
          h.stt,
          h.hoTen,
          h.maKhachHang,
          h.soTaiKhoanTienGui,
          m.maMonVay,
          m.chuongTrinh,
          m.duNo,
          m.hanTra || "",
          m.laiThangNay,
          getStatusLabel(h)
        ]);
        if (!progMap[m.chuongTrinh]) {
          progMap[m.chuongTrinh] = { count: 0, duNo: 0, lai: 0 };
        }
        progMap[m.chuongTrinh].count += 1;
        progMap[m.chuongTrinh].duNo += Number(m.duNo) || 0;
        progMap[m.chuongTrinh].lai += Number(m.laiThangNay) || 0;
      });
    });

    loanRows.push([]);
    loanRows.push(["TỔNG HỢP THEO CHƯƠNG TRÌNH TÍN DỤNG"]);
    loanRows.push(["Chương trình", "Tên chương trình", "Số món vay", "Tổng dư nợ (đ)", "Tổng lãi phải thu (đ)"]);
    Object.keys(progMap).forEach((code) => {
      loanRows.push([
        code,
        window.VBSP_PROGRAM_NAMES[code] || code,
        progMap[code].count,
        progMap[code].duNo,
        progMap[code].lai
      ]);
    });

    const ws2 = window.XLSX.utils.aoa_to_sheet(loanRows);
    ws2["!cols"] = [
      { wch: 8 },
      { wch: 22 },
      { wch: 16 },
      { wch: 18 },
      { wch: 15 },
      { wch: 14 },
      { wch: 16 },
      { wch: 10 },
      { wch: 16 },
      { wch: 24 }
    ];

    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws1, "Tong_Hop_Thu");
    window.XLSX.utils.book_append_sheet(wb, ws2, "Chi_Tiet_Mon_Vay");

    const safePeriod = String(period).replace(/\//g, "_");
    window.XLSX.writeFile(wb, `Bao_Cao_Thu_Lai_TK_To_${info.maTo}_T${safePeriod}.xlsx`);
  }

  // Chuẩn hóa tên cột để nhận diện linh hoạt file Excel/CSV
  function normalizeHeaderKey(key) {
    return removeVietnameseTones(String(key || "")).toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function findColValue(row, candidates) {
    const keys = Object.keys(row);
    for (const k of keys) {
      const nk = normalizeHeaderKey(k);
      for (const c of candidates) {
        if (nk === c || nk.includes(c)) {
          return row[k];
        }
      }
    }
    return undefined;
  }

  // 3. Phân tích file Excel / CSV
  async function parseExcelOrCsvFile(file) {
    if (!window.XLSX) {
      throw new Error("Thư viện đọc Excel chưa tải xong. Vui lòng thử lại.");
    }
    const data = await file.arrayBuffer();
    const workbook = window.XLSX.read(data, { type: "array" });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const jsonRows = window.XLSX.utils.sheet_to_json(sheet, { defval: "" });

    if (!jsonRows || jsonRows.length === 0) {
      throw new Error("File không có dữ liệu hoặc sai cấu trúc bảng.");
    }

    // Gom nhóm các dòng theo Mã KH hoặc Số TK tiền gửi (hỗ trợ cả nhiều dòng món vay cho 1 hộ)
    const groupedMap = new Map();
    let currentKey = null;

    jsonRows.forEach((rawRow, index) => {
      const hoTen = String(findColValue(rawRow, ["hotenkhachhang", "hoten", "khachhang", "tenho"]) || "").trim();
      const maKH = String(findColValue(rawRow, ["makhachhang", "makh"]) || "").trim();
      const soTK = String(findColValue(rawRow, ["sotaikhoantiengui", "sotaikhoan", "tk105", "taikhoantiengui", "sotk"]) || "").trim();
      const chuongTrinh = String(findColValue(rawRow, ["chuongtrinh", "ct"]) || "").trim().toUpperCase();
      const maMonVay = String(findColValue(rawRow, ["mamonvay", "monvay"]) || "").trim();
      const duNo = parseCurrencyNumber(findColValue(rawRow, ["duno", "sodu"]));
      const hanTra = String(findColValue(rawRow, ["hantra", "denhan", "ngaydenhan"]) || "").trim();
      const laiThangNay = parseCurrencyNumber(findColValue(rawRow, ["laithangnay", "tienlai", "lai"]));
      const soDuKyTruocRaw = findColValue(rawRow, ["sodutienguikytruoc", "sodukytruoc", "sotkkytruoc"]);
      const sttRaw = findColValue(rawRow, ["stt", "tt"]);

      // Bỏ qua các dòng tiêu đề tổng hợp cuối bảng
      const lowerName = removeVietnameseTones(hoTen).toLowerCase();
      if (lowerName.includes("tong cong") || LOAN_PROGRAMS.includes(hoTen.toUpperCase())) {
        return;
      }

      // Hỗ trợ định dạng Mẫu 13/TD thô (cột Chương trình = "105" là dòng TK tiền gửi)
      const isDeposit105Row = chuongTrinh === "105";
      const resolvedTK = isDeposit105Row && maMonVay && !soTK ? maMonVay : soTK;

      const key = maKH || resolvedTK || (hoTen ? `NAME:${removeVietnameseTones(hoTen).toLowerCase()}` : null);
      if (key) {
        currentKey = key;
      }
      if (!currentKey) return;

      if (!groupedMap.has(currentKey)) {
        groupedMap.set(currentKey, {
          stt: parseInt(sttRaw, 10) || groupedMap.size + 1,
          hoTen: hoTen || `Khách hàng #${index + 1}`,
          maKhachHang: maKH,
          soTaiKhoanTienGui: resolvedTK,
          soDuKyTruoc: soDuKyTruocRaw !== "" && soDuKyTruocRaw !== undefined ? parseCurrencyNumber(soDuKyTruocRaw) : undefined,
          monVay: []
        });
      } else {
        const existing = groupedMap.get(currentKey);
        if (hoTen && !existing.hoTen) existing.hoTen = hoTen;
        if (maKH && !existing.maKhachHang) existing.maKhachHang = maKH;
        if (resolvedTK && !existing.soTaiKhoanTienGui) existing.soTaiKhoanTienGui = resolvedTK;
        if (soDuKyTruocRaw !== "" && soDuKyTruocRaw !== undefined && existing.soDuKyTruoc === undefined) {
          existing.soDuKyTruoc = parseCurrencyNumber(soDuKyTruocRaw);
        }
      }

      const target = groupedMap.get(currentKey);
      if (!isDeposit105Row && (maMonVay || (chuongTrinh && chuongTrinh !== "105") || duNo > 0 || laiThangNay > 0)) {
        target.monVay.push({
          maMonVay: maMonVay || "",
          chuongTrinh: chuongTrinh || "GQVL",
          duNo: duNo,
          hanTra: hanTra,
          laiThangNay: laiThangNay
        });
      }
    });

    const parsed = Array.from(groupedMap.values());
    if (parsed.length === 0) {
      throw new Error("Không nhận diện được dòng hộ vay nào. Vui lòng dùng file Excel mẫu của hệ thống.");
    }
    return parsed;
  }

  // 4. Phân tích file PDF Mẫu 13/TD (nếu PDF có text layer)
  async function parsePdfFile(file) {
    if (!window.pdfjsLib) {
      throw new Error("Thư viện đọc PDF chưa sẵn sàng.");
    }
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;

    let allLines = [];
    let totalTextChars = 0;

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const textContent = await page.getTextContent();
      const items = textContent.items || [];
      totalTextChars += items.reduce((s, it) => s + (it.str || "").trim().length, 0);

      // Nhóm các text item cùng dòng theo tọa độ Y
      const rowsByY = [];
      items.forEach((it) => {
        const str = (it.str || "").trim();
        if (!str) return;
        const x = it.transform[4];
        const y = it.transform[5];
        let found = rowsByY.find((r) => Math.abs(r.y - y) < 6);
        if (!found) {
          found = { y, cells: [] };
          rowsByY.push(found);
        }
        found.cells.push({ x, str });
      });

      rowsByY.sort((a, b) => b.y - a.y);
      rowsByY.forEach((r) => {
        r.cells.sort((a, b) => a.x - b.x);
        allLines.push(r.cells.map((c) => c.str).join(" "));
      });
    }

    if (totalTextChars < 60) {
      throw new Error(
        "File PDF này là bản scan dạng ảnh (không có lớp văn bản để trích xuất tự động). Vui lòng tải lên file Excel (.xlsx/.csv) hoặc bản PDF xuất trực tiếp từ hệ thống VBSP."
      );
    }

    // Phân tích từng dòng text Mẫu 13/TD
    const households = [];
    let current = null;
    const progRegex = new RegExp(`\\b(${LOAN_PROGRAMS.join("|")})\\b`);

    for (const line of allLines) {
      const cleanLine = line.replace(/\s+/g, " ").trim();
      if (!cleanLine) continue;
      if (/tổng cộng/i.test(cleanLine)) break;

      // Dòng có mã 105 + số tài khoản tiền gửi 10 chữ số
      const m105 = cleanLine.match(/(?:^|\s)(\d{1,2})\s+(.+?)\s+105\s+(\d{10})\b(.*)$/);
      if (m105) {
        if (current) households.push(current);
        const stt = parseInt(m105[1], 10);
        const hoTen = m105[2].trim();
        const soTK = m105[3];
        const restNums = (m105[4].match(/[\d.,]+/g) || []).map((n) => parseCurrencyNumber(n));
        const soDuKyTruoc = restNums.length > 0 ? restNums[restNums.length - 1] : 0;
        current = {
          stt,
          hoTen,
          maKhachHang: "",
          soTaiKhoanTienGui: soTK,
          soDuKyTruoc,
          monVay: []
        };
        continue;
      }

      // Dòng món vay
      const progMatch = cleanLine.match(progRegex);
      if (progMatch && current) {
        const chuongTrinh = progMatch[1];
        const afterProg = cleanLine.slice(cleanLine.indexOf(chuongTrinh) + chuongTrinh.length).trim();
        const loanIdMatch = afterProg.match(/(\d{10})/);
        const maMonVay = loanIdMatch ? loanIdMatch[1] : "";
        const dateMatch = afterProg.match(/\b(\d{2}\/\d{2})\b/);
        const hanTra = dateMatch ? dateMatch[1] : "";
        const nums = (afterProg.replace(maMonVay, "").replace(hanTra, "").match(/\d{1,3}(?:[.,]\d{3})+|\b\d+\b/g) || []).map((n) =>
          parseCurrencyNumber(n)
        );
        const duNo = nums.find((n) => n >= 1000000) || 0;
        const laiThangNay = nums.filter((n) => n > 0 && n < 10000000 && n !== duNo)[0] || 0;
        current.monVay.push({
          maMonVay,
          chuongTrinh,
          duNo,
          hanTra,
          laiThangNay
        });
      }
    }
    if (current) households.push(current);

    if (households.length === 0) {
      throw new Error(
        "Không trích xuất được danh sách hộ vay từ file PDF này. Vui lòng kiểm tra định dạng Mẫu 13/TD hoặc sử dụng file Excel mẫu."
      );
    }
    return households;
  }

  // 5. Đối chiếu dữ liệu nhập vào với danh sách hiện tại
  function reconcileImportedRows(currentHouseholds, importedRows) {
    const byMaKH = new Map();
    const bySoTK = new Map();
    const byName = new Map();

    currentHouseholds.forEach((h) => {
      if (h.maKhachHang) byMaKH.set(h.maKhachHang.toUpperCase(), h);
      if (h.soTaiKhoanTienGui) bySoTK.set(h.soTaiKhoanTienGui.trim(), h);
      const normName = removeVietnameseTones(h.hoTen).toLowerCase();
      if (!byName.has(normName)) byName.set(normName, h);
    });

    let matchedByMaKH = 0;
    let matchedBySoTK = 0;
    let matchedByName = 0;
    let newCount = 0;

    const merged = importedRows.map((imp, idx) => {
      let existing = null;
      let matchSource = "new";

      if (imp.maKhachHang && byMaKH.has(imp.maKhachHang.toUpperCase())) {
        existing = byMaKH.get(imp.maKhachHang.toUpperCase());
        matchSource = "maKhachHang";
        matchedByMaKH++;
      } else if (imp.soTaiKhoanTienGui && bySoTK.has(imp.soTaiKhoanTienGui.trim())) {
        existing = bySoTK.get(imp.soTaiKhoanTienGui.trim());
        matchSource = "soTaiKhoanTienGui";
        matchedBySoTK++;
      } else {
        const normName = removeVietnameseTones(imp.hoTen).toLowerCase();
        if (byName.has(normName)) {
          existing = byName.get(normName);
          matchSource = "hoTen";
          matchedByName++;
        } else {
          newCount++;
        }
      }

      const stt = imp.stt || (existing ? existing.stt : idx + 1);
      const resolvedHoTen = imp.hoTen || (existing ? existing.hoTen : "");
      const resolvedMaKH =
        imp.maKhachHang ||
        (existing ? existing.maKhachHang : `KH${window.VBSP_GROUP_INFO.maTo}-${String(stt).padStart(2, "0")}`);
      const resolvedSoTK = imp.soTaiKhoanTienGui || (existing ? existing.soTaiKhoanTienGui : "");
      const resolvedMonVay = imp.monVay || [];
      const defaultSavings = getDefaultSavingsForHousehold({
        hoTen: resolvedHoTen,
        maKhachHang: resolvedMaKH,
        soTaiKhoanTienGui: resolvedSoTK,
        monVay: resolvedMonVay
      });
      const resolvedSavings =
        defaultSavings === 0
          ? 0
          : existing && existing.tienTietKiem > 0
          ? existing.tienTietKiem
          : defaultSavings;

      return {
        stt,
        hoTen: resolvedHoTen,
        maKhachHang: resolvedMaKH,
        soTaiKhoanTienGui: resolvedSoTK,
        soDuKyTruoc: imp.soDuKyTruoc !== undefined ? imp.soDuKyTruoc : (existing ? existing.soDuKyTruoc : 0),
        monVay: resolvedMonVay,
        tienTietKiem: resolvedSavings,
        paymentStatus: "unpaid",
        paidAt: null,
        paidAmount: null,
        reconciled: false,
        dot2Deposits: [],
        note: "",
        _matchSource: matchSource
      };
    });

    return {
      merged,
      stats: {
        totalRows: merged.length,
        matchedByMaKH,
        matchedBySoTK,
        matchedByName,
        newCount,
        totalDuNo: merged.reduce((s, h) => s + computeHouseholdTotals(h).tongDuNo, 0),
        totalLai: merged.reduce((s, h) => s + computeHouseholdTotals(h).tongLai, 0)
      }
    };
  }

  return {
    downloadExcelTemplate,
    exportMonthlyReport,
    parseExcelOrCsvFile,
    parsePdfFile,
    reconcileImportedRows
  };
})();
