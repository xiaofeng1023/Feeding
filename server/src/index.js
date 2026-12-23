require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { initDb } = require("./db");
const {
  exchangeWechatCodeForOpenid,
  signUserToken,
  authMiddleware,
} = require("./auth");
const { dispatchAction } = require("./familyService");

const app = express();
const db = initDb();

app.disable("x-powered-by");
app.use(cors());
app.use(express.json({ limit: "256kb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "feeding-gcp-server", ts: Date.now() });
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const code = String((req.body && req.body.code) || "").trim();
    if (!code) {
      return res.status(400).json({ code: 400, message: "缺少 wx.login code", data: null });
    }
    const openid = await exchangeWechatCodeForOpenid(code);
    const token = signUserToken(openid);
    return res.json({ code: 0, message: "ok", data: { token } });
  } catch (err) {
    return res.status(500).json({
      code: 500,
      message: err && err.message ? err.message : "微信登录失败",
      data: null,
    });
  }
});

app.post("/api/familyService", authMiddleware, (req, res) => {
  try {
    const action = req.body && req.body.action;
    const payload = (req.body && req.body.payload) || {};
    const result = dispatchAction(db, req.openid, action, payload);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({
      code: 500,
      message: err && err.message ? err.message : "服务内部错误",
      data: null,
    });
  }
});

const port = Number(process.env.PORT || 3000);
app.listen(port, "0.0.0.0", () => {
  console.log(`[feeding-gcp-server] listening on http://0.0.0.0:${port}`);
});
