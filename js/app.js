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
        official && h.maKhachHang === official.maKhachHang && !h._customAccountEdited
          ? official.soTaiKhoanTienGui
          : h.soTaiKhoanTienGui;
      const syncedMonVay = Array.isArray(h.monVay)
        ? h.monVay.map((m) => {
            if (
              !h._customDebtEdited &&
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

  // Modal Đăng nhập Tổ trưởng (Bảo mật - tuyệt đối không hiển thị gợi ý tài khoản/mật khẩu)
  function AdminLoginModal({ onClose, onLoginSuccess }) {
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [error, setError] = useState("");

    const handleSubmit = (e) => {
      e.preventDefault();
      setError("");
      if (
        username.trim() === ADMIN_CREDENTIALS.username &&
        password === ADMIN_CREDENTIALS.password
      ) {
        onLoginSuccess();
        onClose();
      } else {
        setError("Tên đăng nhập hoặc mật khẩu không chính xác.");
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
              <span>Đăng nhập Tổ trưởng / Quản trị</span>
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
              <label className="block text-sm font-bold text-slate-800 mb-1.5">
                Tên đăng nhập
              </label>
              <input
                type="text"
                autoFocus
                autoComplete="off"
                value=${username}
                onChange=${(e) => setUsername(e.target.value)}
