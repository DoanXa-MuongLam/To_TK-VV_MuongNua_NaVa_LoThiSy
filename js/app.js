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
  const ADMIN_CREDENTIALS = {
    username: "QuyenSy",
    password: "Quyen@sy93"
  };
  const COPYRIGHT_TEXT =
    "© Bản quyền ứng dụng được thiết kế bởi đồng chí LÒ MẠNH QUYỀN - Tổ TK&VV Bản Mường Nưa, Mường Lầm, Sông Mã, Sơn La";

  function loadAdminAuth() {
    try {
      return localStorage.getItem(ADMIN_AUTH_KEY) === "true";
    } catch (e) {
      return false;
    }
  }

  function getMethodText(method) {
    if (method === "paid_vbsp") return "QR vào TK VBSP";
    if (method === "paid_leader_qr" || method === "paid_leader") return "CK qua Tổ trưởng (Agribank)";
    if (method === "paid_leader_cash") return "Tổ trưởng thu tiền mặt";
    return "Chưa xác nhận";
  }

  // Chuẩn hóa danh sách hộ theo số TK chuẩn & quy tắc miễn thu hộ hết dư nợ (trừ Tổ trưởng Lò Thị Sỹ)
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
      paymentStatus: "unpaid", // "unpaid" | "paid_vbsp" | "paid_leader_qr" | "paid_leader_cash"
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

  // Component hiển thị Lucide Icon an toàn qua UMD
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

  // Nút Copy tiện lợi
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

  // Modal Đăng nhập Tổ trưởng / Quản trị viên (Không hiển thị bất kỳ gợi ý tài khoản/mật khẩu nào)
  function AdminLoginModal({ onClose, onLoginSuccess }) {
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [err, setErr] = useState("");

    const handleSubmit = (e) => {
      e.preventDefault();
      setErr("");
      if (
        username.trim() === ADMIN_CREDENTIALS.username &&
        password === ADMIN_CREDENTIALS.password
      ) {
        onLoginSuccess();
        onClose();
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
            <h2 className="text-lg font-extrabold flex items-center gap-2">
              <${Icon} name="ShieldCheck" className="w-5 h-5" />
              <span>Đăng nhập Tổ trưởng</span>
            </h2>
            <button
              type="button"
              onClick=${onClose}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <${Icon} name="X" className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit=${handleSubmit} className="p-5 space-y-4">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5">
                Tên đăng nhập
              </label>
              <input
                type="text"
                autoFocus
                autoComplete="username"
                value=${username}
                onChange=${(e) => setUsername(e.target.value)}
                placeholder="Nhập tên đăng nhập"
                className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 text-base font-medium focus:outline-none focus:border-[#007a43]"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5">
                Mật khẩu
              </label>
              <div className="relative">
                <input
                  type=${showPass ? "text" : "password"}
                  autoComplete="current-password"
                  value=${password}
                  onChange=${(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu"
                  className="w-full pl-3.5 pr-11 py-2.5 rounded-xl border-2 border-slate-200 text-base font-medium focus:outline-none focus:border-[#007a43]"
                />
                <button
                  type="button"
                  onClick=${() => setShowPass(!showPass)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Hiện/ẩn mật khẩu"
                >
                  <${Icon} name=${showPass ? "EyeOff" : "Eye"} className="w-4 h-4" />
                </button>
              </div>
            </div>

            ${err &&
            html`
              <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-sm font-semibold flex items-center gap-2">
                <${Icon} name="AlertCircle" className="w-4 h-4 shrink-0 text-rose-600" />
                <span>${err}</span>
              </div>
            `}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick=${onClose}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="flex-[2] py-2.5 px-4 rounded-xl bg-[#007a43] hover:bg-[#006636] text-white font-bold shadow cursor-pointer flex items-center justify-center gap-2"
              >
                <${Icon} name="LogIn" className="w-4 h-4" />
                <span>Đăng nhập</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  // Modal Xác nhận Hủy nộp / Hoàn tác (Chỉ dành cho Tổ trưởng / Quản trị viên)
  function CancelPaymentConfirmModal({ household, period, onClose, onConfirmCancel }) {
    const calc = computeHouseholdTotals(household);
    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 no-print"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-rose-200"
          onClick=${(e) => e.stopPropagation()}
        >
          <div className="bg-rose-600 text-white px-5 py-4 flex items-center justify-between">
            <h3 className="font-extrabold text-base sm:text-lg flex items-center gap-2">
              <${Icon} name="RotateCcw" className="w-5 h-5" />
              <span>Hủy xác nhận nộp tiền</span>
            </h3>
            <button
              type="button"
              onClick=${onClose}
              className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
            >
              <${Icon} name="X" className="w-5 h-5" />
            </button>
          </div>
          <div className="p-5 space-y-4 text-sm">
            <p className="text-slate-800 text-base leading-relaxed">
              Bạn có chắc chắn muốn hủy trạng thái đã nộp của hộ${" "}
              <strong className="text-rose-700">${household.hoTen}</strong> để mở khóa nộp lại không?
            </p>
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 space-y-1 text-xs sm:text-sm text-rose-950">
              <div>Kỳ thu: <strong>Tháng ${period}</strong> • STT #${household.stt}</div>
              <div>Hình thức đã ghi nhận: <strong>${getMethodText(household.paymentStatus)}</strong></div>
              <div>
                Tổng thực thu sẽ hoàn tác về 0đ:${" "}
                <strong className="text-rose-700">${formatVND(calc.tongThucThu)}</strong>
                ${calc.tienTietKiemDot2 > 0 ? ` (gồm cả Đợt 2: ${formatVND(calc.tienTietKiemDot2)})` : ""}
              </div>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick=${onClose}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick=${() => onConfirmCancel(household.stt)}
                className="flex-[2] py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow cursor-pointer flex items-center justify-center gap-1.5"
              >
                <${Icon} name="RotateCcw" className="w-4 h-4" />
                <span>Xác nhận Hủy nộp & Mở khóa</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // Modal Chỉnh sửa Tên hộ vay, Dư nợ, Lãi & Số TK tiền gửi (Chỉ dành cho Tổ trưởng / Quản trị viên)
  function EditHouseholdDataModal({ household, onClose, onSaveEdit }) {
    const [hoTen, setHoTen] = useState(household.hoTen || "");
    const [soTaiKhoanTienGui, setSoTaiKhoanTienGui] = useState(household.soTaiKhoanTienGui || "");
    const [soDuKyTruoc, setSoDuKyTruoc] = useState(String(household.soDuKyTruoc || 0));
    const [monVay, setMonVay] = useState(() =>
      (household.monVay || []).map((m) => ({
        maMonVay: m.maMonVay || "",
        chuongTrinh: m.chuongTrinh || "GQVL",
        duNo: String(m.duNo || 0),
        hanTra: m.hanTra || "",
        laiThangNay: String(m.laiThangNay || 0)
      }))
    );

    const parsedLoans = monVay.map((m) => ({
      maMonVay: m.maMonVay.trim(),
      chuongTrinh: m.chuongTrinh.trim().toUpperCase() || "GQVL",
      duNo: Math.max(0, parseInt(String(m.duNo).replace(/[^\d]/g, ""), 10) || 0),
      hanTra: m.hanTra.trim(),
      laiThangNay: Math.max(0, parseInt(String(m.laiThangNay).replace(/[^\d]/g, ""), 10) || 0)
    }));

    const totalNewDuNo = parsedLoans.reduce((s, m) => s + m.duNo, 0);
    const totalNewLai = parsedLoans.reduce((s, m) => s + m.laiThangNay, 0);
    const isLeader = window.VbspUtils.isLeaderExemptHousehold(household);
    const willBeZeroExempt = totalNewDuNo === 0 && !isLeader;

    const handleLoanField = (idx, field, value) => {
      setMonVay((prev) =>
        prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
      );
    };

    const handleAddLoan = () => {
      setMonVay((prev) => [
        ...prev,
        { maMonVay: "", chuongTrinh: "GQVL", duNo: "0", hanTra: "", laiThangNay: "0" }
      ]);
    };

    const handleRemoveLoan = (idx) => {
      setMonVay((prev) => prev.filter((_, i) => i !== idx));
    };

    const handleSave = (e) => {
      e.preventDefault();
      const cleanedName = hoTen.trim().replace(/\s+/g, " ");
      onSaveEdit(household.stt, {
        hoTen: cleanedName || household.hoTen,
        soTaiKhoanTienGui: soTaiKhoanTienGui.trim(),
        soDuKyTruoc: Math.max(0, parseInt(String(soDuKyTruoc).replace(/[^\d]/g, ""), 10) || 0),
        monVay: parsedLoans
      });
    };

    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto no-print"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl my-4 overflow-hidden border border-emerald-100"
          onClick=${(e) => e.stopPropagation()}
        >
          <div className="bg-gradient-to-r from-[#005c30] to-[#008749] text-white px-5 py-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold flex items-center gap-2">
                <${Icon} name="Pencil" className="w-5 h-5" />
                <span>Sửa thông tin & dư nợ hộ: ${hoTen.trim() || household.hoTen}</span>
              </h2>
              <div className="text-xs text-emerald-100 mt-0.5">
                STT #${String(household.stt).padStart(2, "0")} • Mã KH: ${household.maKhachHang}
              </div>
            </div>
            <button
              type="button"
              onClick=${onClose}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <${Icon} name="X" className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit=${handleSave} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto text-sm">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Họ và tên hộ vay:
              </label>
              <input
                type="text"
                required
                value=${hoTen}
                onChange=${(e) => setHoTen(e.target.value)}
                placeholder="Nhập đúng họ và tên hộ vay..."
                className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 font-bold text-base text-slate-900 focus:outline-none focus:border-[#007a43]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Số tài khoản tiền gửi VBSP:
                </label>
                <input
                  type="text"
                  required
                  value=${soTaiKhoanTienGui}
                  onChange=${(e) => setSoTaiKhoanTienGui(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 font-mono font-bold text-slate-900 focus:outline-none focus:border-[#007a43]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Số dư tiền gửi kỳ trước (đ):
                </label>
                <input
                  type="number"
                  min="0"
                  value=${soDuKyTruoc}
                  onChange=${(e) => setSoDuKyTruoc(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#007a43]"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-slate-800">Danh sách các món vay</h3>
                <button
                  type="button"
                  onClick=${handleAddLoan}
                  className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <${Icon} name="PlusCircle" className="w-3.5 h-3.5" />
                  <span>Thêm món vay</span>
                </button>
              </div>

              ${monVay.length === 0
                ? html`
                    <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-4 text-center text-slate-500 text-xs">
                      Hộ hiện chưa có món vay nào (Dư nợ = 0đ).
                    </div>
                  `
                : monVay.map(
                    (m, idx) => html`
                      <div
                        key=${idx}
                        className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold text-emerald-800 uppercase">
                            Món vay #${idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick=${() => handleRemoveLoan(idx)}
                            className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                          >
                            Xóa món này
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">
                              Mã món vay
                            </label>
                            <input
                              type="text"
                              value=${m.maMonVay}
                              onChange=${(e) => handleLoanField(idx, "maMonVay", e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-sm font-semibold focus:outline-none focus:border-[#007a43]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">
                              Chương trình
                            </label>
                            <select
                              value=${m.chuongTrinh}
                              onChange=${(e) => handleLoanField(idx, "chuongTrinh", e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-bold focus:outline-none focus:border-[#007a43]"
                            >
                              ${["GQVL", "NSVSMT", "DTTSMN", "HSXVKK", "HTN", "HCN", "NHNTQ"].map(
                                (p) => html`<option key=${p} value=${p}>${p}</option>`
                              )}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">
                              Hạn trả (MM/YY)
                            </label>
                            <input
                              type="text"
                              value=${m.hanTra}
                              onChange=${(e) => handleLoanField(idx, "hanTra", e.target.value)}
                              placeholder="VD: 11/28"
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#007a43]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Số tiền Dư nợ (VNĐ)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="100000"
                              value=${m.duNo}
                              onChange=${(e) => handleLoanField(idx, "duNo", e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border-2 border-slate-300 bg-white font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#007a43]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Số tiền Lãi tháng này (VNĐ)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value=${m.laiThangNay}
                              onChange=${(e) => handleLoanField(idx, "laiThangNay", e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border-2 border-slate-300 bg-white font-bold text-emerald-800 tabular-nums focus:outline-none focus:border-[#007a43]"
                            />
                          </div>
                        </div>
                      </div>
                    `
                  )}
            </div>

            <!-- Tóm tắt sau chỉnh sửa -->
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-1">
              <div className="flex justify-between">
                <span>Tổng dư nợ sau chỉnh sửa:</span>
                <strong className="text-slate-900 tabular-nums">${formatVND(totalNewDuNo)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Tổng lãi tháng này sau chỉnh sửa:</span>
                <strong className="text-[#007a43] tabular-nums">${formatVND(totalNewLai)}</strong>
              </div>
              ${willBeZeroExempt &&
              html`
                <div className="text-xs font-bold text-amber-800 pt-1">
                  ℹ️ Do Dư nợ = 0đ (và không phải Tổ trưởng), hộ sẽ tự động chuyển sang diện "Đã hết dư nợ - Không thu tiền gửi" (Tiền gửi TK = 0đ).
                </div>
              `}
            </div>

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick=${onClose}
                className="px-5 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-6 py-2.5 rounded-xl bg-[#007a43] hover:bg-[#006636] text-white font-bold shadow cursor-pointer flex items-center gap-2"
              >
                <${Icon} name="CheckCircle2" className="w-4 h-4" />
                <span>Lưu thay đổi</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  // Modal Xác nhận Đặt lại dữ liệu gốc (Chỉ dành cho Tổ trưởng / Quản trị viên)
  function ResetDefaultConfirmModal({ onClose, onConfirmReset }) {
    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 no-print"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-rose-200"
          onClick=${(e) => e.stopPropagation()}
        >
          <div className="bg-rose-700 text-white px-5 py-4 flex items-center justify-between">
            <h3 className="font-extrabold text-base flex items-center gap-2">
              <${Icon} name="AlertCircle" className="w-5 h-5" />
              <span>Đặt lại dữ liệu gốc kỳ 12/2026</span>
            </h3>
            <button
              type="button"
              onClick=${onClose}
              className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
            >
              <${Icon} name="X" className="w-5 h-5" />
            </button>
          </div>
          <div className="p-5 space-y-4 text-sm">
            <p className="text-slate-700 leading-relaxed">
              Thao tác này sẽ khôi phục toàn bộ 58 hộ về dữ liệu gốc ban đầu kỳ <strong>Tháng 12/2026</strong>, xóa trạng thái đã nộp hiện tại và đồng bộ lên Firebase. Bạn có chắc chắn muốn tiếp tục?
            </p>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick=${onClose}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick=${onConfirmReset}
                className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow cursor-pointer"
              >
                Xác nhận đặt lại
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // Modal Cài đặt Kết nối Đồng bộ Firebase Realtime
  function FirebaseConfigModal({ currentConfig, syncStatus, syncMessage, onClose, onSaveConfig, onDisconnect }) {
    const [configText, setConfigText] = useState(
      currentConfig ? JSON.stringify(currentConfig, null, 2) : ""
    );
    const [err, setErr] = useState("");
    const [connecting, setConnecting] = useState(false);

    const handleSubmit = async () => {
      setErr("");
      try {
        const parsed = FirebaseSync.parseConfigInput(configText);
        setConnecting(true);
        await onSaveConfig(parsed);
        setConnecting(false);
        onClose();
      } catch (e) {
        setConnecting(false);
        setErr(e.message || "Cấu hình không hợp lệ.");
      }
    };

    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto no-print"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl my-4 overflow-hidden border border-emerald-100"
          onClick=${(e) => e.stopPropagation()}
        >
          <div className="bg-gradient-to-r from-[#005c30] to-[#008749] text-white px-5 py-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg sm:text-xl font-bold flex items-center gap-2">
                <${Icon} name="Cloud" className="w-5 h-5" />
                <span>Cài đặt Kết nối Đồng bộ Realtime (Firebase)</span>
              </h2>
              <p className="text-emerald-100 text-xs sm:text-sm mt-0.5">
                Giúp Tổ trưởng và toàn bộ 58 hộ xem & cập nhật trạng thái nộp tiền tức thì trên mọi điện thoại
              </p>
            </div>
            <button
              type="button"
              onClick=${onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <${Icon} name="X" className="w-5 h-5" />
            </button>
          </div>

          <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto text-sm">
            <!-- Trạng thái hiện tại -->
            <div
              className=${`rounded-xl p-3.5 border flex items-center justify-between gap-3 ${
                syncStatus === "connected"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : syncStatus === "error"
                  ? "bg-rose-50 border-rose-200 text-rose-900"
                  : "bg-amber-50 border-amber-200 text-amber-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className=${`w-3 h-3 rounded-full shrink-0 ${
                    syncStatus === "connected"
                      ? "bg-emerald-600 animate-pulse"
                      : syncStatus === "error"
                      ? "bg-rose-600"
                      : "bg-amber-500"
                  }`}
                ></span>
                <div>
                  <div className="font-bold">
                    ${syncStatus === "connected"
                      ? "Đang đồng bộ Realtime qua Firebase"
                      : syncStatus === "error"
                      ? "Lỗi kết nối Firebase"
                      : "Đang chạy chế độ cục bộ (LocalStorage)"}
                  </div>
                  <div className="text-xs opacity-85">${syncMessage}</div>
                </div>
              </div>
              ${currentConfig &&
              html`
                <button
                  type="button"
                  onClick=${() => {
                    onDisconnect();
                    setConfigText("");
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold text-xs cursor-pointer shrink-0"
                >
                  Ngắt đồng bộ
                </button>
              `}
            </div>

            <!-- Hướng dẫn nhanh -->
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5 text-xs sm:text-sm text-slate-700">
              <div className="font-bold text-slate-900">Hướng dẫn cấu hình nhanh (miễn phí):</div>
              <ol className="list-decimal list-inside space-y-1">
                <li>
                  Truy cập <strong>console.firebase.google.com</strong> → Tạo Project → Chọn mục${" "}
                  <strong>Build → Realtime Database → Create Database</strong> (chọn Test Mode).
                </li>
                <li>
                  Vào <strong>Project Settings → Your apps → Web (${"</>"})</strong> → Sao chép đoạn${" "}
                  <code className="bg-slate-200 px-1 rounded">firebaseConfig</code> (đảm bảo có dòng${" "}
                  <code className="bg-slate-200 px-1 rounded">databaseURL</code>).
                </li>
                <li>Dán trực tiếp vào ô bên dưới và bấm <strong>Lưu & Kết nối Realtime</strong>.</li>
              </ol>
            </div>

            <div>
              <label className="block font-bold text-slate-800 mb-1.5">
                Dán cấu hình <code className="text-emerald-700">firebaseConfig</code> (JSON hoặc JS object):
              </label>
              <textarea
                rows="7"
                value=${configText}
                onChange=${(e) => setConfigText(e.target.value)}
                placeholder='{\n  "apiKey": "AIzaSy...",\n  "authDomain": "your-app.firebaseapp.com",\n  "databaseURL": "https://your-app-default-rtdb.asia-southeast1.firebasedatabase.app",\n  "projectId": "your-app",\n  "storageBucket": "your-app.appspot.com",\n  "messagingSenderId": "...",\n  "appId": "..."\n}'
                className="w-full p-3 rounded-xl border-2 border-slate-200 font-mono text-xs bg-slate-50 focus:bg-white focus:outline-none focus:border-[#007a43]"
              ></textarea>
            </div>

            ${err &&
            html`
              <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-xs font-semibold flex items-start gap-2">
                <${Icon} name="AlertCircle" className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>${err}</span>
              </div>
            `}

            <div className="flex flex-col sm:flex-row justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick=${onClose}
                className="px-4 py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled=${connecting}
                onClick=${handleSubmit}
                className="px-5 py-2.5 rounded-xl bg-[#007a43] hover:bg-[#006636] text-white font-bold shadow flex items-center justify-center gap-2 cursor-pointer"
              >
                <${Icon} name="Zap" className="w-4 h-4" />
                <span>${connecting ? "Đang kết nối..." : "Lưu & Kết nối Realtime"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // Modal Xác nhận nhanh Tổ trưởng thu tiền mặt trực tiếp
  function QuickCashConfirmModal({ household, period, onClose, onConfirmCash }) {
    const calc = computeHouseholdTotals(household);
    const [note, setNote] = useState("");

    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 no-print"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-emerald-100"
          onClick=${(e) => e.stopPropagation()}
        >
          <div className="bg-amber-500 text-slate-950 px-5 py-3.5 flex items-center justify-between">
            <h3 className="font-extrabold text-base sm:text-lg flex items-center gap-2">
              <${Icon} name="Banknote" className="w-5 h-5" />
              <span>Xác nhận Tổ trưởng thu tiền mặt</span>
            </h3>
            <button
              type="button"
              onClick=${onClose}
              className="p-1 rounded-lg hover:bg-black/10 cursor-pointer"
            >
              <${Icon} name="X" className="w-5 h-5" />
            </button>
          </div>
          <div className="p-5 space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1 text-sm">
              <div>Hộ vay: <strong className="text-base text-slate-900">${household.hoTen}</strong> (STT #${household.stt})</div>
              <div>Kỳ thu: <strong>Tháng ${period}</strong> • TK VBSP: <strong className="font-mono">${household.soTaiKhoanTienGui}</strong></div>
              <div className="pt-1 border-t border-slate-200 mt-1.5 flex justify-between">
                <span>Tiền lãi: <strong>${formatVND(calc.tongLai)}</strong></span>
                <span>Tiết kiệm: <strong>${formatVND(calc.tienTietKiem)}</strong></span>
              </div>
              <div className="flex justify-between items-baseline pt-1">
                <span className="font-bold text-slate-800">Số tiền mặt đã thu (làm tròn):</span>
                <span className="text-xl font-extrabold text-[#007a43] tabular-nums">
                  ${formatVND(calc.tongLamTron)}
                </span>
              </div>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex items-start gap-2">
              <${Icon} name="Lock" className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <span>
                Sau khi xác nhận, tiền lãi Đợt 1 kỳ này sẽ được <strong>khóa tự động</strong> để tránh thu trùng. Hộ vẫn có thể nộp thêm tiết kiệm (Đợt 2).
              </span>
            </div>

            <input
              type="text"
              value=${note}
              onChange=${(e) => setNote(e.target.value)}
              placeholder="Ghi chú (nếu có, vd: người nhà nộp thay)..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#007a43]"
            />

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick=${onClose}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick=${() => onConfirmCash(household.stt, calc.tongLamTron, note)}
                className="flex-[2] py-2.5 px-4 rounded-xl bg-[#007a43] hover:bg-[#006636] text-white font-bold shadow cursor-pointer flex items-center justify-center gap-1.5"
              >
                <${Icon} name="CheckCircle2" className="w-5 h-5" />
                <span>Xác nhận đã thu ${formatVND(calc.tongLamTron)}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // Modal Thanh toán: Hỗ trợ Đợt 1 & Đợt 2 (Phân quyền Tổ trưởng cho nút tiền mặt, đối soát, hủy nộp, sửa dư nợ)
  function PaymentModal({
    household,
    initialMode = "dot1",
    period,
    readOnly,
    isAdmin,
    onClose,
    onUpdateSavings,
    onConfirmDot1,
    onConfirmDot2,
    onToggleReconciled,
    onRequestCancelPayment,
    onRequestEditHousehold,
    onOpenReceipt,
    onNotify
  }) {
    const calc = computeHouseholdTotals(household);
    const isLockedDot1 = calc.isPaidDot1;
    const isLockedDot2 = calc.isPaidDot2;

    const [modalMode, setModalMode] = useState(
      isLockedDot1 && !isLockedDot2 && initialMode === "dot2" ? "dot2" : "dot1"
    );
    const [activeMethodTab, setActiveMethodTab] = useState("vbsp"); // "vbsp" | "leader_qr" | "leader_cash"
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
    const [downloadingQr, setDownloadingQr] = useState(false);

    useEffect(() => {
      if (!isAdmin && activeMethodTab === "leader_cash") {
        setActiveMethodTab("vbsp");
      }
    }, [isAdmin, activeMethodTab]);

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
      if (isAdmin) {
        onUpdateSavings(household.stt, clean);
      }
    };

    const handleDot1Submit = (method) => {
      if (readOnly || isLockedDot1 || !isAdmin) return;
      onUpdateSavings(household.stt, parsedSavingsDot1);
      onConfirmDot1(household.stt, method, dot1Calc.tongLamTron, note);
      setNote("");
    };

    const handleDot2Submit = (method) => {
      if (readOnly || !isLockedDot1 || isLockedDot2 || !isAdmin) return;
      if (parsedDot2Amount <= 0) {
        onNotify("Vui lòng nhập số tiền gửi tiết kiệm bổ sung lớn hơn 0đ.");
        return;
      }
      onConfirmDot2(household.stt, method, parsedDot2Amount, note);
      setNote("");
      setModalMode("dot1");
    };

    const displayAmountForQr = modalMode === "dot2" ? parsedDot2Amount : dot1Calc.tongLamTron;

    const handleDownloadQr = async () => {
      if (downloadingQr || displayAmountForQr <= 0 || !activeQr || !activeQr.url) return;
      setDownloadingQr(true);
      const cleanName = removeVietnameseTones(household.hoTen)
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const methodSlug = activeMethodTab === "vbsp" ? "VBSP" : "Agribank-ToTruong";
      const phaseSlug = modalMode === "dot2" ? "Dot2-TK" : "Dot1";
      const periodSlug = String(period || "").replace(/[^0-9a-zA-Z]+/g, "-");
      const fileName = `QR-${methodSlug}-${phaseSlug}-STT${String(household.stt).padStart(2, "0")}-${cleanName}-${periodSlug}.png`;

      try {
        const res = await fetch(activeQr.url, { mode: "cors" });
        if (!res.ok) throw new Error("Không tải được ảnh mã QR");
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = blobUrl;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
        onNotify("Đã tải mã QR về máy! Mở ứng dụng ngân hàng để quét và chuyển khoản.");
      } catch (err) {
        window.open(activeQr.url, "_blank", "noopener,noreferrer");
        onNotify("Đã mở ảnh mã QR — vui lòng nhấn giữ vào ảnh để lưu về máy.");
      } finally {
        setDownloadingQr(false);
      }
    };

    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto no-print"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl my-4 overflow-hidden border border-emerald-100"
          onClick=${(e) => e.stopPropagation()}
        >
          <!-- Modal Header -->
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

          <!-- Thanh chuyển chế độ Đợt 1 / Đợt 2 (khi Đợt 1 đã hoàn thành) -->
          ${isLockedDot1 &&
          html`
            <div className="bg-emerald-50 border-b border-emerald-200 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-900 text-sm font-bold">
                <${Icon} name="Lock" className="w-4 h-4 text-emerald-700" />
                <span>
                  ${isLockedDot2
                    ? "Đã hoàn thành & khóa cả Đợt 1 và Đợt 2 kỳ này"
                    : "Đợt 1 đã hoàn thành & khóa tiền lãi"}
                </span>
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
                  ${isLockedDot2 ? "Thông tin Đợt 1 & 2 (Đã khóa)" : "Thông tin Đợt 1 (Đã khóa)"}
                </button>
                ${!isLockedDot2 &&
                html`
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
                `}
              </div>
            </div>
          `}

          <div className="p-4 sm:p-6 max-h-[78vh] overflow-y-auto space-y-5">
            ${(modalMode === "dot1" && isLockedDot1) || isLockedDot2
              ? html`
                  <!-- GIAO DIỆN ĐỢT 1 ĐÃ KHÓA -->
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
                              isAdmin &&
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
                        (isLockedDot2
                          ? html`
                              <span className="px-3.5 py-2.5 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-900 font-bold text-sm flex items-center gap-1.5">
                                <${Icon} name="Lock" className="w-4 h-4 text-emerald-700" />
                                <span>Đã khóa Đợt 2</span>
                              </span>
                            `
                          : html`
                              <button
                                type="button"
                                onClick=${() => setModalMode("dot2")}
                                className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm flex items-center gap-2 shadow cursor-pointer"
                              >
                                <${Icon} name="PiggyBank" className="w-4 h-4" />
                                <span>Nộp thêm tiết kiệm (Đợt 2)</span>
                              </button>
                            `)}
                        ${!readOnly &&
                        isAdmin &&
                        html`
                          <button
                            type="button"
                            onClick=${() => onRequestCancelPayment(household)}
                            className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm flex items-center gap-1.5 shadow cursor-pointer"
                          >
                            <${Icon} name="RotateCcw" className="w-4 h-4" />
                            <span>🔄 Hủy nộp / Hoàn tác</span>
                          </button>
                          <button
                            type="button"
                            onClick=${() => onRequestEditHousehold(household)}
                            className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-sm flex items-center gap-1.5 cursor-pointer"
                          >
                            <${Icon} name="Pencil" className="w-4 h-4" />
                            <span>Sửa tên / Dư nợ</span>
                          </button>
                        `}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-emerald-200 text-sm">
                      <div className="bg-white rounded-xl p-3 border border-emerald-200">
                        <div className="text-xs text-slate-500">Lãi đã thu (Đã khóa)</div>
                        <div className="text-base font-extrabold text-slate-900 tabular-nums">
                          ${formatVND(calc.tongLai)}
                        </div>
                      </div>
                      <div className="bg-white rounded-xl p-3 border border-emerald-200">
                        <div className="text-xs text-slate-500">Tiết kiệm Đợt 1</div>
                        <div className="text-base font-extrabold text-slate-900 tabular-nums">
                          ${formatVND(calc.tienTietKiem)}
                        </div>
                      </div>
                      <div className="bg-white rounded-xl p-3 border border-emerald-200">
                        <div className="text-xs text-slate-500">Nộp thêm TK Đợt 2</div>
                        <div className="text-base font-extrabold text-amber-700 tabular-nums">
                          ${formatVND(calc.tienTietKiemDot2)}
                        </div>
                      </div>
                      <div className="bg-white rounded-xl p-3 border-2 border-emerald-400">
                        <div className="text-xs font-bold text-emerald-800">Tổng thực thu tháng</div>
                        <div className="text-lg font-extrabold text-[#007a43] tabular-nums">
                          ${formatVND(calc.tongThucThu)}
                        </div>
                      </div>
                    </div>

                    ${calc.dot2Deposits.length > 0 &&
                    html`
                      <div className="bg-white rounded-xl p-3.5 border border-emerald-200 space-y-2">
                        <div className="text-xs font-bold text-slate-700 uppercase">
                          Các lần nộp thêm tiết kiệm (Đợt 2):
                        </div>
                        ${calc.dot2Deposits.map(
                          (d, i) => html`
                            <div
                              key=${d.id || i}
                              className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 px-3 py-2 rounded-lg"
                            >
                              <span>
                                <strong>Lần ${i + 1}:</strong> ${formatVND(d.amount)} • ${getMethodText(d.method)}
                                ${d.note ? ` (${d.note})` : ""}
                              </span>
                              <span className="text-slate-500">${formatDateTimeVN(d.paidAt)}</span>
                            </div>
                          `
                        )}
                      </div>
                    `}

                    <div className="text-xs text-emerald-900 flex items-center gap-1.5">
                      <${Icon} name="ShieldCheck" className="w-4 h-4 text-emerald-700" />
                      <span>
                        Tiền lãi kỳ Tháng ${period} đã khóa. Chỉ mở khóa sang kỳ mới khi Tổ trưởng nhập Bảng kê tháng tiếp theo.
                      </span>
                    </div>
                  </div>
                `
              : html`
                  <!-- GIAO DIỆN NỘP TIỀN ĐỢT 1 HOẶC ĐỢT 2 -->
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <!-- Cột trái: Chi tiết tính tiền -->
                    <div className="lg:col-span-6 space-y-4">
                      ${modalMode === "dot2"
                        ? html`
                            <!-- CHẾ ĐỘ ĐỢT 2: KHÓA LÃI = 0đ, CHỈ NHẬP TIẾT KIỆM BỔ SUNG -->
                            <div className="bg-slate-100 border border-slate-300 rounded-xl p-4 flex items-center justify-between">
                              <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center">
                                  <${Icon} name="Lock" className="w-5 h-5" />
                                </div>
                                <div>
                                  <div className="font-bold text-slate-800 text-sm">
                                    Tiền lãi kỳ này (Đợt 2)
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    Đã hoàn thành ở Đợt 1 — cố định & khóa không cho sửa
                                  </div>
                                </div>
                              </div>
                              <div className="text-xl font-extrabold text-slate-700 tabular-nums">0 đ</div>
                            </div>

                            <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-4 space-y-3">
                              <div className="flex items-center justify-between">
                                <label className="font-bold text-amber-950 flex items-center gap-2 text-base">
                                  <${Icon} name="PiggyBank" className="w-5 h-5 text-amber-700" />
                                  Tiền gửi tiết kiệm bổ sung (Đợt 2)
                                </label>
                              </div>

                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  min="1000"
                                  step="10000"
                                  disabled=${readOnly}
                                  value=${dot2AmountInput}
                                  onChange=${(e) => setDot2AmountInput(e.target.value)}
                                  className="w-full px-3.5 py-2.5 text-xl font-extrabold text-slate-900 bg-white border-2 border-amber-400 rounded-xl focus:outline-none focus:border-emerald-600 tabular-nums"
                                />
                                <span className="font-bold text-slate-700 shrink-0">VNĐ</span>
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                ${[50000, 100000, 200000, 300000, 500000, 1000000].map(
                                  (amt) => html`
                                    <button
                                      key=${amt}
                                      type="button"
                                      onClick=${() => setDot2AmountInput(String(amt))}
                                      className=${`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                                        parsedDot2Amount === amt
                                          ? "bg-emerald-700 text-white"
                                          : "bg-white text-slate-700 border border-amber-200 hover:bg-amber-100"
                                      }`}
                                    >
                                      ${formatVND(amt)}
                                    </button>
                                  `
                                )}
                              </div>
                            </div>

                            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-1.5 text-sm">
                              <div className="flex justify-between text-slate-700">
                                <span>Tiết kiệm đã nộp Đợt 1:</span>
                                <strong className="tabular-nums">${formatVND(calc.tienTietKiem)}</strong>
                              </div>
                              <div className="flex justify-between text-slate-700">
                                <span>Đợt 2 đã nộp trước đó:</span>
                                <strong className="tabular-nums">${formatVND(calc.tienTietKiemDot2)}</strong>
                              </div>
                              <div className="flex justify-between text-emerald-900 pt-1.5 border-t border-emerald-200 font-extrabold text-base">
                                <span>Tổng tiết kiệm sau lần nộp này:</span>
                                <span className="tabular-nums text-[#007a43]">
                                  ${formatVND(calc.tienTietKiem + calc.tienTietKiemDot2 + parsedDot2Amount)}
                                </span>
                              </div>
                            </div>
                          `
                        : html`
                            <!-- CHẾ ĐỘ ĐỢT 1 -->
                            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                              <div className="flex items-center justify-between mb-2.5">
                                <h3 className="font-bold text-slate-800 flex items-center gap-2 text-base">
                                  <${Icon} name="FileText" className="w-4 h-4 text-emerald-700" />
                                  Chi tiết các món vay tháng ${period}
                                </h3>
                                <span className="text-xs font-semibold text-slate-500">
                                  TK kỳ trước: ${formatVND(household.soDuKyTruoc)}
                                </span>
                              </div>

                              ${household.monVay && household.monVay.length > 0
                                ? html`
                                    <div className="space-y-2">
                                      ${household.monVay.map(
                                        (m, i) => html`
                                          <div
                                            key=${i}
                                            className="bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-2"
                                          >
                                            <div>
                                              <div className="flex items-center gap-2">
                                                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-xs font-bold">
                                                  ${m.chuongTrinh}
                                                </span>
                                                <span className="font-mono text-sm font-semibold text-slate-700">
                                                  ${m.maMonVay}
                                                </span>
                                              </div>
                                              <div className="text-xs text-slate-500 mt-1">
                                                Dư nợ: <strong className="text-slate-700">${formatVND(m.duNo)}</strong>
                                                ${m.hanTra ? ` • Hạn: ${m.hanTra}` : ""}
                                              </div>
                                            </div>
                                            <div className="text-right">
                                              <div className="text-xs text-slate-500">Lãi tháng này</div>
                                              <div className="font-bold text-slate-900 tabular-nums">
                                                ${formatVND(m.laiThangNay)}
                                              </div>
                                            </div>
                                          </div>
                                        `
                                      )}
                                    </div>
                                  `
                                : html`
                                    <div className="bg-white border border-dashed border-slate-300 rounded-lg p-3 text-sm text-slate-600">
                                      ${dot1Calc.isLeaderExempt
                                        ? "Hộ Tổ trưởng (Dư nợ = 0đ) — Thực hiện gửi tiết kiệm định kỳ."
                                        : "Hộ đã hết dư nợ vay (Dư nợ = 0đ)."}
                                    </div>
                                  `}

                              <div className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between text-base">
                                <span className="font-semibold text-slate-700">Tổng lãi phải trả tháng này:</span>
                                <span className="font-extrabold text-slate-900 tabular-nums text-lg">
                                  ${formatVND(dot1Calc.tongLai)}
                                </span>
                              </div>
                            </div>

                            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4">
                              <div className="flex items-center justify-between gap-2 mb-2">
                                <label className="font-bold text-amber-950 flex items-center gap-2 text-base">
                                  <${Icon} name="PiggyBank" className="w-5 h-5 text-amber-700" />
                                  Tiền gửi tiết kiệm (TK) Đợt 1
                                </label>
                                <span className="text-xs font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                                  Mặc định 150.000đ
                                </span>
                              </div>

                              <div className="flex items-center gap-2 mt-2">
                                <input
                                  type="number"
                                  min="0"
                                  step="1000"
                                  disabled=${readOnly}
                                  value=${savingsInput}
                                  onChange=${(e) => handleSavingsChange(e.target.value)}
                                  className="w-full px-3.5 py-2.5 text-lg font-bold text-slate-900 bg-white border-2 border-amber-300 rounded-xl focus:outline-none focus:border-emerald-600 tabular-nums"
                                />
                                <span className="font-bold text-slate-600 shrink-0">VNĐ</span>
                              </div>

                              ${!readOnly &&
                              html`
                                <div className="flex flex-wrap gap-1.5 mt-2.5">
                                  ${[
                                    { label: "0đ", val: 0 },
                                    { label: "150.000đ", val: 150000 },
                                    { label: "200.000đ", val: 200000 },
                                    { label: "300.000đ", val: 300000 },
                                    { label: "500.000đ", val: 500000 }
                                  ].map(
                                    (preset) => html`
                                      <button
                                        key=${preset.val}
                                        type="button"
                                        onClick=${() => handleSavingsChange(preset.val)}
                                        className=${`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                                          parsedSavingsDot1 === preset.val
                                            ? "bg-emerald-700 text-white"
                                            : "bg-white text-slate-700 border border-amber-200 hover:bg-amber-100"
                                        }`}
                                      >
                                        ${preset.label}
                                      </button>
                                    `
                                  )}
                                </div>
                              `}
                            </div>

                            <div className="bg-emerald-50 border-2 border-emerald-300 rounded-xl p-4 space-y-2">
                              <div className="flex items-center justify-between text-sm text-slate-700">
                                <span>Tổng gốc (Lãi + Tiết kiệm):</span>
                                <span className="font-bold tabular-nums">
                                  ${formatVND(dot1Calc.tongLai, false)} + ${formatVND(dot1Calc.tienTietKiem, false)} = ${formatVND(dot1Calc.tongGoc)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-xs text-emerald-800">
                                <span>Làm tròn lên hàng nghìn gần nhất:</span>
                                <span className="font-semibold tabular-nums">
                                  +${formatVND(dot1Calc.chenhLechLamTron)}
                                </span>
                              </div>
                              <div className="pt-2 border-t border-emerald-200 flex items-center justify-between">
                                <span className="font-bold text-emerald-950 text-base">SỐ TIỀN PHẢI NỘP:</span>
                                <span className="text-2xl font-extrabold text-[#007a43] tabular-nums">
                                  ${formatVND(dot1Calc.tongLamTron)}
                                </span>
                              </div>
                            </div>
                          `}
                    </div>

                    <!-- Cột phải: Các Hình thức nộp tiền (Khách: 2 hình thức QR; Tổ trưởng: đủ 3 hình thức gồm tiền mặt) -->
                    <div className="lg:col-span-6 flex flex-col">
                      <div className=${`grid ${isAdmin ? "grid-cols-3" : "grid-cols-2"} gap-1.5 p-1 bg-slate-100 rounded-xl mb-3`}>
                        <button
                          type="button"
                          onClick=${() => setActiveMethodTab("vbsp")}
                          className=${`py-2 px-2 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                            activeMethodTab === "vbsp"
                              ? "bg-[#007a43] text-white shadow"
                              : "text-slate-700 hover:bg-white/70"
                          }`}
                        >
                          <${Icon} name="Landmark" className="w-4 h-4" />
                          <span>1. QR TK VBSP</span>
                        </button>
                        <button
                          type="button"
                          onClick=${() => setActiveMethodTab("leader_qr")}
                          className=${`py-2 px-2 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                            activeMethodTab === "leader_qr"
                              ? "bg-[#007a43] text-white shadow"
                              : "text-slate-700 hover:bg-white/70"
                          }`}
                        >
                          <${Icon} name="QrCode" className="w-4 h-4" />
                          <span>2. CK Tổ trưởng</span>
                        </button>
                        ${isAdmin &&
                        html`
                          <button
                            type="button"
                            onClick=${() => setActiveMethodTab("leader_cash")}
                            className=${`py-2 px-2 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                              activeMethodTab === "leader_cash"
                                ? "bg-amber-500 text-slate-950 shadow"
                                : "text-slate-700 hover:bg-white/70"
                            }`}
                          >
                            <${Icon} name="Banknote" className="w-4 h-4" />
                            <span>3. Tiền mặt</span>
                          </button>
                        `}
                      </div>

                      <div className="border border-slate-200 rounded-xl p-4 bg-white flex-1 flex flex-col justify-between">
                        ${activeMethodTab === "leader_cash"
                          ? html`
                              <div className="flex-1 flex flex-col items-center justify-center text-center py-6 space-y-4">
                                <div className="w-16 h-16 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
                                  <${Icon} name="Banknote" className="w-9 h-9" />
                                </div>
                                <div>
                                  <h4 className="text-lg font-extrabold text-slate-900">
                                    Tổ trưởng thu tiền mặt trực tiếp
                                  </h4>
                                  <p className="text-sm text-slate-600 mt-1 max-w-sm">
                                    Dành cho Tổ trưởng <strong>${GROUP_INFO.toTruong}</strong> bấm xác nhận khi hộ dân mang tiền mặt nộp trực tiếp.
                                  </p>
                                </div>
                                <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3 w-full">
                                  <div className="text-xs text-amber-800 font-semibold">Số tiền mặt cần thu:</div>
                                  <div className="text-2xl font-extrabold text-[#007a43] tabular-nums mt-0.5">
                                    ${formatVND(displayAmountForQr)}
                                  </div>
                                </div>
                              </div>
                            `
                          : html`
                              <div className="flex flex-col items-center">
                                <div className="text-center w-full">
                                  <div className="text-sm font-bold text-emerald-900">
                                    ${activeMethodTab === "vbsp"
                                      ? modalMode === "dot2"
                                        ? "Quét QR nộp thêm TK Đợt 2 vào Tài khoản VBSP của hộ"
                                        : "Hộ vay tự quét QR chuyển thẳng vào TK Tiền gửi VBSP"
                                      : "Chuyển khoản qua Tài khoản Agribank của Tổ trưởng Lò Thị Sỹ"}
                                  </div>
                                  <p className="text-xs text-slate-500 mt-0.5">
                                    Quét bằng app ngân hàng bất kỳ, kiểm tra đúng số tiền và nội dung bên dưới
                                  </p>
                                </div>

                                <div className="my-3 relative w-full max-w-[235px] min-h-[235px] bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-center overflow-hidden p-2">
                                  ${displayAmountForQr <= 0
                                    ? html`
                                        <div className="text-center p-4 text-slate-500 text-sm">
                                          Số tiền bằng 0đ nên không cần tạo mã QR.
                                        </div>
                                      `
                                    : html`
                                        ${qrLoading &&
                                        html`
                                          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-50 text-slate-500 text-xs gap-2">
                                            <div className="w-7 h-7 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
                                            <span>Đang tạo mã VietQR...</span>
                                          </div>
                                        `}
                                        ${qrError
                                          ? html`
                                              <div className="text-center p-4 space-y-2">
                                                <${Icon} name="AlertCircle" className="w-8 h-8 text-amber-600 mx-auto" />
                                                <div className="text-xs text-slate-600">
                                                  Không tải được ảnh QR. Vui lòng chuyển khoản thủ công theo thông tin bên dưới.
                                                </div>
                                              </div>
                                            `
                                          : html`
                                              <img
                                                key=${activeQr.url}
                                                src=${activeQr.url}
                                                alt="Mã VietQR thanh toán"
                                                className="w-full h-auto rounded-lg object-contain"
                                                onLoad=${() => setQrLoading(false)}
                                                onError=${() => {
                                                  if (activeMethodTab === "vbsp" && !useVbspBinFallback) {
                                                    setUseVbspBinFallback(true);
                                                  } else {
                                                    setQrLoading(false);
                                                    setQrError(true);
                                                  }
                                                }}
                                              />
                                            `}
                                      `}
                                </div>

                                <div className="w-full bg-slate-50 rounded-xl p-3 space-y-1.5 text-xs sm:text-sm border border-slate-200">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-slate-500">Ngân hàng:</span>
                                    <span className="font-bold text-slate-900">
                                      ${activeMethodTab === "vbsp"
                                        ? "VBSP (Ngân hàng CSXH)"
                                        : "AGRIBANK (BIN: 970405)"}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-slate-500">Số TK nhận:</span>
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono font-bold text-slate-900">${activeQr.accountNo}</span>
                                      <${CopyButton}
                                        text=${activeQr.accountNo}
                                        compact=${true}
                                        onCopied=${(t) => onNotify(`Đã sao chép số TK: ${t}`)}
                                      />
                                    </div>
                                  </div>
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-slate-500">Chủ TK:</span>
                                    <span className="font-bold text-slate-900">${activeQr.accountName}</span>
                                  </div>
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-slate-500">Số tiền:</span>
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-extrabold text-emerald-700 tabular-nums">
                                        ${formatVND(displayAmountForQr)}
                                      </span>
                                      <${CopyButton}
                                        text=${String(displayAmountForQr)}
                                        compact=${true}
                                        onCopied=${(t) => onNotify(`Đã sao chép số tiền: ${formatVND(t)}`)}
                                      />
                                    </div>
                                  </div>
                                  <div className="pt-1 border-t border-slate-200">
                                    <div className="flex items-center justify-between gap-2 mb-1">
                                      <span className="text-slate-500 text-xs">Nội dung CK:</span>
                                      <${CopyButton}
                                        text=${activeQr.addInfo}
                                        compact=${true}
                                        onCopied=${() => onNotify("Đã sao chép nội dung chuyển khoản!")}
                                      />
                                    </div>
                                    <div className="font-mono text-xs bg-white px-2.5 py-1.5 rounded border border-slate-200 text-slate-800 break-all">
                                      ${activeQr.addInfo}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            `}

                        <!-- Nút Tải mã QR về máy & Xác nhận (Chỉ Tổ trưởng mới được xác nhận đã nộp) -->
                        ${!readOnly &&
                        html`
                          <div className="mt-3 pt-3 border-t border-slate-200 space-y-2.5">
                            ${activeMethodTab !== "leader_cash" &&
                            html`
                              <button
                                type="button"
                                disabled=${downloadingQr || displayAmountForQr <= 0 || qrError}
                                onClick=${handleDownloadQr}
                                className=${`w-full py-3 px-4 rounded-xl font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 transition ${
                                  downloadingQr || displayAmountForQr <= 0 || qrError
                                    ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                                    : isAdmin
                                    ? "bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-2 border-emerald-300 cursor-pointer"
                                    : "bg-[#007a43] hover:bg-[#006636] text-white shadow cursor-pointer"
                                }`}
                              >
                                <${Icon} name="Download" className="w-5 h-5" />
                                <span>
                                  ${downloadingQr
                                    ? "Đang tải mã QR về máy..."
                                    : `Tải mã QR về máy (${formatVND(displayAmountForQr)})`}
                                </span>
                              </button>
                            `}

                            ${isAdmin
                              ? html`
                                  <input
                                    type="text"
                                    value=${note}
                                    onChange=${(e) => setNote(e.target.value)}
                                    placeholder="Ghi chú giao dịch của Tổ trưởng (nếu có)..."
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-emerald-600"
                                  />
                                  ${modalMode === "dot2"
                                    ? html`
                                        <button
                                          type="button"
                                          onClick=${() =>
                                            handleDot2Submit(
                                              activeMethodTab === "vbsp"
                                                ? "paid_vbsp"
                                                : activeMethodTab === "leader_qr"
                                                ? "paid_leader_qr"
                                                : "paid_leader_cash"
                                            )}
                                          className="w-full py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow cursor-pointer"
                                        >
                                          <${Icon} name="PlusCircle" className="w-5 h-5" />
                                          <span>
                                            ${activeMethodTab === "vbsp"
                                              ? `Tổ trưởng xác nhận Đợt 2 vào TK VBSP (${formatVND(parsedDot2Amount)})`
                                              : activeMethodTab === "leader_qr"
                                              ? `Tổ trưởng xác nhận Đợt 2 qua Agribank (${formatVND(parsedDot2Amount)})`
                                              : `Tổ trưởng đã thu tiền mặt Đợt 2 (${formatVND(parsedDot2Amount)})`}
                                          </span>
                                        </button>
                                      `
                                    : html`
                                        <button
                                          type="button"
                                          onClick=${() =>
                                            handleDot1Submit(
                                              activeMethodTab === "vbsp"
                                                ? "paid_vbsp"
                                                : activeMethodTab === "leader_qr"
                                                ? "paid_leader_qr"
                                                : "paid_leader_cash"
                                            )}
                                          className=${`w-full py-3 px-4 rounded-xl font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow cursor-pointer ${
                                            activeMethodTab === "leader_cash"
                                              ? "bg-amber-500 hover:bg-amber-400 text-slate-950"
                                              : "bg-[#007a43] hover:bg-[#006636] text-white"
                                          }`}
                                        >
                                          <${Icon} name="CheckCircle2" className="w-5 h-5" />
                                          <span>
                                            ${activeMethodTab === "vbsp"
                                              ? `Tổ trưởng xác nhận đã nộp TK VBSP (${formatVND(dot1Calc.tongLamTron)})`
                                              : activeMethodTab === "leader_qr"
                                              ? `Tổ trưởng xác nhận đã nhận CK Agribank (${formatVND(dot1Calc.tongLamTron)})`
                                              : `Tổ trưởng đã thu tiền mặt trực tiếp (${formatVND(dot1Calc.tongLamTron)})`}
                                          </span>
                                        </button>
                                      `}
                                `
                              : html`
                                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs sm:text-sm text-amber-950 flex items-start gap-2">
                                    <${Icon} name="ShieldCheck" className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                                    <div>
                                      <div className="font-bold text-amber-900">
                                        Chỉ tài khoản Tổ trưởng mới được xác nhận đã nộp
                                      </div>
                                      <p className="text-amber-800 mt-0.5 leading-relaxed">
                                        Bà con tải mã QR về máy (hoặc quét trực tiếp) để chuyển khoản trên app ngân hàng. Sau khi nhận tiền, Tổ trưởng <strong>${GROUP_INFO.toTruong}</strong> sẽ kiểm tra và xác nhận trạng thái đã nộp.
                                      </p>
                                    </div>
                                  </div>
                                `}
                          </div>
                        `}
                      </div>
                    </div>
                  </div>
                `}
          </div>
        </div>
      </div>
    `;
  }

  // Modal Biên lai điện tử (Mô phỏng Mẫu 01/BL của VBSP - hỗ trợ cả Đợt 1 + Đợt 2)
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
                <tr className="bg-slate-50">
                  <td className="border border-slate-300 px-2.5 py-1.5 text-right font-semibold" colSpan="3">
                    Tổng Đợt 1 đã làm tròn lên hàng nghìn:
                  </td>
                  <td className="border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums">
                    ${formatVND(calc.isPaidDot1 ? calc.paidDot1Total : calc.tongLamTron)}
                  </td>
                </tr>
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

  // Modal Nhập Bảng kê tháng mới (Mở khóa chu kỳ thu mới & Lưu lịch sử tháng cũ)
  function ImportModal({ currentPeriod, currentHouseholds, onClose, onApplyImport }) {
    const [newPeriod, setNewPeriod] = useState(getNextPeriod(currentPeriod));
    const [loading, setLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState("");
    const [fileName, setFileName] = useState("");
    const [preview, setPreview] = useState(null);

    const handleFileSelect = async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      setFileName(file.name);
      setErrorMsg("");
      setPreview(null);
      setLoading(true);

      try {
        const lower = file.name.toLowerCase();
        let parsedRows = [];
        if (lower.endsWith(".pdf")) {
          parsedRows = await parsePdfFile(file);
        } else if (lower.endsWith(".xlsx") || lower.endsWith(".xls") || lower.endsWith(".csv")) {
          parsedRows = await parseExcelOrCsvFile(file);
        } else {
          throw new Error("Định dạng file không hỗ trợ. Vui lòng chọn file .xlsx, .xls, .csv hoặc .pdf.");
        }
        const reconciled = reconcileImportedRows(currentHouseholds, parsedRows);
        setPreview(reconciled);
      } catch (err) {
        setErrorMsg(err.message || "Có lỗi khi đọc file bảng kê.");
      } finally {
        setLoading(false);
      }
    };

    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto no-print"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl my-4 overflow-hidden border border-emerald-100"
          onClick=${(e) => e.stopPropagation()}
        >
          <div className="bg-gradient-to-r from-[#006636] to-[#008749] text-white px-5 py-4 flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold flex items-center gap-2">
                <${Icon} name="Upload" className="w-5 h-5" />
                <span>Nhập Bảng kê tháng mới (Mẫu 13/TD)</span>
              </h2>
              <p className="text-emerald-100 text-sm mt-0.5">
                Lưu lịch sử kỳ ${currentPeriod}, cập nhật lãi mới và mở khóa chu kỳ thu tháng tiếp theo
              </p>
            </div>
            <button
              type="button"
              onClick=${onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <${Icon} name="X" className="w-5 h-5" />
            </button>
          </div>

          <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  Tên kỳ thu mới (Tháng/Năm):
                </label>
                <input
                  type="text"
                  value=${newPeriod}
                  onChange=${(e) => setNewPeriod(e.target.value)}
                  placeholder="VD: 01/2027"
                  className="w-full px-4 py-2.5 rounded-xl border-2 border-slate-200 font-bold text-slate-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex flex-col justify-end">
                <button
                  type="button"
                  onClick=${() => downloadExcelTemplate(currentHouseholds, newPeriod)}
                  className="w-full px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition"
                >
                  <${Icon} name="FileSpreadsheet" className="w-5 h-5" />
                  <span>Tải file Excel mẫu (đổ sẵn 58 hộ)</span>
                </button>
              </div>
            </div>

            <label className="block border-2 border-dashed border-emerald-300 hover:border-emerald-500 bg-emerald-50/40 rounded-2xl p-6 text-center cursor-pointer transition">
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.pdf"
                onChange=${handleFileSelect}
                className="hidden"
              />
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-3">
                <${Icon} name="Upload" className="w-7 h-7" />
              </div>
              <div className="font-bold text-slate-800 text-base">
                ${fileName
                  ? `Đã chọn: ${fileName}`
                  : "Bấm vào đây để tải lên file Excel (.xlsx, .csv) hoặc PDF (Mẫu 13/TD)"}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Hệ thống tự động áp dụng quy tắc miễn tiết kiệm với hộ hết dư nợ (trừ Tổ trưởng Lò Thị Sỹ) và mở khóa trạng thái Chưa nộp cho kỳ mới.
              </p>
            </label>

            ${loading &&
            html`
              <div className="flex items-center justify-center gap-2 py-4 text-emerald-700 font-semibold">
                <div className="w-5 h-5 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
                <span>Đang phân tích và đối chiếu dữ liệu bảng kê...</span>
              </div>
            `}

            ${errorMsg &&
            html`
              <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-4 flex items-start gap-3 text-sm">
                <${Icon} name="AlertCircle" className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
                <div>
                  <div className="font-bold">Không thể đọc dữ liệu file</div>
                  <div className="mt-0.5">${errorMsg}</div>
                </div>
              </div>
            `}

            ${preview &&
            html`
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                    <div className="text-xs text-emerald-800 font-semibold">Số hộ trong file</div>
                    <div className="text-xl font-extrabold text-emerald-950">${preview.stats.totalRows} hộ</div>
                  </div>
                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-3">
                    <div className="text-xs text-blue-800 font-semibold">Khớp Mã KH / Số TK</div>
                    <div className="text-xl font-extrabold text-blue-950">
                      ${preview.stats.matchedByMaKH + preview.stats.matchedBySoTK} hộ
                    </div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <div className="text-xs text-slate-600 font-semibold">Tổng dư nợ mới</div>
                    <div className="text-lg font-extrabold text-slate-900 tabular-nums">
                      ${formatVND(preview.stats.totalDuNo)}
                    </div>
                  </div>
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                    <div className="text-xs text-amber-800 font-semibold">Tổng lãi tháng mới</div>
                    <div className="text-lg font-extrabold text-amber-950 tabular-nums">
                      ${formatVND(preview.stats.totalLai)}
                    </div>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden max-h-60 overflow-y-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead className="bg-slate-100 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left">STT</th>
                        <th className="px-3 py-2 text-left">Họ tên</th>
                        <th className="px-3 py-2 text-left">Số TK TG</th>
                        <th className="px-3 py-2 text-right">Số món</th>
                        <th className="px-3 py-2 text-right">Dư nợ mới</th>
                        <th className="px-3 py-2 text-right">Lãi mới</th>
                        <th className="px-3 py-2 text-center">Đối chiếu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      ${preview.merged.slice(0, 15).map((h) => {
                        const c = computeHouseholdTotals(h);
                        return html`
                          <tr key=${h.stt}>
                            <td className="px-3 py-2 font-semibold">${h.stt}</td>
                            <td className="px-3 py-2 font-bold">${h.hoTen}</td>
                            <td className="px-3 py-2 font-mono">${h.soTaiKhoanTienGui}</td>
                            <td className="px-3 py-2 text-right">${h.monVay.length}</td>
                            <td className="px-3 py-2 text-right tabular-nums">${formatVND(c.tongDuNo)}</td>
                            <td className="px-3 py-2 text-right font-bold text-emerald-700 tabular-nums">
                              ${formatVND(c.tongLai)}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <span
                                className=${`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  h._matchSource === "new"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-emerald-100 text-emerald-800"
                                }`}
                              >
                                ${h._matchSource === "maKhachHang"
                                  ? "Mã KH"
                                  : h._matchSource === "soTaiKhoanTienGui"
                                  ? "Số TK"
                                  : h._matchSource === "hoTen"
                                  ? "Họ tên"
                                  : "Hộ mới"}
                              </span>
                            </td>
                          </tr>
                        `;
                      })}
                    </tbody>
                  </table>
                  ${preview.merged.length > 15 &&
                  html`
                    <div className="text-center text-xs text-slate-500 py-2 bg-slate-50 border-t">
                      ... và ${preview.merged.length - 15} hộ khác
                    </div>
                  `}
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick=${onClose}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="button"
                    onClick=${() => {
                      const cleaned = preview.merged.map(({ _matchSource, ...rest }) => rest);
                      onApplyImport(newPeriod.trim() || getNextPeriod(currentPeriod), cleaned);
                    }}
                    className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#007a43] hover:bg-[#006636] text-white font-bold shadow-md flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <${Icon} name="CheckCircle2" className="w-5 h-5" />
                    <span>Mở khóa kỳ Tháng ${newPeriod} & Lưu lịch sử kỳ ${currentPeriod}</span>
                  </button>
                </div>
              </div>
            `}
          </div>
        </div>
      </div>
    `;
  }

  // Component chỉnh sửa nhanh Tên hộ vay trực tiếp trên dòng/card (Chỉ dành cho Tổ trưởng)
  function HouseholdNameInlineEditor({ household, readOnly, onSave, nameClassName = "text-base font-extrabold text-slate-900" }) {
    const [editing, setEditing] = useState(false);
    const [val, setVal] = useState(household.hoTen || "");

    useEffect(() => {
      setVal(household.hoTen || "");
    }, [household.hoTen]);

    if (readOnly || !editing) {
      return html`
        <span className="inline-flex items-center gap-1">
          <span className=${nameClassName}>${household.hoTen}</span>
          ${!readOnly &&
          html`
            <button
              type="button"
              onClick=${(e) => {
                e.stopPropagation();
                setVal(household.hoTen || "");
                setEditing(true);
              }}
              title="Sửa tên hộ vay"
              className="p-1 rounded-md text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
            >
              <${Icon} name="Pencil" className="w-3.5 h-3.5" />
            </button>
          `}
        </span>
      `;
    }

    const commit = () => {
      const cleaned = val.trim().replace(/\s+/g, " ");
      if (cleaned && cleaned !== household.hoTen) {
        onSave(household.stt, cleaned);
      }
      setEditing(false);
    };

    return html`
      <span className="inline-flex items-center gap-1 flex-wrap" onClick=${(e) => e.stopPropagation()}>
        <input
          type="text"
          autoFocus
          value=${val}
          onChange=${(e) => setVal(e.target.value)}
          onKeyDown=${(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
            if (e.key === "Escape") {
              setVal(household.hoTen || "");
              setEditing(false);
            }
          }}
          placeholder="Nhập họ tên hộ vay..."
          className="w-44 sm:w-52 px-2 py-1 text-sm font-bold text-slate-900 border-2 border-emerald-500 rounded-lg bg-white focus:outline-none"
        />
        <button
          type="button"
          onClick=${commit}
          className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
          title="Lưu tên mới"
        >
          <${Icon} name="Check" className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick=${() => {
            setVal(household.hoTen || "");
            setEditing(false);
          }}
          className="p-1.5 rounded-lg bg-slate-200 text-slate-700 hover:bg-slate-300 cursor-pointer"
          title="Hủy"
        >
          <${Icon} name="X" className="w-3.5 h-3.5" />
        </button>
      </span>
    `;
  }

  // Component chỉnh sửa nhanh Tiền tiết kiệm trên từng dòng/card (Bị khóa nếu đã nộp Đợt 1)
  function SavingsInlineEditor({ household, readOnly, locked, onSave }) {
    const [editing, setEditing] = useState(false);
    const [val, setVal] = useState(String(household.tienTietKiem));

    useEffect(() => {
      setVal(String(household.tienTietKiem));
    }, [household.tienTietKiem]);

    if (readOnly || locked || !editing) {
      return html`
        <div className="inline-flex items-center gap-1.5">
          <span className="font-bold text-slate-800 tabular-nums">
            ${formatVND(household.tienTietKiem)}
          </span>
          ${locked &&
          html`
            <span title="Đã khóa sau Đợt 1" className="text-emerald-700">
              <${Icon} name="Lock" className="w-3.5 h-3.5" />
            </span>
          `}
          ${!readOnly &&
          !locked &&
          html`
            <button
              type="button"
              onClick=${() => setEditing(true)}
              title="Sửa tiền gửi tiết kiệm tháng này"
              className="p-1 rounded-md text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
            >
              <${Icon} name="Pencil" className="w-3.5 h-3.5" />
            </button>
          `}
        </div>
      `;
    }

    const commit = () => {
      const parsed = Math.max(0, parseInt(String(val).replace(/[^\d]/g, ""), 10) || 0);
      onSave(household.stt, parsed);
      setEditing(false);
    };

    return html`
      <div className="inline-flex items-center gap-1">
        <input
          type="number"
          min="0"
          step="1000"
          autoFocus
          value=${val}
          onChange=${(e) => setVal(e.target.value)}
          onKeyDown=${(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setEditing(false);
          }}
          className="w-28 px-2 py-1 text-sm font-bold border-2 border-emerald-500 rounded-lg bg-white tabular-nums focus:outline-none"
        />
        <button
          type="button"
          onClick=${commit}
          className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
          title="Lưu"
        >
          <${Icon} name="Check" className="w-3.5 h-3.5" />
        </button>
      </div>
    `;
  }

  // Ứng dụng chính
  function App() {
    const [appState, setAppState] = useState(loadInitialState);
    const [viewingPeriod, setViewingPeriod] = useState("ACTIVE");
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [isAdmin, setIsAdmin] = useState(loadAdminAuth);
    const [showLoginModal, setShowLoginModal] = useState(false);
    const [cancelTargetHousehold, setCancelTargetHousehold] = useState(null);
    const [editTargetHousehold, setEditTargetHousehold] = useState(null);
    const [showResetModal, setShowResetModal] = useState(false);
    const [modalInfo, setModalInfo] = useState(null); // { stt, mode: "dot1" | "dot2" }
    const [quickCashHousehold, setQuickCashHousehold] = useState(null);
    const [receiptHousehold, setReceiptHousehold] = useState(null);
    const [showImportModal, setShowImportModal] = useState(false);
    const [showFirebaseModal, setShowFirebaseModal] = useState(false);
    const [showAllLogs, setShowAllLogs] = useState(false);
    const [toasts, setToasts] = useState([]);

    const [firebaseConfig, setFirebaseConfig] = useState(() => FirebaseSync.loadSavedConfig());
    const [syncStatus, setSyncStatus] = useState("local"); // "local" | "connecting" | "connected" | "error"
    const [syncMessage, setSyncMessage] = useState("Dữ liệu lưu cục bộ trên trình duyệt này");

    const addToast = (message, type = "success") => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    };

    // Lưu LocalStorage mỗi khi appState thay đổi
    useEffect(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
      } catch (e) {
        console.error("Lỗi lưu LocalStorage:", e);
      }
    }, [appState]);

    // Kết nối Firebase Realtime nếu đã có cấu hình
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
          const hadOldCaThiTheDebt =
            Array.isArray(remoteVal.households) &&
            remoteVal.households.some(
              (h) =>
                h.maKhachHang === "KH0138714-42" &&
                Array.isArray(h.monVay) &&
                h.monVay.some((m) => m.maMonVay === "0726980399" && Number(m.duNo) === 99000000)
            );

          setAppState((prev) => {
            const nextState = {
              currentPeriod: remoteVal.currentPeriod || prev.currentPeriod,
              households: normalizedHouseholds || prev.households,
              archivedPeriods: remoteVal.archivedPeriods || {},
              activityLogs: Array.isArray(remoteVal.activityLogs) ? remoteVal.activityLogs : []
            };
            if (hadOldCaThiTheDebt) {
              FirebaseSync.pushState(nextState);
            }
            return nextState;
          });
          if (!isFromSelf && Array.isArray(remoteVal.activityLogs) && remoteVal.activityLogs.length > 0) {
            const latest = remoteVal.activityLogs[0];
            if (latest.phase === "cancel") {
              addToast(`⚠️ Tổ trưởng đã hủy xác nhận nộp tiền của hộ ${latest.hoTen}`, "info");
            } else if (latest.phase === "rename") {
              addToast(
                `✏️ Tổ trưởng đã sửa tên hộ ${latest.oldName ? `${latest.oldName} → ` : ""}${latest.hoTen}`,
                "info"
              );
            } else if (latest.phase === "edit") {
              addToast(`✏️ Tổ trưởng vừa cập nhật thông tin/dư nợ hộ ${latest.hoTen}`, "info");
            } else {
              addToast(
                `🔔 Tổ trưởng vừa xác nhận hộ ${latest.hoTen} ${latest.phase === 2 ? "nộp thêm Đợt 2" : "nộp"} ${formatVND(latest.amount)} (${getMethodText(latest.method)})`,
                "info"
              );
            }
          }
        }
      });

      return () => FirebaseSync.disconnect();
    }, [firebaseConfig]);

    // Hàm cập nhật state kèm đồng bộ Firebase ngay lập tức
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
      addToast("Đã lưu cấu hình Firebase! Đang đồng bộ dữ liệu Realtime...", "success");
    };

    const handleDisconnectFirebase = () => {
      FirebaseSync.disconnect();
      FirebaseSync.saveConfig(null);
      setFirebaseConfig(null);
      setSyncStatus("local");
      setSyncMessage("Đã ngắt đồng bộ — Đang dùng LocalStorage");
      addToast("Đã chuyển sang chế độ lưu trữ cục bộ (LocalStorage).", "info");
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

    // Cập nhật tiền gửi tiết kiệm (chỉ Tổ trưởng khi chưa khóa Đợt 1)
    const handleUpdateSavings = (stt, newSavings) => {
      if (isArchivedView || !isAdmin) return;
      commitStateChange((prev) => ({
        ...prev,
        households: prev.households.map((h) => {
          if (h.stt !== stt || isPaidStatus(h.paymentStatus)) return h;
          return { ...h, tienTietKiem: newSavings };
        })
      }));
    };

    // Xác nhận hoàn thành Đợt 1 (Chỉ Tổ trưởng mới có quyền xác nhận, tự động khóa phần lãi)
    const handleConfirmDot1 = (stt, method, amountRounded, note) => {
      if (isArchivedView || !isAdmin) return;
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

    // Xác nhận nộp thêm tiết kiệm Đợt 2 (Chỉ Tổ trưởng mới có quyền xác nhận)
    const handleConfirmDot2 = (stt, method, dot2Amount, note) => {
      if (isArchivedView || !isAdmin) return;
      const nowIso = new Date().toISOString();
      let targetName = "";

      commitStateChange((prev) => {
        const updatedHouseholds = prev.households.map((h) => {
          const prevDot2 = Array.isArray(h.dot2Deposits) ? h.dot2Deposits : [];
          if (h.stt !== stt || !isPaidStatus(h.paymentStatus) || prevDot2.length > 0) return h;
          targetName = h.hoTen;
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
          `Đã ghi nhận Đợt 2 hộ ${targetName} gửi thêm ${formatVND(dot2Amount)} (${getMethodText(method)})!`,
          "success"
        );
      }
    };

    // Tổ trưởng đánh dấu đã đối soát sao kê QR VBSP
    const handleToggleReconciled = (stt) => {
      if (isArchivedView || !isAdmin) return;
      commitStateChange((prev) => ({
        ...prev,
        households: prev.households.map((h) =>
          h.stt === stt ? { ...h, reconciled: !h.reconciled } : h
        )
      }));
      addToast("Đã cập nhật trạng thái đối soát TK VBSP.", "info");
    };

    // Tổ trưởng đăng nhập / đăng xuất
    const handleAdminLoginSuccess = () => {
      try {
        localStorage.setItem(ADMIN_AUTH_KEY, "true");
      } catch (e) {
        // ignore
      }
      setIsAdmin(true);
      addToast("Đăng nhập thành công! Đã mở khóa quyền Quản trị viên (Tổ trưởng Lò Thị Sỹ).", "success");
    };

    const handleAdminLogout = () => {
      try {
        localStorage.removeItem(ADMIN_AUTH_KEY);
      } catch (e) {
        // ignore
      }
      setIsAdmin(false);
      setShowImportModal(false);
      setShowFirebaseModal(false);
      setShowResetModal(false);
      setCancelTargetHousehold(null);
      setEditTargetHousehold(null);
      setQuickCashHousehold(null);
      addToast("Đã đăng xuất về chế độ Hộ vay / Khách.", "info");
    };

    // Tổ trưởng Hủy xác nhận nộp tiền (khắc phục lỗi hộ bấm nhầm)
    const handleCancelPayment = (stt) => {
      if (isArchivedView || !isAdmin) return;
      const nowIso = new Date().toISOString();
      let targetName = "";
      let cancelledAmount = 0;

      commitStateChange((prev) => {
        const updatedHouseholds = prev.households.map((h) => {
          if (h.stt !== stt || !isPaidStatus(h.paymentStatus)) return h;
          targetName = h.hoTen;
          cancelledAmount = computeHouseholdTotals(h).tongThucThu;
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

        if (!targetName) return prev;
        const logItem = {
          id: "log_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          period: prev.currentPeriod,
          stt,
          hoTen: targetName,
          phase: "cancel",
          method: "cancel",
          amount: cancelledAmount,
          createdAt: nowIso
        };

        return {
          ...prev,
          households: updatedHouseholds,
          activityLogs: [logItem, ...(prev.activityLogs || [])].slice(0, 120)
        };
      });

      setCancelTargetHousehold(null);
      setModalInfo(null);
      if (targetName) {
        addToast(`Đã hủy xác nhận nộp tiền và mở khóa lại cho hộ ${targetName}.`, "info");
      }
    };

    // Tổ trưởng Sửa nhanh tên hộ vay (khắc phục lỗi chính tả)
    const handleUpdateHouseholdName = (stt, newName) => {
      if (isArchivedView || !isAdmin) return;
      const cleanedName = String(newName || "").trim().replace(/\s+/g, " ");
      if (!cleanedName) return;
      const currentTarget = appState.households.find((h) => h.stt === stt);
      const oldName = currentTarget ? currentTarget.hoTen : "";
      if (!oldName || oldName === cleanedName) return;
      const nowIso = new Date().toISOString();

      commitStateChange((prev) => {
        const updatedHouseholds = prev.households.map((h) =>
          h.stt === stt ? { ...h, hoTen: cleanedName } : h
        );

        const logItem = {
          id: "log_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          period: prev.currentPeriod,
          stt,
          hoTen: cleanedName,
          oldName,
          phase: "rename",
          method: "rename",
          amount: 0,
          createdAt: nowIso
        };

        return {
          ...prev,
          households: updatedHouseholds,
          activityLogs: [logItem, ...(prev.activityLogs || [])].slice(0, 120)
        };
      });

      addToast(`Đã sửa tên hộ "${oldName}" → "${cleanedName}"!`, "success");
    };

    // Tổ trưởng Sửa tên hộ, dư nợ, lãi tháng này và số TK tiền gửi
    const handleSaveHouseholdEdit = (stt, updates) => {
      if (isArchivedView || !isAdmin) return;
      const currentTarget = appState.households.find((h) => h.stt === stt);
      if (!currentTarget) return;
      const nowIso = new Date().toISOString();
      const oldName = currentTarget.hoTen;
      const targetName =
        updates.hoTen && String(updates.hoTen).trim()
          ? String(updates.hoTen).trim().replace(/\s+/g, " ")
          : oldName;
      let newTotalDebt = 0;

      commitStateChange((prev) => {
        const updatedHouseholds = prev.households.map((h) => {
          if (h.stt !== stt) return h;
          const nextMonVay = Array.isArray(updates.monVay) ? updates.monVay : h.monVay;
          newTotalDebt = nextMonVay.reduce((s, m) => s + (Number(m.duNo) || 0), 0);
          const candidate = {
            ...h,
            hoTen: targetName,
            soTaiKhoanTienGui: updates.soTaiKhoanTienGui || h.soTaiKhoanTienGui,
            soDuKyTruoc:
              updates.soDuKyTruoc !== undefined ? updates.soDuKyTruoc : h.soDuKyTruoc,
            monVay: nextMonVay
          };
          const defaultSav = getDefaultSavingsForHousehold(candidate);
          let nextSavings = candidate.tienTietKiem;
          if (!isPaidStatus(candidate.paymentStatus)) {
            if (defaultSav === 0) {
              nextSavings = 0;
            } else if (nextSavings === 0 || nextSavings === undefined) {
              nextSavings = defaultSav;
            }
          }
          return {
            ...candidate,
            tienTietKiem: nextSavings
          };
        });

        const logItem = {
          id: "log_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          period: prev.currentPeriod,
          stt,
          hoTen: targetName,
          oldName: oldName !== targetName ? oldName : "",
          phase: "edit",
          method: "edit",
          amount: newTotalDebt,
          createdAt: nowIso
        };

        return {
          ...prev,
          households: updatedHouseholds,
          activityLogs: [logItem, ...(prev.activityLogs || [])].slice(0, 120)
        };
      });

      setEditTargetHousehold(null);
      addToast(`Đã cập nhật thông tin & dư nợ của hộ ${targetName}!`, "success");
    };

    // Tổ trưởng Đặt lại dữ liệu gốc kỳ 12/2026
    const handleResetToDefault = () => {
      if (!isAdmin) return;
      const fresh = {
        currentPeriod: GROUP_INFO.initialPeriod,
        households: buildDefaultHouseholds(),
        archivedPeriods: {},
        activityLogs: []
      };
      setAppState(fresh);
      if (firebaseConfig) {
        FirebaseSync.pushState(fresh);
      }
      setViewingPeriod("ACTIVE");
      setStatusFilter("all");
      setSearchQuery("");
      setShowResetModal(false);
      addToast("Đã đặt lại toàn bộ dữ liệu gốc kỳ Tháng 12/2026.", "info");
    };

    // Nhập bảng kê tháng mới: Lưu lịch sử kỳ cũ & mở khóa toàn bộ hộ cho chu kỳ mới
    const handleApplyImport = (newPeriod, newHouseholds) => {
      commitStateChange((prev) => {
        const prevLogs = (prev.activityLogs || []).filter((l) => l.period === prev.currentPeriod);
        return {
          currentPeriod: newPeriod,
          households: newHouseholds,
          archivedPeriods: {
            ...prev.archivedPeriods,
            [prev.currentPeriod]: {
              period: prev.currentPeriod,
              archivedAt: new Date().toISOString(),
              households: prev.households,
              activityLogs: prevLogs
            }
          },
          activityLogs: (prev.activityLogs || []).filter((l) => l.period !== prev.currentPeriod)
        };
      });
      setViewingPeriod("ACTIVE");
      setShowImportModal(false);
      setStatusFilter("all");
      setSearchQuery("");
      addToast(
        `Đã mở khóa kỳ Tháng ${newPeriod} (${newHouseholds.length} hộ) và lưu lịch sử kỳ cũ!`,
        "success"
      );
    };

    // Thống kê tổng quan
    const summary = useMemo(() => {
      let totalDuNo = 0;
      let totalLai = 0;
      let totalTKDuKien = 0;
      let totalTKThucThu = 0;
      let totalDot2 = 0;
      let totalDuKienLamTron = 0;
      let paidCount = 0;
      let paidVbspCount = 0;
      let pendingReconcileCount = 0;
      let paidLeaderQrCount = 0;
      let paidLeaderCashCount = 0;
      let unpaidCount = 0;
      let totalCollected = 0;
      let exemptZeroDebtCount = 0;
      let collectibleCount = 0;

      activeHouseholds.forEach((h) => {
        const c = computeHouseholdTotals(h);
        totalDuNo += c.tongDuNo;
        totalLai += c.tongLai;
        totalTKDuKien += c.tongTietKiemDuKien;
        totalTKThucThu += c.tongTietKiemThucThu;
        totalDot2 += c.tienTietKiemDot2;
        totalDuKienLamTron += c.tongLamTron + c.tienTietKiemDot2;

        if (c.isZeroDebtNoCollect && !c.isPaidDot1) {
          exemptZeroDebtCount++;
        } else {
          collectibleCount++;
        }

        if (c.isPaidDot1) {
          paidCount++;
          totalCollected += c.tongThucThu;
          if (h.paymentStatus === "paid_vbsp") {
            paidVbspCount++;
            if (!h.reconciled) pendingReconcileCount++;
          } else if (h.paymentStatus === "paid_leader_qr" || h.paymentStatus === "paid_leader") {
            paidLeaderQrCount++;
          } else if (h.paymentStatus === "paid_leader_cash") {
            paidLeaderCashCount++;
          }
        } else if (!c.isZeroDebtNoCollect) {
          unpaidCount++;
        }
      });

      return {
        totalHouseholds: activeHouseholds.length,
        exemptZeroDebtCount,
        collectibleCount,
        totalDuNo,
        totalLai,
        totalTKDuKien,
        totalTKThucThu,
        totalDot2,
        totalDuKienLamTron,
        paidCount,
        paidVbspCount,
        pendingReconcileCount,
        paidLeaderQrCount,
        paidLeaderCashCount,
        unpaidCount,
        totalCollected,
        progressPct:
          collectibleCount > 0 ? Math.round((paidCount / collectibleCount) * 100) : 0
      };
    }, [activeHouseholds]);

    // Lọc danh sách hiển thị
    const filteredHouseholds = useMemo(() => {
      const q = removeVietnameseTones(searchQuery).toLowerCase();
      return activeHouseholds.filter((h) => {
        const c = computeHouseholdTotals(h);

        if (statusFilter === "exempt") {
          if (!(c.isZeroDebtNoCollect && !c.isPaidDot1)) return false;
        } else if (statusFilter === "unpaid") {
          if (c.isPaidDot1 || c.isZeroDebtNoCollect) return false;
        } else if (statusFilter === "paid_leader_qr") {
          if (h.paymentStatus !== "paid_leader_qr" && h.paymentStatus !== "paid_leader") return false;
        } else if (statusFilter !== "all" && h.paymentStatus !== statusFilter) {
          return false;
        }

        if (!q) return true;
        const nameNorm = removeVietnameseTones(h.hoTen).toLowerCase();
        const maKH = (h.maKhachHang || "").toLowerCase();
        const soTK = (h.soTaiKhoanTienGui || "").toLowerCase();
        const loanMatch = (h.monVay || []).some(
          (m) =>
            (m.maMonVay || "").toLowerCase().includes(q) ||
            (m.chuongTrinh || "").toLowerCase().includes(q)
        );
        return (
          nameNorm.includes(q) ||
          maKH.includes(q) ||
          soTK.includes(q) ||
          loanMatch ||
          String(h.stt) === q
        );
      });
    }, [activeHouseholds, searchQuery, statusFilter]);

    const modalHousehold = useMemo(
      () => (modalInfo ? activeHouseholds.find((h) => h.stt === modalInfo.stt) || null : null),
      [activeHouseholds, modalInfo]
    );

    const archivedKeys = Object.keys(appState.archivedPeriods || {});
    const visibleLogs = showAllLogs ? activeLogs.slice(0, 20) : activeLogs.slice(0, 3);

    return html`
      <div className="min-h-screen flex flex-col">
        <!-- HEADER THÔNG TIN TỔ TK&VV -->
        <header className="bg-gradient-to-br from-[#005c30] via-[#007a43] to-[#008e4d] text-white shadow-lg no-print">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <!-- Trái: Logo + Thông tin Tổ -->
              <div className="flex items-start sm:items-center gap-3.5">
                <img
                  src="assets/vbsp-logo.jpg"
                  alt="Logo VBSP"
                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl shadow-md border-2 border-white/30 object-cover shrink-0 bg-white"
                />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#d90479] text-white text-xs font-extrabold tracking-wide shadow-sm">
                      TỔ TK&VV MÃ SỐ: ${GROUP_INFO.maTo}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-emerald-50 text-xs font-semibold">
                      ${GROUP_INFO.hoiQuanLy}
                    </span>
                    ${isAdmin
                      ? html`
                          <button
                            type="button"
                            onClick=${() => setShowFirebaseModal(true)}
                            className=${`px-2.5 py-0.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition border ${
                              syncStatus === "connected"
                                ? "bg-emerald-950/60 border-emerald-300/60 text-emerald-200 hover:bg-emerald-950"
                                : "bg-amber-400/20 border-amber-200/50 text-amber-100 hover:bg-amber-400/30"
                            }`}
                          >
                            <span
                              className=${`w-2 h-2 rounded-full ${
                                syncStatus === "connected"
                                  ? "bg-emerald-400 animate-pulse"
                                  : syncStatus === "error"
                                  ? "bg-rose-400"
                                  : "bg-amber-300"
                              }`}
                            ></span>
                            <span>
                              ${syncStatus === "connected"
                                ? "Đồng bộ Realtime (Firebase)"
                                : "Cài đặt Firebase"}
                            </span>
                          </button>
                        `
                      : html`
                          <span
                            className=${`px-2.5 py-0.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 border ${
                              syncStatus === "connected"
                                ? "bg-emerald-950/50 border-emerald-300/50 text-emerald-200"
                                : "bg-white/10 border-white/20 text-emerald-100"
                            }`}
                          >
                            <span
                              className=${`w-2 h-2 rounded-full ${
                                syncStatus === "connected"
                                  ? "bg-emerald-400 animate-pulse"
                                  : "bg-amber-300"
                              }`}
                            ></span>
                            <span>
                              ${syncStatus === "connected"
                                ? "Đang đồng bộ Realtime"
                                : "Chế độ cục bộ"}
                            </span>
                          </span>
                        `}
                    ${isAdmin
                      ? html`
                          <span className="px-2.5 py-0.5 rounded-full bg-amber-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1 shadow-sm">
                            👑 Quản trị viên (Tổ trưởng Lò Thị Sỹ)
                          </span>
                        `
                      : null}
                  </div>
                  <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight mt-1 leading-snug">
                    ${GROUP_INFO.donVi}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-emerald-100 mt-1">
                    <span className="inline-flex items-center gap-1">
                      <${Icon} name="UserCheck" className="w-4 h-4 text-emerald-200" />
                      Tổ trưởng: <strong className="text-white">${GROUP_INFO.toTruong}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <${Icon} name="MapPin" className="w-4 h-4 text-emerald-200" />
                      ${GROUP_INFO.diaChi}
                    </span>
                  </div>
                </div>
              </div>

              <!-- Phải: Thông tin TK Tổ trưởng + Nút nghiệp vụ -->
              <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2.5">
                <div className="bg-white/15 backdrop-blur-sm border border-white/20 rounded-xl px-3.5 py-2 text-xs sm:text-sm">
                  <div className="text-emerald-100 font-medium">
                    TK nhận tiền mặt hộ của Tổ trưởng:
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5">
                    <span className="font-bold text-white">Agribank:</span>
                    <span className="font-mono font-extrabold text-amber-200 tracking-wider">
                      ${GROUP_INFO.taiKhoanToTruong.accountNo}
                    </span>
                    <span className="text-emerald-100">• ${GROUP_INFO.taiKhoanToTruong.accountName}</span>
                    <${CopyButton}
                      text=${GROUP_INFO.taiKhoanToTruong.accountNo}
                      compact=${true}
                      onCopied=${(t) => addToast(`Đã sao chép STK Tổ trưởng: ${t}`)}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  ${isAdmin &&
                  html`
                    <button
                      type="button"
                      onClick=${() => setShowImportModal(true)}
                      className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-white text-[#006636] hover:bg-emerald-50 font-bold text-sm flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
                    >
                      <${Icon} name="Upload" className="w-4 h-4" />
                      <span>Nhập Bảng kê tháng mới</span>
                    </button>
                  `}
                  <button
                    type="button"
                    onClick=${() => {
                      exportMonthlyReport(activeHouseholds, activePeriod);
                      addToast(`Đã xuất file Excel báo cáo Tháng ${activePeriod}!`);
                    }}
                    className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-900 font-bold text-sm flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
                  >
                    <${Icon} name="FileSpreadsheet" className="w-4 h-4" />
                    <span>Xuất Báo cáo Excel</span>
                  </button>
                  ${isAdmin
                    ? html`
                        <button
                          type="button"
                          onClick=${() => setShowResetModal(true)}
                          className="px-3 py-2 rounded-xl bg-rose-600/90 hover:bg-rose-600 text-white font-bold text-sm flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
                        >
                          <${Icon} name="RotateCcw" className="w-4 h-4" />
                          <span>Đặt lại dữ liệu gốc</span>
                        </button>
                        <button
                          type="button"
                          onClick=${handleAdminLogout}
                          className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer transition"
                        >
                          <${Icon} name="LogOut" className="w-4 h-4" />
                          <span>Đăng xuất</span>
                        </button>
                      `
                    : html`
                        <button
                          type="button"
                          onClick=${() => setShowLoginModal(true)}
                          className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer transition"
                        >
                          <${Icon} name="LogIn" className="w-4 h-4" />
                          <span>Đăng nhập Tổ trưởng</span>
                        </button>
                      `}
                </div>
              </div>
            </div>
          </div>
        </header>

        <!-- NỘI DUNG CHÍNH -->
        <main className="max-w-7xl w-full mx-auto px-3 sm:px-6 pt-5 pb-20 space-y-4 flex-1 no-print">
          <!-- Thanh Kỳ thu & Lịch sử các tháng -->
          <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <${Icon} name="Calendar" className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-500 uppercase">Kỳ thu lãi & tiền gửi tiết kiệm</div>
                <div className="text-lg font-extrabold text-slate-900 flex flex-wrap items-center gap-2">
                  <span>Tháng ${activePeriod}</span>
                  ${isArchivedView
                    ? html`
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-bold">
                          Lịch sử đã lưu
                        </span>
                      `
                    : html`
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">
                          Đang thu hiện tại
                        </span>
                      `}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              ${isAdmin &&
              html`
                <button
                  type="button"
                  onClick=${() => setShowFirebaseModal(true)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <${Icon} name="Cloud" className="w-4 h-4 text-emerald-700" />
                  <span>Cài đặt Firebase</span>
                </button>
              `}
              ${archivedKeys.length > 0 &&
              html`
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-600 flex items-center gap-1">
                    <${Icon} name="History" className="w-4 h-4" />
                    Xem kỳ:
                  </span>
                  <select
                    value=${viewingPeriod}
                    onChange=${(e) => setViewingPeriod(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="ACTIVE">Tháng ${appState.currentPeriod} (Hiện tại)</option>
                    ${archivedKeys.map(
                      (k) => html`
                        <option key=${k} value=${k}>Tháng ${k} (Lịch sử)</option>
                      `
                    )}
                  </select>
                </div>
              `}
              ${isArchivedView &&
              html`
                <button
                  type="button"
                  onClick=${() => setViewingPeriod("ACTIVE")}
                  className="px-3 py-1.5 rounded-xl bg-emerald-700 text-white text-sm font-bold cursor-pointer"
                >
                  Quay về kỳ hiện tại (${appState.currentPeriod})
                </button>
              `}
            </div>
          </div>

          <!-- KHU VỰC THÔNG BÁO REAL-TIME (NHẬT KÝ GIAO DỊCH MỚI NHẤT) -->
          <section className="bg-white border border-emerald-200 rounded-2xl p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center relative">
                  <${Icon} name="Bell" className="w-4 h-4" />
                  ${activeLogs.length > 0 &&
                  html`
                    <span className="absolute -top-1 -right-1 px-1.5 min-w-[18px] h-[18px] rounded-full bg-[#d90479] text-white text-[10px] font-extrabold flex items-center justify-center">
                      ${activeLogs.length}
                    </span>
                  `}
                </span>
                <div>
                  <h2 className="font-extrabold text-slate-900 text-sm sm:text-base">
                    Thông báo & Nhật ký nộp tiền mới nhất (Tháng ${activePeriod})
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-2">
                ${summary.pendingReconcileCount > 0 &&
                html`
                  <span className="px-2.5 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold">
                    ${summary.pendingReconcileCount} hộ QR VBSP chờ đối soát
                  </span>
                `}
                ${activeLogs.length > 3 &&
                html`
                  <button
                    type="button"
                    onClick=${() => setShowAllLogs(!showAllLogs)}
                    className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                  >
                    ${showAllLogs ? "Thu gọn" : `Xem tất cả (${activeLogs.length})`}
                  </button>
                `}
              </div>
            </div>

            ${activeLogs.length === 0
              ? html`
                  <div className="text-xs sm:text-sm text-slate-500 bg-slate-50 rounded-xl px-3.5 py-2.5 border border-slate-100">
                    Chưa có giao dịch nộp tiền nào trong kỳ Tháng ${activePeriod}. Khi Tổ trưởng xác nhận hộ đã nộp (QR VBSP, chuyển khoản hoặc tiền mặt), thông báo sẽ hiện ngay tại đây.
                  </div>
                `
              : html`
                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    ${visibleLogs.map(
                      (log) => html`
                        <div
                          key=${log.id}
                          className=${`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm border ${
                            log.phase === "cancel"
                              ? "bg-rose-50/80 border-rose-200"
                              : log.phase === "edit" || log.phase === "rename"
                              ? "bg-blue-50/80 border-blue-200"
                              : "bg-emerald-50/70 border-emerald-100"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className=${`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                log.phase === "cancel"
                                  ? "bg-rose-600 text-white"
                                  : log.phase === "edit" || log.phase === "rename"
                                  ? "bg-blue-600 text-white"
                                  : log.phase === 2
                                  ? "bg-amber-200 text-amber-950"
                                  : "bg-emerald-600 text-white"
                              }`}
                            >
                              ${log.phase === "cancel"
                                ? "Hoàn tác"
                                : log.phase === "rename"
                                ? "Sửa tên"
                                : log.phase === "edit"
                                ? "Sửa số liệu"
                                : log.phase === 2
                                ? "Đợt 2 (TK)"
                                : "Đợt 1"}
                            </span>
                            <span className="text-slate-800">
                              ${log.phase === "cancel"
                                ? html`⚠️ Tổ trưởng đã hủy xác nhận nộp tiền của hộ <strong>${log.hoTen}</strong> lúc${" "}
                                    <strong>${formatTimeOnlyVN(log.createdAt)}</strong>`
                                : log.phase === "rename"
                                ? html`✏️ Tổ trưởng đã sửa tên hộ${" "}
                                    ${log.oldName ? html`<strong>${log.oldName}</strong> → ` : ""}
                                    <strong>${log.hoTen}</strong> lúc${" "}
                                    <strong>${formatTimeOnlyVN(log.createdAt)}</strong>`
                                : log.phase === "edit"
                                ? html`✏️ Tổ trưởng đã cập nhật thông tin/dư nợ hộ${" "}
                                    ${log.oldName ? html`<strong>${log.oldName}</strong> → ` : ""}
                                    <strong>${log.hoTen}</strong> (Dư nợ:${" "}
                                    <strong>${formatVND(log.amount)}</strong>) lúc${" "}
                                    <strong>${formatTimeOnlyVN(log.createdAt)}</strong>`
                                : html`🔔 Tổ trưởng đã xác nhận hộ <strong>${log.hoTen}</strong> nộp${" "}
                                    <strong className="text-[#007a43]">${formatVND(log.amount)}</strong> qua${" "}
                                    <strong>${getMethodText(log.method)}</strong> lúc${" "}
                                    <strong>${formatTimeOnlyVN(log.createdAt)}</strong>`}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-500">${formatDateTimeVN(log.createdAt)}</span>
                        </div>
                      `
                    )}
                  </div>
                `}
          </section>

          <!-- 5 Thẻ Thống kê Tổng quan -->
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
              <div className="flex items-center justify-between text-slate-500 text-sm font-semibold">
                <span>Tổng số hộ</span>
                <${Icon} name="Users" className="w-5 h-5 text-emerald-600" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
                ${summary.totalHouseholds} hộ
              </div>
              <div className="text-xs text-slate-500 mt-1">
                ${summary.collectibleCount} hộ thu kỳ này • ${summary.exemptZeroDebtCount} hộ hết dư nợ
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
              <div className="flex items-center justify-between text-slate-500 text-sm font-semibold">
                <span>Tổng lãi phải thu</span>
                <${Icon} name="Coins" className="w-5 h-5 text-blue-600" />
              </div>
              <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
                ${formatVND(summary.totalLai)}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                Dư nợ: ${formatVND(summary.totalDuNo)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
              <div className="flex items-center justify-between text-slate-500 text-sm font-semibold">
                <span>Tiền tiết kiệm kỳ này</span>
                <${Icon} name="PiggyBank" className="w-5 h-5 text-amber-600" />
              </div>
              <div className="text-xl sm:text-2xl font-extrabold text-amber-700 mt-1.5 tabular-nums">
                ${formatVND(summary.totalTKDuKien)}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                ${summary.totalDot2 > 0
                  ? `Gồm Đợt 2: +${formatVND(summary.totalDot2)} • Đã thu: ${formatVND(summary.totalTKThucThu)}`
                  : `${summary.collectibleCount} hộ thu × 150.000đ (gồm Tổ trưởng)`}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
              <div className="flex items-center justify-between text-slate-500 text-sm font-semibold">
                <span>Số hộ đã nộp</span>
                <${Icon} name="CheckCircle2" className="w-5 h-5 text-emerald-600" />
              </div>
              <div className="flex items-baseline justify-between mt-1.5">
                <span className="text-2xl font-extrabold text-emerald-700 tabular-nums">
                  ${summary.paidCount} / ${summary.collectibleCount}
                </span>
                <span className="text-sm font-bold text-emerald-700">${summary.progressPct}%</span>
              </div>
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mt-2">
                <div
                  className="h-full bg-[#008749] rounded-full transition-all duration-300"
                  style=${{ width: `${summary.progressPct}%` }}
                ></div>
              </div>
              <div className="text-[11px] text-slate-500 mt-1.5">
                QR VBSP: <strong>${summary.paidVbspCount}</strong> • CK TT: <strong>${summary.paidLeaderQrCount}</strong> • TM: <strong>${summary.paidLeaderCashCount}</strong>
              </div>
            </div>

            <div className="bg-gradient-to-br from-emerald-50 to-white border-2 border-emerald-200 rounded-2xl p-4 shadow-sm sm:col-span-2 lg:col-span-1">
              <div className="flex items-center justify-between text-emerald-800 text-sm font-bold">
                <span>Tổng tiền đã thu</span>
                <${Icon} name="Wallet" className="w-5 h-5 text-emerald-700" />
              </div>
              <div className="text-xl sm:text-2xl font-extrabold text-[#007a43] mt-1.5 tabular-nums">
                ${formatVND(summary.totalCollected)}
              </div>
              <div className="text-xs text-emerald-800/80 mt-1 tabular-nums">
                Dự kiến thu (làm tròn): ${formatVND(summary.totalDuKienLamTron)}
              </div>
            </div>
          </section>

          <!-- Thanh Tìm kiếm & Bộ lọc trạng thái -->
          <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3.5">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="relative flex-1">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                  <${Icon} name="Search" className="w-5 h-5" />
                </span>
                <input
                  type="text"
                  value=${searchQuery}
                  onChange=${(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm nhanh theo Tên hộ vay, Số tài khoản tiền gửi, Mã KH hoặc Mã món vay..."
                  className="w-full pl-11 pr-10 py-3 rounded-xl border-2 border-slate-200 text-base font-medium text-slate-900 focus:outline-none focus:border-[#007a43] transition"
                />
                ${searchQuery &&
                html`
                  <button
                    type="button"
                    onClick=${() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                  >
                    <${Icon} name="X" className="w-4 h-4" />
                  </button>
                `}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              ${[
                { id: "all", label: "Tất cả", count: summary.totalHouseholds },
                { id: "unpaid", label: "Chưa nộp", count: summary.unpaidCount },
                {
                  id: "paid_vbsp",
                  label: "QR vào TK VBSP",
                  count: summary.paidVbspCount
                },
                {
                  id: "paid_leader_qr",
                  label: "CK Tổ trưởng (Agribank)",
                  count: summary.paidLeaderQrCount
                },
                {
                  id: "paid_leader_cash",
                  label: "Tiền mặt (Tổ trưởng)",
                  count: summary.paidLeaderCashCount
                },
                {
                  id: "exempt",
                  label: "Đã hết dư nợ - Không thu",
                  count: summary.exemptZeroDebtCount
                }
              ].map((tab) => {
                const active = statusFilter === tab.id;
                return html`
                  <button
                    key=${tab.id}
                    type="button"
                    onClick=${() => setStatusFilter(tab.id)}
                    className=${`px-3 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition cursor-pointer ${
                      active
                        ? "bg-[#007a43] text-white shadow-sm"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    <span>${tab.label}</span>
                    <span
                      className=${`px-2 py-0.5 rounded-full text-xs ${
                        active ? "bg-white/20 text-white" : "bg-white text-slate-700"
                      }`}
                    >
                      ${tab.count}
                    </span>
                  </button>
                `;
              })}
            </div>
          </section>

          <!-- DANH SÁCH HỘ VAY (DESKTOP TABLE + MOBILE CARDS) -->
          ${filteredHouseholds.length === 0
            ? html`
                <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
                  <${Icon} name="Search" className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                  <div className="text-lg font-bold text-slate-700">Không tìm thấy hộ vay phù hợp</div>
                  <p className="text-sm text-slate-500 mt-1">
                    Vui lòng kiểm tra lại từ khóa tìm kiếm hoặc chọn bộ lọc "Tất cả".
                  </p>
                </div>
              `
            : html`
                <!-- Bảng Desktop (md trở lên) -->
                <div className="hidden md:block bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 text-xs uppercase tracking-wider">
                          <th className="py-3.5 px-3 font-bold text-center w-14">STT</th>
                          <th className="py-3.5 px-3 font-bold min-w-[200px]">Hộ vay & Số TK Tiền gửi</th>
                          <th className="py-3.5 px-3 font-bold min-w-[250px]">Danh sách món vay (Mẫu 13/TD)</th>
                          <th className="py-3.5 px-3 font-bold text-right">Lãi tháng này</th>
                          <th className="py-3.5 px-3 font-bold text-right min-w-[140px]">Tiền gửi TK</th>
                          <th className="py-3.5 px-3 font-bold text-right min-w-[160px]">Tổng nộp (Làm tròn)</th>
                          <th className="py-3.5 px-3 font-bold text-center min-w-[235px]">Trạng thái & Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        ${filteredHouseholds.map((h) => {
                          const calc = computeHouseholdTotals(h);
                          const isPaid = calc.isPaidDot1;
                          const isMultiLoan = (h.monVay || []).length > 1;
                          return html`
                            <tr
                              key=${h.stt}
                              className=${`transition-colors ${
                                isPaid
                                  ? "bg-emerald-50/75 hover:bg-emerald-50"
                                  : calc.isZeroDebtNoCollect
                                  ? "bg-slate-50/80 hover:bg-slate-100/70"
                                  : "bg-white hover:bg-slate-50/80"
                              }`}
                            >
                              <td className="py-3.5 px-3 text-center font-bold text-slate-600 align-top">
                                ${String(h.stt).padStart(2, "0")}
                              </td>

                              <td className="py-3.5 px-3 align-top">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <${HouseholdNameInlineEditor}
                                    household=${h}
                                    readOnly=${isArchivedView || !isAdmin}
                                    onSave=${handleUpdateHouseholdName}
                                    nameClassName="text-base font-extrabold text-slate-900"
                                  />
                                  ${isMultiLoan &&
                                  html`
                                    <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[11px] font-bold">
                                      ${h.monVay.length} món vay
                                    </span>
                                  `}
                                  ${calc.isLeaderExempt &&
                                  html`
                                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold">
                                      Tổ trưởng • Gửi TK
                                    </span>
                                  `}
                                  ${calc.isZeroDebtNoCollect &&
                                  html`
                                    <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[11px] font-bold">
                                      Hết dư nợ - Không thu
                                    </span>
                                  `}
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5">
                                  Mã KH: <span className="font-mono font-semibold">${h.maKhachHang}</span>
                                </div>
                                <div className="mt-2 inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1">
                                  <span className="text-[11px] font-semibold text-emerald-800">TK VBSP:</span>
                                  <span className="font-mono font-extrabold text-emerald-950 text-sm tracking-wide">
                                    ${h.soTaiKhoanTienGui}
                                  </span>
                                  <${CopyButton}
                                    text=${h.soTaiKhoanTienGui}
                                    compact=${true}
                                    onCopied=${(t) => addToast(`Đã sao chép STK ${h.hoTen}: ${t}`)}
                                  />
                                </div>
                                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                                  TK kỳ trước: <strong>${formatVND(h.soDuKyTruoc)}</strong>
                                </div>
                              </td>

                              <td className="py-3.5 px-3 align-top">
                                ${h.monVay && h.monVay.length > 0
                                  ? html`
                                      <div className="space-y-1.5">
                                        ${h.monVay.map(
                                          (m, idx) => html`
                                            <div
                                              key=${idx}
                                              className="bg-slate-50/90 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
                                            >
                                              <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-1.5">
                                                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                                                    ${m.chuongTrinh}
                                                  </span>
                                                  <span className="font-mono font-semibold text-slate-700">
                                                    ${m.maMonVay}
                                                  </span>
                                                </div>
                                                <span className="font-bold text-slate-900 tabular-nums">
                                                  Lãi: ${formatVND(m.laiThangNay)}
                                                </span>
                                              </div>
                                              <div className="text-slate-500 mt-0.5 flex items-center justify-between">
                                                <span>Dư nợ: <strong className="text-slate-700">${formatVND(m.duNo)}</strong></span>
                                                ${m.hanTra ? html`<span>Hạn: ${m.hanTra}</span>` : ""}
                                              </div>
                                            </div>
                                          `
                                        )}
                                      </div>
                                    `
                                  : html`
                                      <div className="text-xs text-slate-500 italic py-1">
                                        ${calc.isLeaderExempt
                                          ? "Không có dư nợ vay (Tổ trưởng gửi tiết kiệm định kỳ)"
                                          : "Đã hết dư nợ vay (Không thu tiền gửi hàng tháng)"}
                                      </div>
                                    `}
                              </td>

                              <td className="py-3.5 px-3 text-right align-top">
                                <div className="font-bold text-slate-900 text-base tabular-nums">
                                  ${formatVND(calc.tongLai)}
                                </div>
                                ${isMultiLoan &&
                                html`
                                  <div className="text-[11px] text-purple-700 font-semibold mt-0.5">
                                    Gộp ${h.monVay.length} món
                                  </div>
                                `}
                              </td>

                              <td className="py-3.5 px-3 text-right align-top">
                                <${SavingsInlineEditor}
                                  household=${h}
                                  readOnly=${isArchivedView || !isAdmin}
                                  locked=${isPaid}
                                  onSave=${handleUpdateSavings}
                                />
                                ${calc.tienTietKiemDot2 > 0 &&
                                html`
                                  <div className="text-[11px] font-bold text-amber-700 mt-1 tabular-nums">
                                    + Đợt 2: ${formatVND(calc.tienTietKiemDot2)}
                                  </div>
                                  <div className="text-[11px] font-extrabold text-emerald-800 tabular-nums">
                                    Tổng TK: ${formatVND(calc.tongTietKiemThucThu)}
                                  </div>
                                `}
                              </td>

                              <td className="py-3.5 px-3 text-right align-top">
                                <div className="text-lg font-extrabold text-[#007a43] tabular-nums">
                                  ${formatVND(isPaid ? calc.tongThucThu : calc.tongLamTron)}
                                </div>
                                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                                  Gốc Đợt 1: ${formatVND(calc.tongGoc)}
                                  ${calc.chenhLechLamTron > 0
                                    ? ` (+${formatVND(calc.chenhLechLamTron, false)})`
                                    : ""}
                                </div>
                              </td>

                              <td className="py-3.5 px-3 align-top text-center">
                                ${isPaid
                                  ? html`
                                      <div className="space-y-1.5">
                                        <button
                                          type="button"
                                          onClick=${() => setModalInfo({ stt: h.stt, mode: "dot1" })}
                                          className="w-full px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                                        >
                                          <${Icon} name="Lock" className="w-3.5 h-3.5" />
                                          <span>Đã hoàn thành kỳ này</span>
                                        </button>
                                        <div className="text-[11px] text-emerald-900 font-semibold">
                                          ${getMethodText(h.paymentStatus)} • ${formatDateTimeVN(h.paidAt)}
                                        </div>
                                        ${h.paymentStatus === "paid_vbsp" &&
                                        !h.reconciled &&
                                        html`
                                          <div className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                            Chờ Tổ trưởng đối soát
                                          </div>
                                        `}
                                        <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
                                          ${!isArchivedView &&
                                          (calc.isPaidDot2
                                            ? html`
                                                <span className="px-2.5 py-1.5 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-extrabold inline-flex items-center gap-1">
                                                  <${Icon} name="Lock" className="w-3.5 h-3.5" />
                                                  <span>Đã khóa Đợt 2</span>
                                                </span>
                                              `
                                            : html`
                                                <button
                                                  type="button"
                                                  onClick=${() => setModalInfo({ stt: h.stt, mode: "dot2" })}
                                                  className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                                                >
                                                  <${Icon} name="PlusCircle" className="w-3.5 h-3.5" />
                                                  <span>Nộp thêm TK (Đợt 2)</span>
                                                </button>
                                              `)}
                                          <button
                                            type="button"
                                            onClick=${() => setReceiptHousehold(h)}
                                            className="px-2.5 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs font-bold flex items-center gap-1 cursor-pointer"
                                          >
                                            <${Icon} name="Printer" className="w-3.5 h-3.5" />
                                            <span>Biên lai</span>
                                          </button>
                                          ${!isArchivedView &&
                                          isAdmin &&
                                          html`
                                            <button
                                              type="button"
                                              onClick=${() => setCancelTargetHousehold(h)}
                                              className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                                            >
                                              <span>🔄 Hủy nộp / Hoàn tác</span>
                                            </button>
                                          `}
                                        </div>
                                        ${!isArchivedView &&
                                        isAdmin &&
                                        html`
                                          <button
                                            type="button"
                                            onClick=${() => setEditTargetHousehold(h)}
                                            className="w-full px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                                          >
                                            <span>✏️ Sửa tên / Dư nợ</span>
                                          </button>
                                        `}
                                      </div>
                                    `
                                  : calc.isZeroDebtNoCollect
                                  ? html`
                                      <div className="space-y-1.5">
                                        <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold">
                                          <${Icon} name="Info" className="w-4 h-4 text-slate-500" />
                                          <span>Đã hết dư nợ - Không thu</span>
                                        </div>
                                        ${!isArchivedView &&
                                        isAdmin &&
                                        html`
                                          <button
                                            type="button"
                                            onClick=${() => setEditTargetHousehold(h)}
                                            className="w-full px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                                          >
                                            <span>✏️ Sửa tên / Dư nợ</span>
                                          </button>
                                        `}
                                      </div>
                                    `
                                  : html`
                                      <div className="space-y-1.5">
                                        <button
                                          type="button"
                                          onClick=${() => setModalInfo({ stt: h.stt, mode: "dot1" })}
                                          className="w-full px-3 py-2.5 rounded-xl bg-[#007a43] hover:bg-[#006636] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                                        >
                                          <${Icon} name="QrCode" className="w-4 h-4" />
                                          <span>Nộp tiền / Lấy mã QR</span>
                                        </button>
                                        ${!isArchivedView &&
                                        isAdmin &&
                                        html`
                                          <button
                                            type="button"
                                            onClick=${() => setQuickCashHousehold(h)}
                                            className="w-full px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer transition"
                                          >
                                            <${Icon} name="Banknote" className="w-3.5 h-3.5 text-amber-700" />
                                            <span>Tổ trưởng đã thu tiền mặt</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick=${() => setEditTargetHousehold(h)}
                                            className="w-full px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                                          >
                                            <span>✏️ Sửa tên / Dư nợ</span>
                                          </button>
                                        `}
                                      </div>
                                    `}
                              </td>
                            </tr>
                          `;
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <!-- Danh sách Card cho Điện thoại (< md) -->
                <div className="md:hidden space-y-3">
                  ${filteredHouseholds.map((h) => {
                    const calc = computeHouseholdTotals(h);
                    const isPaid = calc.isPaidDot1;
                    const isMultiLoan = (h.monVay || []).length > 1;
                    return html`
                      <div
                        key=${h.stt}
                        className=${`rounded-2xl p-4 shadow-sm border-2 transition ${
                          isPaid
                            ? "bg-emerald-50 border-emerald-400"
                            : calc.isZeroDebtNoCollect
                            ? "bg-slate-50 border-slate-200"
                            : "bg-white border-slate-200"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-bold">
                                #${String(h.stt).padStart(2, "0")}
                              </span>
                              <${HouseholdNameInlineEditor}
                                household=${h}
                                readOnly=${isArchivedView || !isAdmin}
                                onSave=${handleUpdateHouseholdName}
                                nameClassName="text-lg font-extrabold text-slate-900"
                              />
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              Mã KH: <span className="font-mono">${h.maKhachHang}</span>
                              ${isMultiLoan ? ` • ${h.monVay.length} món vay` : ""}
                              ${calc.isLeaderExempt
                                ? " • Tổ trưởng (Thu TK 150k)"
                                : calc.isZeroDebtNoCollect
                                ? " • Đã hết dư nợ - Không thu"
                                : ""}
                            </div>
                          </div>
                          ${isPaid
                            ? html`
                                <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold shrink-0">
                                  Đã hoàn thành
                                </span>
                              `
                            : calc.isZeroDebtNoCollect &&
                              html`
                                <span className="px-2.5 py-1 rounded-full bg-slate-200 text-slate-700 text-[11px] font-bold shrink-0">
                                  Không thu
                                </span>
                              `}
                        </div>

                        <!-- Số TK Tiền gửi VBSP nổi bật -->
                        <div className="mt-3 flex items-center justify-between gap-2 bg-emerald-50/90 border border-emerald-200 rounded-xl px-3 py-2">
                          <div>
                            <div className="text-[11px] font-semibold text-emerald-800">Số TK tiền gửi VBSP</div>
                            <div className="font-mono text-base font-extrabold text-emerald-950 tracking-wider">
                              ${h.soTaiKhoanTienGui}
                            </div>
                          </div>
                          <${CopyButton}
                            text=${h.soTaiKhoanTienGui}
                            compact=${true}
                            onCopied=${(t) => addToast(`Đã sao chép STK ${h.hoTen}: ${t}`)}
                          />
                        </div>

                        <!-- Chi tiết món vay -->
                        ${h.monVay && h.monVay.length > 0 &&
                        html`
                          <div className="mt-2.5 space-y-1.5">
                            ${h.monVay.map(
                              (m, i) => html`
                                <div
                                  key=${i}
                                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs flex items-center justify-between"
                                >
                                  <div>
                                    <span className="font-bold text-emerald-800">${m.chuongTrinh}</span>
                                    <span className="text-slate-500 ml-1.5 font-mono">${m.maMonVay}</span>
                                    <div className="text-slate-500">Dư nợ: ${formatVND(m.duNo)}</div>
                                  </div>
                                  <div className="font-bold text-slate-900 tabular-nums">
                                    Lãi: ${formatVND(m.laiThangNay)}
                                  </div>
                                </div>
                              `
                            )}
                          </div>
                        `}

                        <!-- Bảng tính tiền -->
                        <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-1.5 text-sm">
                          <div className="flex justify-between">
                            <span className="text-slate-600">Lãi tháng này:</span>
                            <span className="font-bold text-slate-900 tabular-nums">${formatVND(calc.tongLai)}</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-slate-600">Tiền gửi tiết kiệm Đợt 1:</span>
                            <${SavingsInlineEditor}
                              household=${h}
                              readOnly=${isArchivedView || !isAdmin}
                              locked=${isPaid}
                              onSave=${handleUpdateSavings}
                            />
                          </div>
                          ${calc.tienTietKiemDot2 > 0 &&
                          html`
                            <div className="flex justify-between text-xs text-amber-800 font-bold">
                              <span>Nộp thêm tiết kiệm (Đợt 2):</span>
                              <span className="tabular-nums">+${formatVND(calc.tienTietKiemDot2)}</span>
                            </div>
                          `}
                          <div className="flex justify-between text-xs text-slate-500">
                            <span>Tổng gốc Đợt 1:</span>
                            <span className="tabular-nums">${formatVND(calc.tongGoc)}</span>
                          </div>
                          <div className="flex justify-between items-baseline pt-1">
                            <span className="font-bold text-slate-900">
                              ${isPaid ? "Tổng thực thu:" : "Tổng nộp (làm tròn):"}
                            </span>
                            <span className="text-xl font-extrabold text-[#007a43] tabular-nums">
                              ${formatVND(isPaid ? calc.tongThucThu : calc.tongLamTron)}
                            </span>
                          </div>
                        </div>

                        <!-- Nút hành động mobile -->
                        <div className="mt-3.5">
                          ${isPaid
                            ? html`
                                <div className="text-xs text-emerald-800 mb-2">
                                  ${getMethodText(h.paymentStatus)} • <strong>${formatDateTimeVN(h.paidAt)}</strong>
                                </div>
                                <div className="space-y-2">
                                  <button
                                    type="button"
                                    onClick=${() => setModalInfo({ stt: h.stt, mode: "dot1" })}
                                    className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
                                  >
                                    <${Icon} name="Lock" className="w-4 h-4" />
                                    <span>Đã hoàn thành kỳ này</span>
                                  </button>
                                  <div className="grid grid-cols-2 gap-2">
                                    ${!isArchivedView &&
                                    (calc.isPaidDot2
                                      ? html`
                                          <div className="py-2.5 px-2 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-900 font-extrabold text-xs flex items-center justify-center gap-1">
                                            <${Icon} name="Lock" className="w-4 h-4" />
                                            <span>Đã khóa Đợt 2</span>
                                          </div>
                                        `
                                      : html`
                                          <button
                                            type="button"
                                            onClick=${() => setModalInfo({ stt: h.stt, mode: "dot2" })}
                                            className="py-2.5 px-2 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1 cursor-pointer"
                                          >
                                            <${Icon} name="PlusCircle" className="w-4 h-4" />
                                            <span>Nộp thêm TK (Đợt 2)</span>
                                          </button>
                                        `)}
                                    <button
                                      type="button"
                                      onClick=${() => setReceiptHousehold(h)}
                                      className=${`py-2.5 px-3 rounded-xl bg-white border border-emerald-400 text-emerald-800 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                                        isArchivedView ? "col-span-2" : ""
                                      }`}
                                    >
                                      <${Icon} name="Printer" className="w-4 h-4" />
                                      <span>Biên lai 01/BL</span>
                                    </button>
                                  </div>
                                  ${!isArchivedView &&
                                  isAdmin &&
                                  html`
                                    <div className="grid grid-cols-2 gap-2">
                                      <button
                                        type="button"
                                        onClick=${() => setCancelTargetHousehold(h)}
                                        className="py-2 px-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                                      >
                                        <span>🔄 Hủy nộp / Hoàn tác</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick=${() => setEditTargetHousehold(h)}
                                        className="py-2 px-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                                      >
                                        <span>✏️ Sửa tên / Dư nợ</span>
                                      </button>
                                    </div>
                                  `}
                                </div>
                              `
                            : calc.isZeroDebtNoCollect
                            ? html`
                                <div className="space-y-2">
                                  <div className="w-full py-2.5 px-4 rounded-xl bg-slate-200/80 text-slate-700 font-bold text-sm text-center">
                                    Đã hết dư nợ - Không thu
                                  </div>
                                  ${!isArchivedView &&
                                  isAdmin &&
                                  html`
                                    <button
                                      type="button"
                                      onClick=${() => setEditTargetHousehold(h)}
                                      className="w-full py-2 px-3 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                                    >
                                      <span>✏️ Sửa tên / Dư nợ</span>
                                    </button>
                                  `}
                                </div>
                              `
                            : html`
                                <div className="space-y-2">
                                  <button
                                    type="button"
                                    onClick=${() => setModalInfo({ stt: h.stt, mode: "dot1" })}
                                    className="w-full py-3 px-4 rounded-xl bg-[#007a43] hover:bg-[#006636] text-white font-bold text-base flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                                  >
                                    <${Icon} name="QrCode" className="w-5 h-5" />
                                    <span>Nộp tiền / Lấy mã QR</span>
                                  </button>
                                  ${!isArchivedView &&
                                  isAdmin &&
                                  html`
                                    <button
                                      type="button"
                                      onClick=${() => setQuickCashHousehold(h)}
                                      className="w-full py-2.5 px-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                      <${Icon} name="Banknote" className="w-4 h-4 text-amber-700" />
                                      <span>Tổ trưởng đã thu tiền mặt</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick=${() => setEditTargetHousehold(h)}
                                      className="w-full py-2 px-3 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                                    >
                                      <span>✏️ Sửa tên / Dư nợ</span>
                                    </button>
                                  `}
                                </div>
                              `}
                        </div>
                      </div>
                    `;
                  })}
                </div>
              `}
        </main>

        <!-- FOOTER CỐ ĐỊNH -->
        <footer className="fixed bottom-0 inset-x-0 z-40 bg-emerald-950/95 backdrop-blur-sm border-t border-emerald-800 py-2.5 px-4 text-center text-xs sm:text-sm text-emerald-50 shadow-lg no-print">
          <div className="max-w-7xl mx-auto font-semibold tracking-wide">
            ${COPYRIGHT_TEXT}
          </div>
        </footer>

        <!-- MODAL THANH TOÁN ĐỢT 1 & ĐỢT 2 -->
        ${modalHousehold &&
        html`
          <${PaymentModal}
            household=${modalHousehold}
            initialMode=${modalInfo ? modalInfo.mode : "dot1"}
            period=${activePeriod}
            readOnly=${Boolean(isArchivedView)}
            isAdmin=${isAdmin}
            onClose=${() => setModalInfo(null)}
            onUpdateSavings=${handleUpdateSavings}
            onConfirmDot1=${handleConfirmDot1}
            onConfirmDot2=${handleConfirmDot2}
            onToggleReconciled=${handleToggleReconciled}
            onRequestCancelPayment=${(h) => setCancelTargetHousehold(h)}
            onRequestEditHousehold=${(h) => {
              setModalInfo(null);
              setEditTargetHousehold(h);
            }}
            onOpenReceipt=${(h) => {
              setModalInfo(null);
              setReceiptHousehold(h);
            }}
            onNotify=${(msg) => addToast(msg, "info")}
          />
        `}

        <!-- MODAL ĐĂNG NHẬP TỔ TRƯỞNG -->
        ${showLoginModal &&
        html`
          <${AdminLoginModal}
            onClose=${() => setShowLoginModal(false)}
            onLoginSuccess=${handleAdminLoginSuccess}
          />
        `}

        <!-- MODAL XÁC NHẬN HỦY NỘP / HOÀN TÁC (CHỈ ADMIN) -->
        ${isAdmin &&
        cancelTargetHousehold &&
        html`
          <${CancelPaymentConfirmModal}
            household=${cancelTargetHousehold}
            period=${activePeriod}
            onClose=${() => setCancelTargetHousehold(null)}
            onConfirmCancel=${handleCancelPayment}
          />
        `}

        <!-- MODAL SỬA DƯ NỢ & SỐ LIỆU (CHỈ ADMIN) -->
        ${isAdmin &&
        editTargetHousehold &&
        html`
          <${EditHouseholdDataModal}
            household=${editTargetHousehold}
            onClose=${() => setEditTargetHousehold(null)}
            onSaveEdit=${handleSaveHouseholdEdit}
          />
        `}

        <!-- MODAL XÁC NHẬN ĐẶT LẠI DỮ LIỆU GỐC (CHỈ ADMIN) -->
        ${isAdmin &&
        showResetModal &&
        html`
          <${ResetDefaultConfirmModal}
            onClose=${() => setShowResetModal(false)}
            onConfirmReset=${handleResetToDefault}
          />
        `}

        <!-- MODAL XÁC NHẬN NHANH TIỀN MẶT TỔ TRƯỞNG (CHỈ ADMIN) -->
        ${isAdmin &&
        quickCashHousehold &&
        html`
          <${QuickCashConfirmModal}
            household=${quickCashHousehold}
            period=${activePeriod}
            onClose=${() => setQuickCashHousehold(null)}
            onConfirmCash=${(stt, amount, note) =>
              handleConfirmDot1(stt, "paid_leader_cash", amount, note)
            }
          />
        `}

        <!-- MODAL BIÊN LAI MẪU 01/BL -->
        ${receiptHousehold &&
        html`
          <${ReceiptModal}
            household=${activeHouseholds.find((x) => x.stt === receiptHousehold.stt) || receiptHousehold}
            period=${activePeriod}
            onClose=${() => setReceiptHousehold(null)}
          />
        `}

        <!-- MODAL NHẬP BẢNG KÊ THÁNG MỚI (CHỈ ADMIN) -->
        ${isAdmin &&
        showImportModal &&
        html`
          <${ImportModal}
            currentPeriod=${appState.currentPeriod}
            currentHouseholds=${appState.households}
            onClose=${() => setShowImportModal(false)}
            onApplyImport=${handleApplyImport}
          />
        `}

        <!-- MODAL CÀI ĐẶT FIREBASE REALTIME (CHỈ ADMIN) -->
        ${isAdmin &&
        showFirebaseModal &&
        html`
          <${FirebaseConfigModal}
            currentConfig=${firebaseConfig}
            syncStatus=${syncStatus}
            syncMessage=${syncMessage}
            onClose=${() => setShowFirebaseModal(false)}
            onSaveConfig=${handleSaveFirebaseConfig}
            onDisconnect=${handleDisconnectFirebase}
          />
        `}

        <!-- TOAST NOTIFICATIONS -->
        <div className="fixed bottom-14 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full px-3 sm:px-0 pointer-events-none no-print">
          ${toasts.map(
            (t) => html`
              <div
                key=${t.id}
                className=${`toast-enter pointer-events-auto rounded-xl shadow-lg px-4 py-3 flex items-center gap-2.5 text-sm font-bold text-white ${
                  t.type === "info" ? "bg-slate-800" : "bg-[#007a43]"
                }`}
              >
                <${Icon}
                  name=${t.type === "info" ? "Info" : "CheckCircle2"}
                  className="w-5 h-5 shrink-0"
                />
                <span>${t.message}</span>
              </div>
            `
          )}
        </div>
      </div>
    `;
  }

  const root = ReactDOM.createRoot(document.getElementById("root"));
  root.render(html`<${App} />`);
})();
