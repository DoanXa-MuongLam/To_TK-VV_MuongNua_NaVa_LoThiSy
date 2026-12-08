// Module Quản trị Tổ trưởng: Đăng nhập (ẩn gợi ý) & Sửa Dư nợ / Số liệu hộ vay
(function () {
  const { useState } = React;
  const html = htm.bind(React.createElement);

  const ADMIN_AUTH_KEY = "vbsp_to_0138714_admin_auth_v1";
  const ADMIN_USER = "QuyenSy";
  const ADMIN_PASS = "Quyen@sy93";

  function AdminLoginModal({ onClose, onSuccess }) {
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [err, setErr] = useState("");

    const handleLogin = (e) => {
      e.preventDefault();
      if (username.trim() === ADMIN_USER && password === ADMIN_PASS) {
        try { localStorage.setItem(ADMIN_AUTH_KEY, "true"); } catch (errStorage) {}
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
            <h3 className="font-extrabold text-lg">Đăng nhập Tổ trưởng</h3>
            <button type="button" onClick=${onClose} className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 font-bold cursor-pointer">
              ✕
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
                  className="w-full px-3.5 py-2.5 pr-14 rounded-xl border-2 border-slate-200 text-sm font-semibold focus:outline-none focus:border-[#007a43]"
                />
                <button
                  type="button"
                  onClick=${() => setShowPass(!showPass)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  ${showPass ? "Ẩn" : "Hiện"}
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
            <button type="button" onClick=${onClose} className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 font-bold cursor-pointer">
              ✕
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

            ${monVayList.length === 0
              ? html`<div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600">Hộ này hiện không có món vay (Dư nợ = 0đ).</div>`
              : monVayList.map(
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

  window.VbspAdmin = {
    AUTH_KEY: ADMIN_AUTH_KEY,
    isAuthenticated: function () {
      try { return localStorage.getItem(ADMIN_AUTH_KEY) === "true"; } catch (e) { return false; }
    },
    logout: function () {
      try { localStorage.removeItem(ADMIN_AUTH_KEY); } catch (e) {}
    },
    AdminLoginModal,
    EditHouseholdModal
  };
})();
