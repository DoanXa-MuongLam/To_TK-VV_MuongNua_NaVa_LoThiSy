// Đồng bộ dữ liệu thời gian thực qua Firebase Realtime Database
// Hỗ trợ chế độ dự phòng LocalStorage khi chưa cấu hình Firebase

window.VbspFirebaseSync = (function () {
  const CFG_STORAGE_KEY = "vbsp_to_0138714_firebase_cfg_v1";
  const CLIENT_ID_KEY = "vbsp_to_0138714_client_id";
  const DB_ROOT_PATH = "vbsp_to_0138714/appState";

  let activeApp = null;
  let activeDbRef = null;
  let activeConnRef = null;
  let activeValueHandler = null;
  let activeConnHandler = null;

  function getClientId() {
    let cid = localStorage.getItem(CLIENT_ID_KEY);
    if (!cid) {
      cid = "dev_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now();
      localStorage.setItem(CLIENT_ID_KEY, cid);
    }
    return cid;
  }

  function loadSavedConfig() {
    try {
      const raw = localStorage.getItem(CFG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.apiKey && parsed.databaseURL) return parsed;
      }
    } catch (e) {
      console.warn("Lỗi đọc cấu hình Firebase:", e);
    }
    if (window.DEFAULT_FIREBASE_CONFIG && window.DEFAULT_FIREBASE_CONFIG.apiKey) {
      return window.DEFAULT_FIREBASE_CONFIG;
    }
    return null;
  }

  function saveConfig(config) {
    if (!config) {
      localStorage.removeItem(CFG_STORAGE_KEY);
      return;
    }
    localStorage.setItem(CFG_STORAGE_KEY, JSON.stringify(config));
  }

  // Cho phép dán trực tiếp cả JSON hoặc đoạn JS `const firebaseConfig = { ... };` từ Firebase Console
  function parseConfigInput(rawText) {
    if (!rawText || !String(rawText).trim()) {
      throw new Error("Vui lòng dán đoạn cấu hình firebaseConfig.");
    }
    let txt = String(rawText).trim();
    const braceStart = txt.indexOf("{");
    const braceEnd = txt.lastIndexOf("}");
    if (braceStart === -1 || braceEnd === -1 || braceEnd <= braceStart) {
      throw new Error("Không tìm thấy cặp dấu ngoặc nhọn { ... } trong cấu hình.");
    }
    txt = txt.slice(braceStart, braceEnd + 1);

    // Chuyển JS object literal sang JSON hợp lệ mà không làm hỏng chuỗi URL "https://..."
    let jsonCandidate = txt
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(['"])?([a-zA-Z0-9_]+)\1\s*:/g, (match, quote, key, offset, fullStr) => {
        // Bỏ qua nếu nằm ngay sau dấu // (như https://) hoặc nằm trong chuỗi URL
        const before = fullStr.slice(Math.max(0, offset - 15), offset);
        if (!quote && !/(?:^|[{,\s\n])$/.test(before.slice(-1))) {
          return match;
        }
        return `"${key}":`;
      })
      .replace(/'([^']*)'/g, '"$1"')
      .replace(/,\s*}/g, "}");

    let cfg;
    try {
      cfg = JSON.parse(jsonCandidate);
    } catch (e) {
      throw new Error("Cú pháp cấu hình không hợp lệ. Vui lòng kiểm tra lại đoạn firebaseConfig.");
    }

    if (!cfg.apiKey || !cfg.projectId) {
      throw new Error("Cấu hình thiếu `apiKey` hoặc `projectId`.");
    }
    if (!cfg.databaseURL) {
      throw new Error(
        "Cấu hình thiếu `databaseURL` của Firebase Realtime Database (vd: https://...-default-rtdb.firebaseio.com)."
      );
    }
    return cfg;
  }

  function sanitizeForFirebase(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function disconnect() {
    try {
      if (activeDbRef && activeValueHandler) {
        activeDbRef.off("value", activeValueHandler);
      }
      if (activeConnRef && activeConnHandler) {
        activeConnRef.off("value", activeConnHandler);
      }
    } catch (e) {
      // ignore
    }
    activeDbRef = null;
    activeConnRef = null;
    activeValueHandler = null;
    activeConnHandler = null;
  }

  async function connect(config, localFallbackState, callbacks) {
    const { onRemoteState, onStatusChange } = callbacks || {};
    disconnect();

    if (!window.firebase || !window.firebase.database) {
      if (onStatusChange) {
        onStatusChange("error", "Không tải được thư viện Firebase SDK. Đang dùng LocalStorage.");
      }
      return false;
    }

    try {
      if (onStatusChange) onStatusChange("connecting", "Đang kết nối Firebase Realtime...");

      const appName = "vbsp-0138714-app";
      const existing = window.firebase.apps.find((a) => a.name === appName);
      if (existing) {
        await existing.delete();
      }
      activeApp = window.firebase.initializeApp(config, appName);
      const db = activeApp.database();
      activeDbRef = db.ref(DB_ROOT_PATH);
      activeConnRef = db.ref(".info/connected");

      activeConnHandler = (snap) => {
        const isConn = Boolean(snap.val());
        if (onStatusChange) {
          onStatusChange(
            isConn ? "connected" : "connecting",
            isConn ? "Đang đồng bộ Realtime" : "Đang chờ kết nối lại..."
          );
        }
      };
      activeConnRef.on("value", activeConnHandler);

      // Kiểm tra dữ liệu ban đầu trên đám mây
      const initialSnap = await activeDbRef.once("value");
      const remoteVal = initialSnap.val();
      if (!remoteVal || !Array.isArray(remoteVal.households) || remoteVal.households.length === 0) {
        const seeded = sanitizeForFirebase({
          ...localFallbackState,
          updatedAt: new Date().toISOString(),
          updatedByClient: getClientId()
        });
        await activeDbRef.set(seeded);
      } else if (onRemoteState) {
        onRemoteState(remoteVal, true);
      }

      // Lắng nghe thay đổi Realtime từ các thiết bị khác
      activeValueHandler = (snap) => {
        const val = snap.val();
        if (!val || !Array.isArray(val.households)) return;
        if (onRemoteState) {
          onRemoteState(val, val.updatedByClient === getClientId());
        }
      };
      activeDbRef.on("value", activeValueHandler);

      return true;
    } catch (err) {
      console.error("Lỗi kết nối Firebase:", err);
      if (onStatusChange) {
        onStatusChange("error", err.message || "Không thể kết nối Firebase Realtime Database.");
      }
      return false;
    }
  }

  async function pushState(state) {
    if (!activeDbRef) return false;
    try {
      const clean = sanitizeForFirebase({
        ...state,
        updatedAt: new Date().toISOString(),
        updatedByClient: getClientId()
      });
      await activeDbRef.set(clean);
      return true;
    } catch (err) {
      console.error("Lỗi đẩy dữ liệu lên Firebase:", err);
      return false;
    }
  }

  return {
    getClientId,
    loadSavedConfig,
    saveConfig,
    parseConfigInput,
    connect,
    disconnect,
    pushState
  };
})();
