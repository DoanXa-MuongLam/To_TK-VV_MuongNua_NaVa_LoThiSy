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
  // Modal Thanh toán: Hỗ trợ Đợt 1 (3 hình thức + khóa sau khi nộp) & Đợt 2 (Chỉ gửi tiết kiệm)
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
