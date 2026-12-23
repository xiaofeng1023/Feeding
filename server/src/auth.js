const jwt = require("jsonwebtoken");

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret === "REPLACE_WITH_LONG_RANDOM_SECRET") {
    throw new Error("服务端未配置有效的 JWT_SECRET 环境变量");
  }
  return secret;
}

function signUserToken(openid) {
  return jwt.sign({ openid }, getJwtSecret(), { expiresIn: "30d" });
}

function verifyUserToken(token) {
  return jwt.verify(token, getJwtSecret());
}

async function exchangeWechatCodeForOpenid(code) {
  const appid = process.env.WX_APPID;
  const secret = process.env.WX_APPSECRET;
  if (!appid || !secret || secret === "REPLACE_WITH_YOUR_WECHAT_APPSECRET") {
    throw new Error("服务端未配置 WX_APPID 或 WX_APPSECRET");
  }

  const url =
    `https://api.weixin.qq.com/sns/jscode2session` +
    `?appid=${encodeURIComponent(appid)}` +
    `&secret=${encodeURIComponent(secret)}` +
    `&js_code=${encodeURIComponent(code)}` +
    `&grant_type=authorization_code`;

  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`微信登录接口请求失败: HTTP ${resp.status}`);
  }
  const data = await resp.json();
  if (data.errcode || !data.openid) {
    throw new Error(data.errmsg || `微信登录校验失败 (${data.errcode || "no_openid"})`);
  }
  return data.openid;
}

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) {
    return res.status(401).json({ code: 401, message: "登录状态已失效，请重新进入小程序", data: null });
  }
  try {
    const payload = verifyUserToken(match[1]);
    if (!payload || !payload.openid) {
      return res.status(401).json({ code: 401, message: "无效的身份令牌", data: null });
    }
    req.openid = String(payload.openid);
    return next();
  } catch (err) {
    return res.status(401).json({ code: 401, message: "登录已过期，正在自动续期", data: null });
  }
}

module.exports = {
  signUserToken,
  verifyUserToken,
  exchangeWechatCodeForOpenid,
  authMiddleware,
};
