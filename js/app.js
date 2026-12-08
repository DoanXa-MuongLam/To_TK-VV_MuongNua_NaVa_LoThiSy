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
placeholder="Nhập tên đăng nhập"
className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#007a43]"
/>
Mật khẩu
<input
type=${showPass ? "text" : "password"}
autoComplete="off"
value=${password}
onChange=${(e) => setPassword(e.target.value)}
placeholder="Nhập mật khẩu"
className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border-2 border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#007a43]"
/>
<button
type="button"
onClick=${() => setShowPass(!showPass)}
className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
tabIndex="-1"
>
<${Icon} name=${showPass ? "EyeOff" : "Eye"} className="w-4 h-4" />


${error &&
html<div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-xs font-bold flex items-center gap-2"> <${Icon} name="AlertCircle" className="w-4 h-4 shrink-0 text-rose-600" /> <span>${error}</span> </div>}
Đóng


<${Icon} name="LogIn" className="w-4 h-4" />
Đăng nhập





`;
}
// Modal Sửa Dư nợ / Lãi / Số TK dành riêng cho Tổ trưởng
function EditHouseholdDebtModal({ household, period, onClose, onSaveEdit }) {
const [soTaiKhoanTienGui, setSoTaiKhoanTienGui] = useState(
household.soTaiKhoanTienGui || ""
);
const [monVayList, setMonVayList] = useState(() =>
Array.isArray(household.monVay)
? household.monVay.map((m) => ({
...m,
duNo: String(m.duNo || 0),
laiThangNay: String(m.laiThangNay || 0)
}))
: []
);
const handleLoanFieldChange = (index, field, value) => {
const cleanDigits = String(value).replace(/[^\d]/g, "");
setMonVayList((prev) =>
prev.map((item, idx) =>
idx === index ? { ...item, [field]: cleanDigits } : item
)
);
};
const handleSubmit = (e) => {
e.preventDefault();
const updatedLoans = monVayList.map((m) => ({
...m,
duNo: Math.max(0, parseInt(m.duNo, 10) || 0),
laiThangNay: Math.max(0, parseInt(m.laiThangNay, 10) || 0)
}));
onSaveEdit(household.stt, {
soTaiKhoanTienGui: soTaiKhoanTienGui.trim(),
monVay: updatedLoans
});
onClose();
};
const totalNewDebt = monVayList.reduce(
(sum, m) => sum + (parseInt(m.duNo, 10) || 0),
0
);
const totalNewInterest = monVayList.reduce(
(sum, m) => sum + (parseInt(m.laiThangNay, 10) || 0),
0
);
return html`

<div
className="bg-white rounded-2xl shadow-2xl w-full max-w-xl my-4 overflow-hidden border border-emerald-100"
onClick=${(e) => e.stopPropagation()}
>



<${Icon} name="Pencil" className="w-5 h-5" />
Chỉnh sửa Dư nợ & Số liệu hộ vay
Hộ: \({household.hoTen}</strong> (STT #\){household.stt}) • Kỳ Tháng ${period}
<${Icon} name="X" className="w-5 h-5" />

Số tài khoản tiền gửi VBSP:
<input
type="text"
required
value=${soTaiKhoanTienGui}
onChange=${(e) => setSoTaiKhoanTienGui(e.target.value)}
className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 font-mono font-bold text-slate-900 focus:outline-none focus:border-[#007a43]"
/>
Danh sách món vay (${monVayList.length} món):

${monVayList.length === 0
? html<div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600"> Hộ này hiện không có món vay nào trong danh sách. </div>
: monVayList.map(
(m, idx) => html`



${m.chuongTrinh}


Mã món: ${m.maMonVay}



Dư nợ hiện tại (VNĐ):
<input
type="number"
min="0"
step="1000"
value=${m.duNo}
onChange=${(e) =>
handleLoanFieldChange(idx, "duNo", e.target.value)
}
className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 bg-white font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#007a43]"
/>

Lãi tháng này (VNĐ):
<input
type="number"
min="0"
step="1"
value=${m.laiThangNay}
onChange=${(e) =>
handleLoanFieldChange(idx, "laiThangNay", e.target.value)
}
className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 bg-white font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#007a43]"
/>



`
)}
Tổng dư nợ sau chỉnh sửa:
${formatVND(totalNewDebt)}


Tổng lãi tháng sau chỉnh sửa:
${formatVND(totalNewInterest)}

${totalNewDebt === 0 &&
household.maKhachHang !== "KH0138714-56" &&
html<div className="text-xs text-amber-800 font-semibold pt-1"> * Dư nợ = 0đ: Hộ sẽ tự động chuyển sang diện "Đã hết dư nợ - Không thu". </div>}
Hủy


<${Icon} name="CheckCircle2" className="w-4 h-4" />
Lưu thay đổi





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
className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl my-4 overflow-hidden border border-emerald-100"
onClick=${(e) => e.stopPropagation()}
>



<${Icon} name="Cloud" className="w-5 h-5" />
Cài đặt Kết nối Đồng bộ Realtime (Firebase)
Giúp Tổ trưởng và toàn bộ 58 hộ xem & cập nhật trạng thái nộp tiền tức thì trên mọi điện thoại
<${Icon} name="X" className="w-5 h-5" />

<div
className=${rounded-xl p-3.5 border flex items-center justify-between gap-3 ${ syncStatus === "connected" ? "bg-emerald-50 border-emerald-200 text-emerald-900" : syncStatus === "error" ? "bg-rose-50 border-rose-200 text-rose-900" : "bg-amber-50 border-amber-200 text-amber-900" }}
>

<span
className=${w-3 h-3 rounded-full shrink-0 ${ syncStatus === "connected" ? "bg-emerald-600 animate-pulse" : syncStatus === "error" ? "bg-rose-600" : "bg-amber-500" }}
>


${syncStatus === "connected"
? "Đang đồng bộ Realtime qua Firebase"
: syncStatus === "error"
? "Lỗi kết nối Firebase"
: "Đang chạy chế độ cục bộ (LocalStorage)"}

${syncMessage}


${currentConfig &&
html<button type="button" onClick=${() => { onDisconnect(); setConfigText(""); }} className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold text-xs cursor-pointer shrink-0" > Ngắt đồng bộ </button>}
