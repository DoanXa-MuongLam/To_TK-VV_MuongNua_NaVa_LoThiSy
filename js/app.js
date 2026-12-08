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
        official && h.maKhachHang === official.maKhachHang
          ? official.soTaiKhoanTienGui
          : h.soTaiKhoanTienGui;
      const candidate = {
        ...h,
        soTaiKhoanTienGui: syncedAcc,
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
            households: parsed.households,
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
                  Truy cập <strong>console.firebase.google.com</strong> → Tạo Project → Chọn mục{" "}
                  <strong>Build → Realtime Database → Create Database</strong> (chọn Test Mode).
                </li>
                <li>
                  Vào <strong>Project Settings → Your apps → Web (&lt;/&gt;)</strong> → Sao chép đoạn{" "}
                  <code className="bg-slate-200 px-1 rounded">firebaseConfig</code> (đảm bảo có dòng{" "}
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
                            className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm flex items-center gap-2 shadow cursor-pointer"
                          >
                            <${Icon} name="PiggyBank" className="w-4 h-4" />
                            <span>Nộp thêm tiết kiệm (Đợt 2)</span>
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

                    <!-- Cột phải: 3 Hình thức nộp tiền -->
                    <div className="lg:col-span-6 flex flex-col">
                      <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl mb-3">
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

                        <!-- Nút Xác nhận theo hình thức đang chọn -->
                        ${!readOnly &&
                        html`
                          <div className="mt-3 pt-3 border-t border-slate-200 space-y-2.5">
                            <input
                              type="text"
                              value=${note}
                              onChange=${(e) => setNote(e.target.value)}
                              placeholder="Ghi chú giao dịch (nếu có)..."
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
                                        ? `Xác nhận đã CK Đợt 2 vào TK VBSP (${formatVND(parsedDot2Amount)})`
                                        : activeMethodTab === "leader_qr"
                                        ? `Xác nhận đã CK Đợt 2 qua Tổ trưởng (${formatVND(parsedDot2Amount)})`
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
                                        ? `Tôi đã chuyển khoản vào TK VBSP (${formatVND(dot1Calc.tongLamTron)})`
                                        : activeMethodTab === "leader_qr"
                                        ? `Tôi đã CK qua Tổ trưởng Agribank (${formatVND(dot1Calc.tongLamTron)})`
                                        : `Tổ trưởng đã thu tiền mặt trực tiếp (${formatVND(dot1Calc.tongLamTron)})`}
                                    </span>
                                  </button>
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

    // Modal Đăng nhập Tổ trưởng (Ẩn hoàn toàn gợi ý tên đăng nhập/mật khẩu)
  function AdminLoginModal({ onClose, onSuccess }) {
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [err, setErr] = useState("");

    const handleLogin = (e) => {
      e.preventDefault();
      if (username.trim() === "QuyenSy" && password === "Quyen@sy93") {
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
            <button type="button" onClick=${onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
              <${Icon} name="X" className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit=${handleLogin} className="p-5 space-y-4">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">Tên đăng nhập</label>
              <input
                type="text"
                autoFocus
                autoComplete="off"
                value=${username}
                onChange=${(e) => { setUsername(e.target.value); setErr(""); }}
                placeholder="Nhập tên đăng nhập"
                className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 text-sm font-semibold focus:outline-none focus:border-[#007a43]"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">Mật khẩu</label>
              <div className="relative">
                <input
                  type=${showPass ? "text" : "password"}
                  autoComplete="off"
                  value=${password}
                  onChange=${(e) => { setPassword(e.target.value); setErr(""); }}
                  placeholder="Nhập mật khẩu"
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl border-2 border-slate-200 text-sm font-semibold focus:outline-none focus:border-[#007a43]"
                />
                <button
                  type="button"
                  onClick=${() => setShowPass(!showPass)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <${Icon} name=${showPass ? "EyeOff" : "Eye"} className="w-4 h-4" />
                </button>
              </div>
            </div>

            ${err && html`
              <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl px-3.5 py-2.5 text-xs font-bold">
                ${err}
              </div>
            `}

            <div className="flex gap-2.5 pt-1">
              <button type="button" onClick=${onClose} className="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">
                Đóng
              </button>
              <button type="submit" className="flex-[2] py-2.5 px-4 rounded-xl bg-[#007a43] hover:bg-[#006636] text-white font-bold shadow cursor-pointer">
                Đăng nhập
              </button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  // Modal Sửa Dư nợ / Lãi / Số TK Tiền gửi (Chỉ dành cho Tổ trưởng)
  function EditHouseholdModal({ household, onClose, onSave }) {
    const [soTK, setSoTK] = useState(household.soTaiKhoanTienGui || "");
    const [monVayList, setMonVayList] = useState(() =>
      Array.isArray(household.monVay) ? household.monVay.map((m) => ({ ...m })) : []
    );

    const handleLoanFieldChange = (idx, field, value) => {
      setMonVayList((prev) =>
        prev.map((item, i) => {
          if (i !== idx) return item;
          const num = Math.max(0, parseInt(String(value).replace(/[^\d]/g, ""), 10) || 0);
          return { ...item, [field]: num };
        })
      );
    };

    const handleSave = (e) => {
      e.preventDefault();
      onSave(household.stt, {
        soTaiKhoanTienGui: soTK.trim() || household.soTaiKhoanTienGui,
        monVay: monVayList
      });
    };

    return html`
      <div
        className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto no-print"
        onClick=${onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-xl my-4 overflow-hidden border border-emerald-100"
          onClick=${(e) => e.stopPropagation()}
        >
          <div className="bg-gradient-to-r from-[#005c30] to-[#008749] text-white px-5 py-4 flex items-center justify-between">
            <div>
              <h3 className="font-extrabold text-lg">Chỉnh sửa Dư nợ & Số liệu hộ vay</h3>
              <p className="text-emerald-100 text-xs mt-0.5">
                STT #${household.stt} • <strong>${household.hoTen}</strong> (${household.maKhachHang})
              </p>
            </div>
            <button type="button" onClick=${onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
              <${Icon} name="X" className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit=${handleSave} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto text-sm">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Số tài khoản tiền gửi VBSP:</label>
              <input
                type="text"
                value=${soTK}
                onChange=${(e) => setSoTK(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border-2 border-slate-200 font-mono font-bold text-slate-900 focus:outline-none focus:border-[#007a43]"
              />
            </div>

            ${monVayList.map(
              (m, idx) => html`
                <div key=${idx} className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-800">
                    <span>Món #${idx + 1} • ${m.chuongTrinh}</span>
                    <span className="font-mono text-slate-600">Mã: ${m.maMonVay}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Dư nợ hiện tại (VNĐ):</label>
                      <input
                        type="number"
                        min="0"
                        step="1000"
                        value=${m.duNo}
                        onChange=${(e) => handleLoanFieldChange(idx, "duNo", e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Lãi tháng này (VNĐ):</label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value=${m.laiThangNay}
                        onChange=${(e) => handleLoanFieldChange(idx, "laiThangNay", e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-bold text-emerald-800"
                      />
                    </div>
                  </div>
                </div>
              `
            )}

            <div className="flex justify-end gap-2.5 pt-1">
              <button type="button" onClick=${onClose} className="px-4 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">
                Hủy
              </button>
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#007a43] hover:bg-[#006636] text-white font-bold shadow cursor-pointer">
                Lưu thay đổi
              </button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  // Ứng dụng chính
  function App() {
    const ADMIN_KEY = "vbsp_to_0138714_admin_auth_v1";
    const [appState, setAppState] = useState(loadInitialState);
    const [isAdmin, setIsAdmin] = useState(() => {
      try { return localStorage.getItem(ADMIN_KEY) === "true"; } catch (e) { return false; }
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


  const root = ReactDOM.createRoot(document.getElementById("root"));
  root.render(html`<${App} />`);
})();
