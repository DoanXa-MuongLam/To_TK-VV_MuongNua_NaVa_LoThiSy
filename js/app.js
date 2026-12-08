// Ứng dụng Quản lý Thu lãi & Tiền gửi Tiết kiệm - Tổ TK&VV 0138714 (VBSP Sông Mã - Sơn La)
// React 18 + HTM + Tailwind CSS + Lucide Icons + Firebase Realtime Database + LocalStorage

(function () {
  const { useState, useEffect, useMemo, useRef } = React;
  const html = htm.bind(React.createElement);

  const {
    removeVietnameseTones,
    formatVND,
    roundUpToThousand,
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
    numberToVietnameseWords
  } = window.VbspUtils;

  const {
    downloadExcelTemplate,
    exportMonthlyReport,
    parseExcelOrCsvFile,
    parsePdfFile,
    reconcileImportedRows
  } = window.VbspImportExport;

  const FirebaseSync = window.VbspFirebaseSync;

  const GROUP_INFO = window.VBSP_GROUP_INFO;
  const STORAGE_KEY = "vbsp_to_0138714_state_v3";
  const LEGACY_KEYS = ["vbsp_to_0138714_state_v2", "vbsp_to_0138714_state_v1"];
  const ADMIN_AUTH_KEY = "vbsp_to_0138714_admin_auth_v1";
  const ADMIN_USER = "QuyenSy";
  const ADMIN_PASS = "Quyen@sy93";
  const COPYRIGHT_TEXT =
    "© Bản quyền ứng dụng được thiết kế bởi đồng chí LÒ MẠNH QUYỀN - Tổ TK&VV Bản Mường Nưa, Mường Lầm, Sông Mã, Sơn La";

  function getMethodText(method) {
    if (method === "paid_vbsp") return "QR vào TK VBSP";
    if (method === "paid_leader_qr" || method === "paid_leader") return "CK qua Tổ trưởng (Agribank)";
    if (method === "paid_leader_cash") return "Tổ trưởng thu tiền mặt";
    return "Chưa xác nhận";
  }

  function normalizeHouseholdsWithRules(list) {
    const officialByStt = new Map(window.INITIAL_HOUSEHOLDS.map((x) => [x.stt, x]));
    return list.map((h) => {
      const official = officialByStt.get(h.stt);
      const syncedAcc =
        official && h.maKhachHang === official.maKhachHang
          ? official.soTaiKhoanTienGui
          : h.soTaiKhoanTienGui;
      const syncedMonVay = Array.isArray(h.monVay)
        ? h.monVay.map((m) => {
            if (
              h.maKhachHang === "KH0138714-42" &&
              m.maMonVay === "0726980399" &&
              Number(m.duNo) === 99000000
            ) {
              return { ...m, duNo: 90000000 };
            }
            return m;
          })
        : [];
      const candidate = {
        ...h,
        soTaiKhoanTienGui: syncedAcc,
        monVay: syncedMonVay,
        dot2Deposits: Array.isArray(h.dot2Deposits) ? h.dot2Deposits : [],
        reconciled: Boolean(h.reconciled)
      };
      const defaultSav = getDefaultSavingsForHousehold(candidate);
      return {
        ...candidate,
        tienTietKiem:
          defaultSav === 0 ? 0 : h.tienTietKiem !== undefined ? h.tienTietKiem : defaultSav
      };
    });
  }

  function buildDefaultHouseholds() {
    return window.INITIAL_HOUSEHOLDS.map((h) => ({
      ...h,
      tienTietKiem: getDefaultSavingsForHousehold(h),
      paymentStatus: "unpaid",
      paidAt: null,
      paidAmount: null,
      reconciled: false,
      dot2Deposits: [],
      note: ""
    }));
  }

  function loadInitialState() {
    try {
      const rawV3 = localStorage.getItem(STORAGE_KEY);
      if (rawV3) {
        const parsed = JSON.parse(rawV3);
        if (parsed && Array.isArray(parsed.households) && parsed.households.length > 0) {
          return {
            currentPeriod: parsed.currentPeriod || GROUP_INFO.initialPeriod,
            households: normalizeHouseholdsWithRules(parsed.households),
            archivedPeriods: parsed.archivedPeriods || {},
            activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : []
          };
        }
      }

      for (const oldKey of LEGACY_KEYS) {
        const rawOld = localStorage.getItem(oldKey);
        if (rawOld) {
          const parsedOld = JSON.parse(rawOld);
          if (parsedOld && Array.isArray(parsedOld.households) && parsedOld.households.length > 0) {
            return {
              currentPeriod: parsedOld.currentPeriod || GROUP_INFO.initialPeriod,
              households: normalizeHouseholdsWithRules(parsedOld.households),
              archivedPeriods: parsedOld.archivedPeriods || {},
              activityLogs: Array.isArray(parsedOld.activityLogs) ? parsedOld.activityLogs : []
            };
          }
        }
      }
    } catch (e) {
      console.warn("Không thể đọc LocalStorage, dùng dữ liệu mặc định:", e);
    }
    return {
      currentPeriod: GROUP_INFO.initialPeriod,
      households: buildDefaultHouseholds(),
      archivedPeriods: {},
      activityLogs: []
    };
  }

  function Icon({ name, className = "w-5 h-5", strokeWidth = 2 }) {
    const ref = useRef(null);
    useEffect(() => {
      const el = ref.current;
      if (!el || !window.lucide) return;
      const iconDef =
        (window.lucide.icons && window.lucide.icons[name]) || window.lucide[name];
      if (iconDef && typeof window.lucide.createElement === "function") {
        const svg = window.lucide.createElement(iconDef);
        svg.setAttribute("class", className);
        svg.setAttribute("stroke-width", String(strokeWidth));
        el.innerHTML = "";
        el.appendChild(svg);
      }
    }, [name, className, strokeWidth]);

    return html`<span
      ref=${ref}
      className="inline-flex items-center justify-center shrink-0"
      aria-hidden="true"
    ></span>`;
  }

  function CopyButton({ text, label = "Sao chép", onCopied, compact = false }) {
    const [copied, setCopied] = useState(false);

    const handleCopy = (e) => {
      e.stopPropagation();
      if (!text) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(String(text)).then(() => {
          setCopied(true);
          if (onCopied) onCopied(String(text));
          setTimeout(() => setCopied(false), 1800);
        });
      } else {
        const ta = document.createElement("textarea");
        ta.value = String(text);
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        setCopied(true);
        if (onCopied) onCopied(String(text));
        setTimeout(() => setCopied(false), 1800);
      }
    };

    if (compact) {
      return html`
        <button
          type="button"
          onClick=${handleCopy}
          title=${`Sao chép: ${text}`}
          className=${`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
            copied
              ? "bg-emerald-600 text-white"
              : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200"
          }`}
        >
          <${Icon} name=${copied ? "Check" : "Copy"} className="w-3.5 h-3.5" />
          <span>${copied ? "Đã chép" : "Chép"}</span>
        </button>
      `;
    }

    return html`
      <button
        type="button"
        onClick=${handleCopy}
        className=${`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
          copied
            ? "bg-emerald-600 text-white shadow-sm"
            : "bg-slate-100 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 border border-slate-200"
        }`}
      >
        <${Icon} name=${copied ? "Check" : "Copy"} className="w-4 h-4" />
        <span>${copied ? "Đã chép!" : label}</span>
      </button>
    `;
  }

  // Modal Đăng nhập Tổ trưởng (Bảo mật: không hiển thị gợi ý tên đăng nhập/mật khẩu)
  function AdminLoginModal({ onClose, onSuccess }) {
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [err, setErr] = useState("");

    const handleLogin = (e) => {
      e.preventDefault();
      if (username.trim() === ADMIN_USER && password === ADMIN_PASS) {
        onSuccess();
      } else {
        setErr("Tên đăng nhập hoặc mật khẩu không chính xác.");
      }
    };

    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 no-print"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-emerald-100"
          onClick=${(e) => e.stopPropagation()}
        >
          <div className="bg-gradient-to-r from-[#005c30] to-[#008749] text-white px-5 py-4 flex items-center justify-between">
            <h3 className="font-extrabold text-lg flex items-center gap-2">
              <${Icon} name="ShieldCheck" className="w-5 h-5" />
              <span>Đăng nhập Tổ trưởng</span>
            </h3>
            <button
              type="button"
              onClick=${onClose}
              className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
            >
              <${Icon} name="X" className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit=${handleLogin} className="p-5 space-y-4">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">
                Tên đăng nhập
              </label>
              <input
                type="text"
                autoFocus
                autoComplete="off"
                value=${username}
                onChange=${(e) => {
                  setUsername(e.target.value);
                  setErr("");
                }}
                placeholder="Nhập tên đăng nhập"
                className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 text-sm font-semibold focus:outline-none focus:border-[#007a43]"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">
                Mật khẩu
              </label>
              <div className="relative">
  // Modal Thanh toán: Hỗ trợ Đợt 1 & Đợt 2 (Chỉ gửi tiết kiệm)
  function PaymentModal({
    household,
    initialMode = "dot1",
    period,
    readOnly,
    onClose,
    onUpdateSavings,
    onConfirmDot1,
    onConfirmDot2,
    onToggleReconciled,
    onOpenReceipt,
    onNotify
  }) {
    const calc = computeHouseholdTotals(household);
    const isLockedDot1 = calc.isPaidDot1;

    const [modalMode, setModalMode] = useState(
      isLockedDot1 && initialMode === "dot2" ? "dot2" : "dot1"
    );
    const [activeMethodTab, setActiveMethodTab] = useState("vbsp");
    const [savingsInput, setSavingsInput] = useState(
      String(
        household.tienTietKiem !== undefined
          ? household.tienTietKiem
          : getDefaultSavingsForHousehold(household)
      )
    );
    const [dot2AmountInput, setDot2AmountInput] = useState("100000");
    const [note, setNote] = useState("");
    const [useVbspBinFallback, setUseVbspBinFallback] = useState(false);
    const [qrLoading, setQrLoading] = useState(true);
    const [qrError, setQrError] = useState(false);

    useEffect(() => {
      setQrLoading(true);
      setQrError(false);
    }, [activeMethodTab, modalMode, savingsInput, dot2AmountInput, household.stt, useVbspBinFallback]);

    const parsedSavingsDot1 = Math.max(
      0,
      parseInt(String(savingsInput).replace(/[^\d]/g, ""), 10) || 0
    );
    const tempHouseholdDot1 = { ...household, tienTietKiem: parsedSavingsDot1 };
    const dot1Calc = computeHouseholdTotals(tempHouseholdDot1);

    const parsedDot2Amount = Math.max(
      0,
      parseInt(String(dot2AmountInput).replace(/[^\d]/g, ""), 10) || 0
    );

    const activeQr =
      modalMode === "dot2"
        ? activeMethodTab === "vbsp"
          ? buildDot2VbspQrUrl(household, period, parsedDot2Amount, useVbspBinFallback)
          : buildDot2LeaderQrUrl(household, parsedDot2Amount)
        : activeMethodTab === "vbsp"
        ? buildVbspQrUrl(household, period, dot1Calc.tongLamTron, useVbspBinFallback)
        : buildLeaderQrUrl(household, dot1Calc.tongLamTron);

    const handleSavingsChange = (newVal) => {
      if (readOnly || isLockedDot1) return;
      const clean = Math.max(0, Number(newVal) || 0);
      setSavingsInput(String(clean));
      onUpdateSavings(household.stt, clean);
    };

    const handleDot1Submit = (method) => {
      if (readOnly || isLockedDot1) return;
      onUpdateSavings(household.stt, parsedSavingsDot1);
      onConfirmDot1(household.stt, method, dot1Calc.tongLamTron, note);
      setNote("");
    };

    const handleDot2Submit = (method) => {
      if (readOnly || !isLockedDot1) return;
      if (parsedDot2Amount <= 0) {
        onNotify("Vui lòng nhập số tiền gửi tiết kiệm bổ sung lớn hơn 0đ.");
        return;
      }
      onConfirmDot2(household.stt, method, parsedDot2Amount, note);
      setNote("");
    };

    const displayAmountForQr = modalMode === "dot2" ? parsedDot2Amount : dot1Calc.tongLamTron;

    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto no-print"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl my-4 overflow-hidden border border-emerald-100"
          onClick=${(e) => e.stopPropagation()}
        >
          <div className="bg-gradient-to-r from-[#006636] to-[#008749] text-white px-5 py-4 flex items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-emerald-100 text-sm font-medium">
                <span className="bg-white/15 px-2.5 py-0.5 rounded-full">
                  STT #${String(household.stt).padStart(2, "0")}
                </span>
                <span>Mã KH: ${household.maKhachHang}</span>
                <span>•</span>
                <span>Kỳ thu: Tháng ${period}</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold mt-1">${household.hoTen}</h2>
              <div className="flex flex-wrap items-center gap-2 mt-1.5 text-sm">
                <span className="text-emerald-100">Số TK tiền gửi VBSP:</span>
                <span className="font-mono font-bold bg-white text-emerald-900 px-2.5 py-0.5 rounded-md tracking-wider">
                  ${household.soTaiKhoanTienGui}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick=${onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              aria-label="Đóng"
            >
              <${Icon} name="X" className="w-6 h-6" />
            </button>
          </div>

          ${isLockedDot1 &&
          html`
            <div className="bg-emerald-50 border-b border-emerald-200 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-900 text-sm font-bold">
                <${Icon} name="Lock" className="w-4 h-4 text-emerald-700" />
                <span>Đợt 1 đã hoàn thành & khóa tiền lãi</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick=${() => setModalMode("dot1")}
                  className=${`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                    modalMode === "dot1"
                      ? "bg-emerald-700 text-white"
                      : "bg-white text-emerald-800 border border-emerald-300"
                  }`}
                >
                  Thông tin Đợt 1 (Đã khóa)
                </button>
                <button
                  type="button"
                  onClick=${() => setModalMode("dot2")}
                  className=${`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1 ${
                    modalMode === "dot2"
                      ? "bg-amber-500 text-slate-950 shadow-sm"
                      : "bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200"
                  }`}
                >
                  <${Icon} name="PlusCircle" className="w-3.5 h-3.5" />
                  <span>Nộp thêm tiết kiệm (Đợt 2)</span>
                </button>
              </div>
            </div>
          `}

          <div className="p-4 sm:p-6 max-h-[78vh] overflow-y-auto space-y-5">
            ${modalMode === "dot1" && isLockedDot1
              ? html`
                  <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="w-11 h-11 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                          <${Icon} name="CheckCircle2" className="w-6 h-6" />
                        </div>
                        <div>
                          <div className="text-lg font-extrabold text-emerald-950">
                            Đã hoàn thành kỳ này (${getMethodText(household.paymentStatus)})
                          </div>
                          <div className="text-sm text-emerald-800 mt-0.5">
                            Thời gian xác nhận: <strong>${formatDateTimeVN(household.paidAt)}</strong>
                          </div>
                          ${household.paymentStatus === "paid_vbsp" &&
                          html`
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <span
                                className=${`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                  household.reconciled
                                    ? "bg-emerald-600 text-white"
                                    : "bg-amber-100 text-amber-900 border border-amber-300"
                                }`}
                              >
                                ${household.reconciled
                                  ? "Tổ trưởng đã đối soát TK VBSP"
                                  : "Chờ Tổ trưởng đối soát sao kê VBSP"}
                              </span>
                              ${!readOnly &&
                              html`
                                <button
                                  type="button"
                                  onClick=${() => onToggleReconciled(household.stt)}
                                  className="text-xs font-bold underline text-emerald-800 hover:text-emerald-950 cursor-pointer"
                                >
                                  ${household.reconciled ? "Bỏ dấu đối soát" : "Đánh dấu đã đối soát"}
                                </button>
                              `}
                            </div>
                          `}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick=${() => onOpenReceipt(household)}
                          className="px-4 py-2.5 rounded-xl bg-[#007a43] hover:bg-[#006636] text-white font-bold text-sm flex items-center gap-2 shadow cursor-pointer"
                        >
                          <${Icon} name="Printer" className="w-4 h-4" />
                          <span>Xem / In Biên lai 01/BL</span>
                        </button>
                        ${!readOnly &&
                        html`
                          <button
                            type="button"
                            onClick=${() => setModalMode("dot2")}
  // Modal Biên lai điện tử (Mô phỏng Mẫu 01/BL của VBSP)
  function ReceiptModal({ household, period, onClose }) {
    const calc = computeHouseholdTotals(household);
    const actualPaidTotal = calc.isPaidDot1 ? calc.tongThucThu : calc.tongLamTron;
    const receiptCode = `${GROUP_INFO.maTo}-${String(period).replace(/\D/g, "")}-${String(household.stt).padStart(2, "0")}`;
    const methodText = getMethodText(household.paymentStatus);

    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto print-only-container"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl my-4 overflow-hidden"
          onClick=${(e) => e.stopPropagation()}
        >
          <div className="bg-slate-800 text-white px-5 py-3 flex items-center justify-between no-print">
            <div className="font-bold flex items-center gap-2">
              <${Icon} name="Receipt" className="w-5 h-5 text-emerald-400" />
              <span>Biên lai thu lãi & tiền gửi tiết kiệm (Mẫu 01/BL)</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick=${() => window.print()}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center gap-1.5 cursor-pointer"
              >
                <${Icon} name="Printer" className="w-4 h-4" />
                <span>In Biên lai</span>
              </button>
              <button
                type="button"
                onClick=${onClose}
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <${Icon} name="X" className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="p-6 sm:p-8 receipt-paper text-slate-900">
            <div className="flex items-start justify-between gap-4 border-b-2 border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <img
                  src="assets/vbsp-logo.jpg"
                  alt="Logo VBSP"
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200"
                />
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    NGÂN HÀNG CHÍNH SÁCH XÃ HỘI
                  </div>
                  <div className="text-sm font-extrabold text-slate-900">
                    ${GROUP_INFO.donVi}
                  </div>
                  <div className="text-xs text-slate-600">
                    Tổ TK&VV: <strong>${GROUP_INFO.maTo}</strong> • ${GROUP_INFO.diaChi}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs font-bold">Mẫu số: 01/BL</div>
                <div className="text-xs text-slate-600 mt-0.5">
                  Số BL: <strong className="font-mono">${receiptCode}</strong>
                </div>
              </div>
            </div>

            <div className="text-center my-4">
              <h2 className="text-lg sm:text-xl font-extrabold uppercase tracking-wide">
                BIÊN LAI THU TIỀN LÃI VÀ TIỀN GỬI TIẾT KIỆM
              </h2>
              <div className="text-sm font-semibold text-slate-700 mt-0.5">
                Kỳ thu: Tháng ${period}
                ${household.paidAt ? ` • Ngày thu Đợt 1: ${formatDateTimeVN(household.paidAt)}` : ""}
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-sm space-y-1.5 mb-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <div>Họ tên người vay / gửi: <strong>${household.hoTen}</strong></div>
                <div>Mã khách hàng: <strong className="font-mono">${household.maKhachHang}</strong></div>
                <div>Số TK tiền gửi VBSP: <strong className="font-mono">${household.soTaiKhoanTienGui}</strong></div>
                <div>Hội quản lý: <strong>${GROUP_INFO.hoiQuanLy}</strong></div>
              </div>
              <div>Hình thức nộp Đợt 1: <strong>${methodText}</strong></div>
              ${household.note ? html`<div>Ghi chú: <em>${household.note}</em></div>` : ""}
            </div>

            <table className="w-full text-sm border-collapse border border-slate-300 mb-4">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2.5 py-2 text-left">Nội dung thu / Mã món vay</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-center">Chương trình</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">Dư nợ (đ)</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">Số tiền thu (đ)</th>
                </tr>
              </thead>
              <tbody>
                ${household.monVay && household.monVay.length > 0
                  ? household.monVay.map(
                      (m, idx) => html`
                        <tr key=${idx}>
                          <td className="border border-slate-300 px-2.5 py-1.5">
                            Thu lãi món vay <span className="font-mono font-semibold">${m.maMonVay}</span>
                          </td>
                          <td className="border border-slate-300 px-2.5 py-1.5 text-center font-semibold">
                            ${m.chuongTrinh}
                          </td>
                          <td className="border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                            ${formatVND(m.duNo, false)}
                          </td>
                          <td className="border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums">
                            ${formatVND(m.laiThangNay, false)}
                          </td>
                        </tr>
                      `
                    )
                  : html`
                      <tr>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-slate-600" colSpan="3">
                          Thu tiền lãi vay (Không có dư nợ)
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">0</td>
                      </tr>
                    `}
                <tr>
                  <td className="border border-slate-300 px-2.5 py-1.5" colSpan="3">
                    Thu tiền gửi tiết kiệm Đợt 1 tháng ${period} (TK ${household.soTaiKhoanTienGui})
                  </td>
                  <td className="border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums">
                    ${formatVND(calc.tienTietKiem, false)}
                  </td>
                </tr>
                ${calc.tienTietKiemDot2 > 0 &&
                html`
                  <tr className="bg-amber-50/70">
                    <td className="border border-slate-300 px-2.5 py-1.5" colSpan="3">
                      Nộp thêm tiền gửi tiết kiệm Đợt 2 (${calc.dot2Deposits.length} lần)
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right font-bold text-amber-900 tabular-nums">
                      ${formatVND(calc.tienTietKiemDot2, false)}
                    </td>
                  </tr>
                `}
                <tr className="bg-emerald-50">
                  <td className="border border-slate-300 px-2.5 py-2 text-right font-extrabold text-emerald-950" colSpan="3">
                    Tổng số tiền thực thu trong tháng (Đợt 1 + Đợt 2):
                  </td>
                  <td className="border border-slate-300 px-2.5 py-2 text-right font-extrabold text-emerald-800 text-base tabular-nums">
                    ${formatVND(actualPaidTotal)}
                  </td>
                </tr>
              </tbody>
            </table>

            <div className="text-sm mb-6">
              Số tiền viết bằng chữ: <strong className="italic">${numberToVietnameseWords(actualPaidTotal)}</strong>.
            </div>

            <div className="grid grid-cols-2 gap-6 text-center text-sm pt-2">
              <div>
                <div className="font-bold">NGƯỜI NỘP TIỀN</div>
                <div className="text-xs text-slate-500">(Ký, ghi rõ họ tên)</div>
                <div className="h-16"></div>
                <div className="font-bold">${household.hoTen}</div>
              </div>
              <div>
                <div className="font-bold">TỔ TRƯỞNG TỔ TK&VV</div>
                <div className="text-xs text-slate-500">(Ký, ghi rõ họ tên)</div>
                <div className="h-16 flex items-center justify-center">
                  ${calc.isPaidDot1 &&
                  html`
                    <span className="px-3 py-1 border-2 border-emerald-600 text-emerald-700 font-extrabold text-xs uppercase rounded -rotate-6">
                      ĐÃ THU ĐỦ
                    </span>
                  `}
                </div>
                <div className="font-bold">${GROUP_INFO.toTruong}</div>
              </div>
            </div>

            <div className="mt-6 pt-3 border-t border-slate-200 text-center text-[11px] font-semibold text-slate-600">
              ${COPYRIGHT_TEXT}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // Modal Nhập Bảng kê tháng mới
  function ImportModal({ currentPeriod, currentHouseholds, onClose, onApplyImport }) {
    const [newPeriod, setNewPeriod] = useState(getNextPeriod(currentPeriod));
    const [loading, setLoading] = useState(false);
  // Ứng dụng chính
  function App() {
    const [appState, setAppState] = useState(loadInitialState);
    const [isAdmin, setIsAdmin] = useState(() => {
      try {
        return localStorage.getItem(ADMIN_AUTH_KEY) === "true";
      } catch (e) {
        return false;
      }
    });
    const [showLoginModal, setShowLoginModal] = useState(false);
    const [editingHousehold, setEditingHousehold] = useState(null);
    const [viewingPeriod, setViewingPeriod] = useState("ACTIVE");
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [modalInfo, setModalInfo] = useState(null);
    const [quickCashHousehold, setQuickCashHousehold] = useState(null);
    const [receiptHousehold, setReceiptHousehold] = useState(null);
    const [showImportModal, setShowImportModal] = useState(false);
    const [showFirebaseModal, setShowFirebaseModal] = useState(false);
    const [showAllLogs, setShowAllLogs] = useState(false);
    const [toasts, setToasts] = useState([]);

    const [firebaseConfig, setFirebaseConfig] = useState(() => FirebaseSync.loadSavedConfig());
    const [syncStatus, setSyncStatus] = useState("local");
    const [syncMessage, setSyncMessage] = useState("Dữ liệu lưu cục bộ trên trình duyệt này");

    const addToast = (message, type = "success") => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    };

    const handleAdminLoginSuccess = () => {
      try {
        localStorage.setItem(ADMIN_AUTH_KEY, "true");
      } catch (e) {}
      setIsAdmin(true);
      setShowLoginModal(false);
      addToast("Đăng nhập chế độ Quản trị Tổ trưởng thành công!", "success");
    };

    const handleAdminLogout = () => {
      try {
        localStorage.removeItem(ADMIN_AUTH_KEY);
      } catch (e) {}
      setIsAdmin(false);
      addToast("Đã đăng xuất chế độ Quản trị.", "info");
    };

    useEffect(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
      } catch (e) {
        console.error("Lỗi lưu LocalStorage:", e);
      }
    }, [appState]);

    useEffect(() => {
      if (!firebaseConfig) {
        FirebaseSync.disconnect();
        setSyncStatus("local");
        setSyncMessage("Chưa cấu hình đám mây — Đang dùng LocalStorage");
        return;
      }

      FirebaseSync.connect(firebaseConfig, appState, {
        onStatusChange: (status, msg) => {
          setSyncStatus(status);
          setSyncMessage(msg);
        },
        onRemoteState: (remoteVal, isFromSelf) => {
          const normalizedHouseholds = Array.isArray(remoteVal.households)
            ? normalizeHouseholdsWithRules(remoteVal.households)
            : null;
          setAppState((prev) => ({
            currentPeriod: remoteVal.currentPeriod || prev.currentPeriod,
            households: normalizedHouseholds || prev.households,
            archivedPeriods: remoteVal.archivedPeriods || {},
            activityLogs: Array.isArray(remoteVal.activityLogs) ? remoteVal.activityLogs : []
          }));
          if (!isFromSelf && Array.isArray(remoteVal.activityLogs) && remoteVal.activityLogs.length > 0) {
            const latest = remoteVal.activityLogs[0];
            addToast(
              `🔔 ${latest.hoTen} vừa ${latest.phase === 2 ? "nộp thêm Đợt 2" : latest.phase === 0 ? "được hủy nộp" : "nộp"} ${formatVND(latest.amount)}`,
              "info"
            );
          }
        }
      });

      return () => FirebaseSync.disconnect();
    }, [firebaseConfig]);

    const commitStateChange = (updater) => {
      setAppState((prev) => {
        const next = updater(prev);
        if (firebaseConfig) {
          FirebaseSync.pushState(next);
        }
        return next;
      });
    };

    const handleSaveFirebaseConfig = async (cfg) => {
      FirebaseSync.saveConfig(cfg);
      setFirebaseConfig(cfg);
      addToast("Đã lưu cấu hình Firebase! Đang đồng bộ Realtime...", "success");
    };

    const handleDisconnectFirebase = () => {
      FirebaseSync.disconnect();
      FirebaseSync.saveConfig(null);
      setFirebaseConfig(null);
      setSyncStatus("local");
      setSyncMessage("Đã ngắt đồng bộ — Đang dùng LocalStorage");
      addToast("Đã chuyển sang chế độ lưu trữ cục bộ.", "info");
    };

    const isArchivedView =
      viewingPeriod !== "ACTIVE" && appState.archivedPeriods[viewingPeriod];
    const activePeriod = isArchivedView
      ? appState.archivedPeriods[viewingPeriod].period
      : appState.currentPeriod;
    const activeHouseholds = isArchivedView
      ? appState.archivedPeriods[viewingPeriod].households
      : appState.households;
    const activeLogs = isArchivedView
      ? appState.archivedPeriods[viewingPeriod].activityLogs || []
      : (appState.activityLogs || []).filter((l) => l.period === appState.currentPeriod);

    const handleUpdateSavings = (stt, newSavings) => {
      if (isArchivedView) return;
      commitStateChange((prev) => ({
        ...prev,
        households: prev.households.map((h) => {
          if (h.stt !== stt || isPaidStatus(h.paymentStatus)) return h;
          return { ...h, tienTietKiem: newSavings };
        })
      }));
    };

    const handleConfirmDot1 = (stt, method, amountRounded, note) => {
      if (isArchivedView) return;
      const nowIso = new Date().toISOString();
      let targetName = "";

      commitStateChange((prev) => {
        const updatedHouseholds = prev.households.map((h) => {
          if (h.stt !== stt || isPaidStatus(h.paymentStatus)) return h;
          targetName = h.hoTen;
          return {
            ...h,
            paymentStatus: method,
            paidAt: nowIso,
            paidAmount: amountRounded,
            reconciled: method !== "paid_vbsp",
            note: note || ""
          };
        });

        if (!targetName) return prev;
        const logItem = {
          id: "log_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          period: prev.currentPeriod,
          stt,
          hoTen: targetName,
          phase: 1,
          method,
          amount: amountRounded,
          createdAt: nowIso,
          note: note || ""
        };

        return {
          ...prev,
          households: updatedHouseholds,
          activityLogs: [logItem, ...(prev.activityLogs || [])].slice(0, 120)
        };
      });

      setQuickCashHousehold(null);
      if (targetName) {
        addToast(
          `Đã hoàn thành Đợt 1 hộ ${targetName}: ${formatVND(amountRounded)} (${getMethodText(method)})!`,
          "success"
        );
      }
    };

    const handleConfirmDot2 = (stt, method, dot2Amount, note) => {
      if (isArchivedView) return;
      const nowIso = new Date().toISOString();
      let targetName = "";

      commitStateChange((prev) => {
        const updatedHouseholds = prev.households.map((h) => {
          if (h.stt !== stt || !isPaidStatus(h.paymentStatus)) return h;
          targetName = h.hoTen;
          const prevDot2 = Array.isArray(h.dot2Deposits) ? h.dot2Deposits : [];
          return {
            ...h,
            dot2Deposits: [
              ...prevDot2,
              {
                id: "d2_" + Date.now(),
                amount: dot2Amount,
                method,
                paidAt: nowIso,
                note: note || ""
              }
            ]
          };
        });

        if (!targetName) return prev;
        const logItem = {
          id: "log_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          period: prev.currentPeriod,
          stt,
          hoTen: targetName,
          phase: 2,
          method,
          amount: dot2Amount,
          createdAt: nowIso,
          note: note || ""
        };

        return {
          ...prev,
          households: updatedHouseholds,
          activityLogs: [logItem, ...(prev.activityLogs || [])].slice(0, 120)
        };
      });

      if (targetName) {
        addToast(
          `Đã ghi nhận Đợt 2 hộ ${targetName} gửi thêm ${formatVND(dot2Amount)}!`,
          "success"
        );
      }
    };

    // Quyền Tổ trưởng: Hủy xác nhận nộp tiền để mở khóa nộp lại
    const handleCancelPayment = (household) => {
      if (!isAdmin || isArchivedView) return;
      const ok = window.confirm(
        `Bạn có chắc chắn muốn HỦY xác nhận đã nộp của hộ ${household.hoTen} (STT #${household.stt}) để mở khóa nộp lại không?`
      );
      if (!ok) return;

      const nowIso = new Date().toISOString();
      const calc = computeHouseholdTotals(household);
      const revertedAmt = calc.tongThucThu;

      commitStateChange((prev) => {
        const updatedHouseholds = prev.households.map((h) => {
          if (h.stt !== household.stt) return h;
          return {
            ...h,
            paymentStatus: "unpaid",
            paidAt: null,
            paidAmount: null,
            reconciled: false,
            dot2Deposits: [],
            note: ""
          };
        });

        const logItem = {
          id: "log_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          period: prev.currentPeriod,
          stt: household.stt,
          hoTen: household.hoTen,
          phase: 0,
          method: "cancelled",
          amount: revertedAmt,
          createdAt: nowIso,
          note: "Tổ trưởng hủy xác nhận nộp sai"
        };

        return {
          ...prev,
          households: updatedHouseholds,
          activityLogs: [logItem, ...(prev.activityLogs || [])].slice(0, 120)
        };
      });

      addToast(`⚠️ Tổ trưởng đã hủy xác nhận nộp tiền của hộ ${household.hoTen}.`, "info");
    };

    // Quyền Tổ trưởng: Lưu chỉnh sửa Dư nợ / Lãi / Số TK
    const handleSaveEditedHousehold = (stt, updates) => {
