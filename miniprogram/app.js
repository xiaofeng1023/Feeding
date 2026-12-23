// app.js
const { USE_SELF_HOSTED_API } = require("./utils/api");

App({
  globalData: {
    envId: "YOUR_CLOUDBASE_ENV_ID",
    bootstrapData: null,
    needRefreshHome: false,
  },

  onLaunch() {
    if (USE_SELF_HOSTED_API) {
      return;
    }
    if (!wx.cloud) {
      console.error("请使用 2.2.3 或以上的基础库以使用云能力");
      return;
    }
    wx.cloud.init({
      env: "YOUR_CLOUDBASE_ENV_ID",
      traceUser: true,
    });
  },
});
