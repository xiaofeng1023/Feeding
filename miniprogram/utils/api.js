const CACHE_KEY = "feeding_family_bootstrap_v1";
const TOKEN_KEY = "feeding_jwt_token_v1";

// === 后端接入模式配置 ===
// 迁移到 Google Cloud 虚拟机部署完成后：
// 1. 将 USE_SELF_HOSTED_API 改为 true
// 2. 将 API_BASE_URL 改为你的 HTTPS 域名（如 "https://api.yourdomain.cn" 或 "https://<GCP公网IP>.nip.io"）
const USE_SELF_HOSTED_API = true;
const API_BASE_URL = "https://api.your-domain.example.com";

let inflightLoginPromise = null;

function getCachedBootstrap() {
  try {
    return wx.getStorageSync(CACHE_KEY) || null;
  } catch (e) {
    return null;
  }
}

function setCachedBootstrap(data) {
  try {
    wx.setStorageSync(CACHE_KEY, data);
    const app = getApp();
    if (app && app.globalData) {
      app.globalData.bootstrapData = data;
    }
  } catch (e) {
    // ignore storage quota errors
  }
}

function wxRequestJson({ url, method = "POST", data = {}, header = {} }) {
  return new Promise((resolve, reject) => {
    wx.request({
      url,
      method,
      data,
      header: {
        "content-type": "application/json",
        ...header,
      },
      timeout: 15000,
      success: (res) => resolve(res),
      fail: (err) => reject(err),
    });
  });
}

function wxLoginCode() {
  return new Promise((resolve, reject) => {
    wx.login({
      success: (res) => {
        if (res && res.code) resolve(res.code);
        else reject(new Error("微信登录未返回 code"));
      },
      fail: (err) => reject(err),
    });
  });
}

async function ensureAuthToken(forceRefresh = false) {
  if (!forceRefresh) {
    const cached = wx.getStorageSync(TOKEN_KEY);
    if (cached) return cached;
  }
  if (inflightLoginPromise) return inflightLoginPromise;

  inflightLoginPromise = (async () => {
    try {
      const code = await wxLoginCode();
      const base = API_BASE_URL.replace(/\/+$/, "");
      const res = await wxRequestJson({
        url: `${base}/api/auth/login`,
        method: "POST",
        data: { code },
      });
      const body = res.data || {};
      if (res.statusCode !== 200 || body.code !== 0 || !body.data || !body.data.token) {
        throw new Error(body.message || "微信登录校验失败");
      }
      wx.setStorageSync(TOKEN_KEY, body.data.token);
      return body.data.token;
    } finally {
      inflightLoginPromise = null;
    }
  })();

  return inflightLoginPromise;
}

async function invokeSelfHosted(action, payload, retried = false) {
  const token = await ensureAuthToken(retried);
  const base = API_BASE_URL.replace(/\/+$/, "");
  const res = await wxRequestJson({
    url: `${base}/api/familyService`,
    method: "POST",
    data: { action, payload },
    header: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.statusCode === 401 && !retried) {
    wx.removeStorageSync(TOKEN_KEY);
    return invokeSelfHosted(action, payload, true);
  }
  return res.data || {};
}

async function invokeCloudBase(action, payload) {
  const res = await wx.cloud.callFunction({
    name: "familyService",
    data: {
      action,
      payload,
    },
  });
  return typeof res.result === "string" ? JSON.parse(res.result) : res.result || {};
}

async function callFamilyService(action, payload = {}, options = {}) {
  const { showLoading = false, loadingTitle = "同步中...", silentError = false } = options;
  if (showLoading) {
    wx.showLoading({ title: loadingTitle, mask: true });
  }
  try {
    const body = USE_SELF_HOSTED_API
      ? await invokeSelfHosted(action, payload)
      : await invokeCloudBase(action, payload);

    if (body.code !== 0) {
      const msg = body.message || "操作未成功";
      if (!silentError) {
        wx.showToast({ title: msg, icon: "none", duration: 2400 });
      }
      const err = new Error(msg);
      err.code = body.code;
      throw err;
    }
    if (
      action === "bootstrap" ||
      action === "saveBabyAndFamily" ||
      action === "joinFamilyByCode" ||
      action === "switchBaby"
    ) {
      if (body.data) {
        const d = new Date();
        const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        if (!body.data.dateKey || body.data.dateKey === todayStr) {
          setCachedBootstrap(body.data);
        }
      }
    }
    return body.data;
  } catch (err) {
    if (!silentError && (!err || err.code === undefined)) {
      wx.showToast({
        title: (err && err.errMsg && err.errMsg.includes("FunctionName"))
          ? "云函数正在准备，请稍后重试"
          : (err && err.message) || "网络同步稍慢，请重试",
        icon: "none",
        duration: 2400,
      });
    }
    throw err;
  } finally {
    if (showLoading) {
      wx.hideLoading();
    }
  }
}

async function uploadCloudPhoto(localFilePath, folder = "milestones") {
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(String(localFilePath || ""));
  const ext = extMatch ? extMatch[1].toLowerCase() : "jpg";
  const rand = Math.random().toString(36).slice(2, 8);
  const cloudPath = `${folder}/${Date.now()}_${rand}.${ext}`;
  const uploadRes = await wx.cloud.uploadFile({
    cloudPath,
    filePath: localFilePath,
  });
  return uploadRes.fileID;
}

module.exports = {
  USE_SELF_HOSTED_API,
  API_BASE_URL,
  getCachedBootstrap,
  setCachedBootstrap,
  callFamilyService,
  uploadCloudPhoto,
};
