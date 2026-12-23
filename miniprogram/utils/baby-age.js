const { ICONS } = require("./icons");

function pad2(n) {
  return String(n).padStart(2, "0");
}

function getTodayDateKey(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function shiftDateKey(dateKey, deltaDays) {
  const parts = String(dateKey || getTodayDateKey()).split("-").map(Number);
  const dt = new Date(parts[0], (parts[1] || 1) - 1, (parts[2] || 1) + deltaDays);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function formatDateFriendly(dateKey) {
  const today = getTodayDateKey();
  if (dateKey === today) return "今天 · " + dateKey.slice(5);
  if (dateKey === shiftDateKey(today, -1)) return "昨天 · " + dateKey.slice(5);
  return dateKey;
}

function formatTimeHM(ts) {
  if (!ts) return "--:--";
  const d = new Date(Number(ts));
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDurationCN(minutes) {
  const min = Math.round(Number(minutes || 0));
  if (min <= 0) return "0分钟";
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}分钟`;
  return m > 0 ? `${h}小时${m}分` : `${h}小时`;
}

function formatElapsedSince(ts) {
  if (!ts) return "暂无记录";
  const diffMin = Math.max(0, Math.floor((Date.now() - Number(ts)) / 60000));
  if (diffMin < 2) return "刚刚";
  if (diffMin < 60) return `${diffMin}分钟前`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  if (h < 24) {
    return m > 0 ? `${h}小时${m}分前` : `${h}小时前`;
  }
  const days = Math.floor(h / 24);
  return `${days}天前`;
}

function calcBabyAge(birthDateStr, refDateStr) {
  if (!birthDateStr) {
    return { mainText: "未设置生日", daysText: "", fullText: "待完善生日", totalDays: 0 };
  }
  const b = String(birthDateStr).split("-").map(Number);
  const r = String(refDateStr || getTodayDateKey()).split("-").map(Number);
  if (b.length !== 3 || r.length !== 3) {
    return { mainText: birthDateStr, daysText: "", fullText: birthDateStr, totalDays: 0 };
  }
  const birthUtc = Date.UTC(b[0], b[1] - 1, b[2]);
  const refUtc = Date.UTC(r[0], r[1] - 1, r[2]);
  const totalDays = Math.floor((refUtc - birthUtc) / 86400000) + 1;
  if (totalDays <= 0) {
    return {
      mainText: `距预产 ${Math.abs(totalDays - 1)} 天`,
      daysText: "准爸妈准备中",
      fullText: "待出生",
      totalDays: 0,
    };
  }

  let years = r[0] - b[0];
  let months = r[1] - b[1];
  let days = r[2] - b[2];
  if (days < 0) {
    months -= 1;
    const prevMonthDays = new Date(Date.UTC(r[0], r[1] - 1, 0)).getUTCDate();
    days += prevMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const totalMonths = years * 12 + months;
  let mainText = "";
  if (totalMonths === 0) {
    mainText = `出生第 ${totalDays} 天`;
  } else if (totalMonths < 24) {
    mainText = days > 0 ? `${totalMonths}个月${days}天` : `${totalMonths}个月整`;
  } else {
    mainText = `${years}岁${months > 0 ? months + "个月" : ""}${days > 0 ? days + "天" : ""}`;
  }

  return {
    mainText,
    daysText: `第 ${totalDays} 天`,
    fullText: totalMonths === 0 ? mainText : `${mainText} · 第${totalDays}天`,
    totalDays,
  };
}

const ALLERGY_MAP = {
  good: "适应良好",
  watch: "持续观察",
  allergy: "疑似敏感",
};

const POOP_COLOR_MAP = {
  yellow: "金黄软糊",
  green: "偏绿便",
  brown: "褐黄成型",
  watery: "偏稀水样",
};

function getRoleThemeClass(role) {
  if (role === "妈妈") return "role-pill--mom";
  if (role === "爸爸") return "role-pill--dad";
  return "role-pill--other";
}

function decorateCareLog(item) {
  let title = "日常照护";
  let detail = "";
  let icon = ICONS.bottle;
  let tone = "apricot";

  if (item.type === "feeding") {
    tone = "apricot";
    if (item.subType === "breast") {
      icon = ICONS.breast;
      const sideMap = { left: "左侧亲喂", right: "右侧亲喂", both: "双侧亲喂" };
      title = sideMap[item.side] || "母乳亲喂";
      detail = `${item.durationMin || 0} 分钟`;
    } else if (item.subType === "formula") {
      icon = ICONS.bottle;
      title = "配方奶瓶喂";
      detail = `${item.amountMl || 0} ml`;
    } else if (item.subType === "bottle_breast") {
      icon = ICONS.bottle;
      title = "瓶喂母乳";
      detail = `${item.amountMl || 0} ml`;
    } else if (item.subType === "solid") {
      icon = ICONS.bowl;
      tone = "amber";
      title = `辅食 · ${item.foodName || "新食材"}`;
      detail = `${item.amountMl ? item.amountMl + "g · " : ""}${ALLERGY_MAP[item.allergyStatus] || "适应良好"}`;
    }
  } else if (item.type === "sleep") {
    icon = ICONS.moon;
    tone = "sage";
    title = "安稳睡眠";
    detail = formatDurationCN(item.durationMin || 0);
  } else if (item.type === "diaper") {
    icon = ICONS.droplet;
    tone = "amber";
    const dMap = { wet: "换尿布 · 嘘嘘", dirty: "换尿布 · 便便", both: "换尿布 · 嘘嘘+便便" };
    title = dMap[item.diaperType] || "换尿布";
    detail =
      item.diaperType === "dirty" || item.diaperType === "both"
        ? POOP_COLOR_MAP[item.poopColor] || "性状正常"
        : "干爽舒适";
  } else if (item.type === "health") {
    icon = ICONS.shield;
    tone = "sage";
    if (item.subType === "vitamin_d") {
      title = `营养补充 · ${item.supplementName || "维生素D3"}`;
      detail = "今日已打卡";
    } else if (item.subType === "bath") {
      icon = ICONS.bath;
      tone = "amber";
      title = `洗香香 · ${item.supplementName || "洗澡"}`;
      detail = item.note || "状态平稳";
    } else if (item.subType === "vaccine") {
      icon = ICONS.vaccine;
      tone = "sage";
      title = `接种疫苗 · ${item.supplementName || "疫苗"}`;
      detail = item.note || (item.foodName ? `${item.foodName}` : "已接种");
    } else {
      title = "体温测量";
      detail = `${item.temperatureC || "--"} ℃`;
    }
  }

  return {
    ...item,
    displayTime: formatTimeHM(item.recordTime),
    displayTitle: title,
    displayDetail: detail,
    displayIcon: icon,
    displayTone: tone,
    roleClass: getRoleThemeClass(item.authorRole),
  };
}

function setTabBarState(pageCtx, patch = {}) {
  const apply = () => {
    if (pageCtx && typeof pageCtx.getTabBar === "function") {
      const tb = pageCtx.getTabBar();
      if (tb && typeof tb.setData === "function") {
        tb.setData(patch);
      }
    }
  };
  apply();
  if (typeof wx !== "undefined" && typeof wx.nextTick === "function") {
    wx.nextTick(apply);
  }
}

module.exports = {
  getTodayDateKey,
  shiftDateKey,
  formatDateFriendly,
  formatTimeHM,
  formatDurationCN,
  formatElapsedSince,
  calcBabyAge,
  getRoleThemeClass,
  decorateCareLog,
  setTabBarState,
};
