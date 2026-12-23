const { ICONS } = require("../../utils/icons");
const { callFamilyService, getCachedBootstrap } = require("../../utils/api");
const {
  getTodayDateKey,
  shiftDateKey,
  formatDateFriendly,
  formatTimeHM,
  formatDurationCN,
  formatElapsedSince,
  calcBabyAge,
  decorateCareLog,
  setTabBarState,
} = require("../../utils/baby-age");

const SLEEP_TIMER_KEY = "feeding_active_sleep_start_ts";
const BREAST_TIMER_KEY = "feeding_active_breast_timer_v1";

function formatMMSS(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds || 0)));
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function calcBreastTimerSnapshot(raw) {
  if (!raw || !raw.firstStartTs) return null;
  const now = Date.now();
  const runningDeltaSec =
    !raw.paused && raw.segmentStartTs > 0
      ? Math.max(0, Math.floor((now - Number(raw.segmentStartTs)) / 1000))
      : 0;
  const leftSec =
    Number(raw.leftAccSec || 0) + (raw.currentSide === "left" ? runningDeltaSec : 0);
  const rightSec =
    Number(raw.rightAccSec || 0) + (raw.currentSide === "right" ? runningDeltaSec : 0);
  const totalSec = leftSec + rightSec;
  const bothUsed = leftSec >= 10 && rightSec >= 10;
  const curLabel = raw.currentSide === "right" ? "右侧" : "左侧";
  const mmss = formatMMSS(totalSec);

  let statusText = "";
  if (raw.paused) {
    statusText = `${bothUsed ? "双侧" : curLabel}亲喂已暂停 · ${mmss}`;
  } else if (bothUsed) {
    statusText = `双侧亲喂(当前${curLabel}) · ${mmss}`;
  } else {
    statusText = `正在${curLabel}亲喂 · ${mmss}`;
  }

  const sideDetail =
    leftSec > 0 && rightSec > 0
      ? `左 ${formatMMSS(leftSec)} · 右 ${formatMMSS(rightSec)}`
      : "";

  return {
    ...raw,
    leftSec,
    rightSec,
    totalSec,
    bothUsed,
    mmss,
    statusText,
    sideDetail,
  };
}

function formatShortRecordDate(dateKey) {
  const today = getTodayDateKey();
  if (!dateKey || dateKey === today) return "今天";
  if (dateKey === shiftDateKey(today, -1)) return "昨天 " + dateKey.slice(5);
  return dateKey.slice(5);
}

function buildTimestampFromHM(dateKey, hmStr) {
  const dParts = String(dateKey || getTodayDateKey()).split("-").map(Number);
  const tParts = String(hmStr || "00:00").split(":").map(Number);
  const dt = new Date(
    dParts[0],
    (dParts[1] || 1) - 1,
    dParts[2] || 1,
    tParts[0] || 0,
    tParts[1] || 0,
    0
  );
  return dt.getTime();
}

Page({
  data: {
    icons: ICONS,
    loaded: false,
    submitting: false,
    hasFamily: false,

    onboardMode: "create",
    roleOptions: ["妈妈", "爸爸", "外婆", "奶奶", "爷爷", "外公"],
    createForm: {
      role: "妈妈",
      name: "",
      gender: "girl",
      birthDate: getTodayDateKey(),
      birthWeightKg: "",
      birthHeightCm: "",
    },
    joinForm: {
      inviteCode: "",
      role: "爸爸",
    },

    family: null,
    babies: [],
    currentBaby: null,
    myMember: { role: "妈妈" },
    babyAge: { fullText: "" },
    familyMembersText: "",

    dateKey: getTodayDateKey(),
    todayMaxDate: getTodayDateKey(),
    dateFriendly: formatDateFriendly(getTodayDateKey()),
    isToday: true,

    todaySummary: {
      totalMilkMl: 0,
      breastCount: 0,
      sleepText: "0分钟",
      sleepCount: 0,
      diaperTotalCount: 0,
      diaperDirtyCount: 0,
      vitaminDDone: false,
    },
    lastStates: {
      lastBottleMl: 120,
      lastBreastSide: "",
      recommendedNextSide: "left",
    },
    handoff: {
      feedAgo: "暂无记录",
      feedSub: "点击记第一顿",
      sleepAgo: "暂无记录",
      sleepSub: "点击记睡眠",
      diaperAgo: "暂无记录",
      diaperSub: "点击记尿布",
    },
    todayLogs: [],

    activeSleepStartTs: 0,
    activeSleepElapsedText: "0分钟",

    activeBreastActive: false,
    activeBreastPaused: false,
    activeBreastSide: "left",
    activeBreastMMSS: "00:00",
    activeBreastStatusText: "",
    activeBreastSideDetail: "",

    drawerOpen: false,
    drawerType: "feeding",
    drawerTitle: "记录喂养",
    recordDateKey: getTodayDateKey(),
    recordDateShort: "今天",
    recordTimeHM: formatTimeHM(Date.now()),
    drawerNote: "",

    milkPresets: [60, 90, 120, 150, 180, 210],
    breastMinPresets: [10, 15, 20, 25, 30],
    solidPresets: ["高铁米粉", "南瓜泥", "胡萝卜泥", "苹果泥", "香蕉泥", "蛋黄泥", "西兰花泥", "肉泥", "果蔬泥", "其他辅食"],
    sleepPresets: [
      { label: "30分", val: 30 },
      { label: "45分", val: 45 },
      { label: "1小时", val: 60 },
      { label: "1.5小时", val: 90 },
      { label: "2小时", val: 120 },
    ],
    poopOptions: [
      { key: "yellow", label: "金黄软糊" },
      { key: "green", label: "偏绿便" },
      { key: "brown", label: "褐黄成型" },
      { key: "watery", label: "偏稀水样" },
    ],
    supplementOptions: ["维生素D3", "维生素AD", "益生菌", "乳铁蛋白", "钙铁锌"],
    bathTypeOptions: ["洗头+洗澡", "洗澡", "抚触擦身", "婴儿游泳"],
    bathMoodOptions: ["开心配合", "状态平稳", "轻微哭闹"],

    feedForm: {
      subType: "formula",
      amountMl: 120,
      side: "left",
      durationMin: 15,
      foodName: "高铁米粉",
      allergyStatus: "good",
    },
    sleepForm: {
      durationMin: 60,
    },
    diaperForm: {
      diaperType: "wet",
      poopColor: "yellow",
    },
    healthForm: {
      subType: "vitamin_d",
      supplementName: "维生素D3",
      temperatureC: "36.6",
      bathType: "洗头+洗澡",
      bathMood: "开心配合",
    },
  },

  onLoad(options) {
    this._lastRealTodayKey = getTodayDateKey();
    this._userViewingHistory = false;
    if (options && options.inviteCode) {
      this.setData({
        onboardMode: "join",
        "joinForm.inviteCode": String(options.inviteCode).slice(0, 6),
      });
    }
    const cached = getCachedBootstrap();
    if (cached && cached.hasFamily) {
      this.applyBootstrapState(cached, { fromCache: true });
    }
    this.syncSleepTimerFromStorage();
    this.syncBreastTimerFromStorage();
  },

  onShow() {
    setTabBarState(this, { selected: 0, hidden: Boolean(this.data.drawerOpen) });
    this.ensureTodayRollover(false);
    this.startMidnightWatcher();
    this.syncSleepTimerFromStorage();
    this.syncBreastTimerFromStorage();
    this.loadBootstrap(false);
  },

  onHide() {
    setTabBarState(this, { hidden: false });
    this.stopAllTimers();
  },

  onUnload() {
    this.stopAllTimers();
  },

  stopAllTimers() {
    if (this._sleepTick) {
      clearInterval(this._sleepTick);
      this._sleepTick = null;
    }
    if (this._breastTick) {
      clearInterval(this._breastTick);
      this._breastTick = null;
    }
    if (this._midnightTick) {
      clearInterval(this._midnightTick);
      this._midnightTick = null;
    }
  },

  ensureTodayRollover(triggerReload = false) {
    const realToday = getTodayDateKey();
    const crossedMidnight = this._lastRealTodayKey && this._lastRealTodayKey !== realToday;
    this._lastRealTodayKey = realToday;

    if (crossedMidnight || (!this._userViewingHistory && this.data.dateKey !== realToday)) {
      this._userViewingHistory = false;
      const updates = {
        dateKey: realToday,
        todayMaxDate: realToday,
        dateFriendly: formatDateFriendly(realToday),
        isToday: true,
      };
      if (this.data.drawerOpen && !this._userPickedDrawerDate && !this._userPickedDrawerTime) {
        updates.recordDateKey = realToday;
        updates.recordDateShort = formatShortRecordDate(realToday);
        updates.recordTimeHM = formatTimeHM(Date.now());
      }
      if (this.data.currentBaby) {
        updates.babyAge = calcBabyAge(this.data.currentBaby.birthDate, realToday);
      }
      this.setData(updates);
      if (triggerReload && this.data.hasFamily) {
        this.loadBootstrap(false, realToday);
      }
      return true;
    }

    if (this.data.todayMaxDate !== realToday) {
      this.setData({ todayMaxDate: realToday });
    }
    return false;
  },

  startMidnightWatcher() {
    if (this._midnightTick) {
      clearInterval(this._midnightTick);
      this._midnightTick = null;
    }
    this._midnightTick = setInterval(() => {
      const rolled = this.ensureTodayRollover(true);
      if (!rolled && this.data.hasFamily && this._latestRawLastStates) {
        this.setData({
          handoff: this.computeHandoffView(this._latestRawLastStates),
        });
      }
    }, 15000);
  },

  async onPullDownRefresh() {
    this.ensureTodayRollover(false);
    await this.loadBootstrap(false);
    wx.stopPullDownRefresh();
  },

  noop() {},

  syncSleepTimerFromStorage() {
    const startTs = Number(wx.getStorageSync(SLEEP_TIMER_KEY) || 0);
    if (this._sleepTick) {
      clearInterval(this._sleepTick);
      this._sleepTick = null;
    }
    if (startTs > 0) {
      const updateElapsed = () => {
        const mins = Math.max(1, Math.round((Date.now() - startTs) / 60000));
        this.setData({
          activeSleepStartTs: startTs,
          activeSleepElapsedText: formatDurationCN(mins),
        });
      };
      updateElapsed();
      this._sleepTick = setInterval(updateElapsed, 30000);
    } else {
      this.setData({ activeSleepStartTs: 0, activeSleepElapsedText: "0分钟" });
    }
  },

  syncBreastTimerFromStorage() {
    const raw = wx.getStorageSync(BREAST_TIMER_KEY) || null;
    if (this._breastTick) {
      clearInterval(this._breastTick);
      this._breastTick = null;
    }
    if (raw && raw.firstStartTs) {
      const tick = () => {
        const latestRaw = wx.getStorageSync(BREAST_TIMER_KEY) || null;
        const snap = calcBreastTimerSnapshot(latestRaw);
        if (!snap) return;
        this.setData({
          activeBreastActive: true,
          activeBreastPaused: Boolean(snap.paused),
          activeBreastSide: snap.currentSide || "left",
          activeBreastMMSS: snap.mmss,
          activeBreastStatusText: snap.statusText,
          activeBreastSideDetail: snap.sideDetail,
        });
      };
      tick();
      if (!raw.paused) {
        this._breastTick = setInterval(tick, 1000);
      }
    } else {
      this.setData({
        activeBreastActive: false,
        activeBreastPaused: false,
        activeBreastMMSS: "00:00",
        activeBreastStatusText: "",
        activeBreastSideDetail: "",
      });
    }
  },

  async loadBootstrap(showLoading = false, explicitDateKey = "") {
    try {
      const realToday = getTodayDateKey();
      const queryDateKey =
        explicitDateKey ||
        (this._userViewingHistory ? this.data.dateKey : realToday);
      const data = await callFamilyService(
        "bootstrap",
        { dateKey: queryDateKey },
        { showLoading }
      );
      this.applyBootstrapState(data, { fromCache: false });
    } catch (e) {
      this.setData({ loaded: true });
    }
  },

  applyBootstrapState(data, options = {}) {
    const { fromCache = false } = options;
    if (!data || !data.hasFamily) {
      this.setData({ loaded: true, hasFamily: false });
      return;
    }

    const todayKey = getTodayDateKey();
    const isStaleCacheDay = fromCache && data.dateKey && data.dateKey !== todayKey;

    const baby = data.currentBaby;
    const members = (data.family && data.family.members) || [];
    const familyMembersText =
      members.length > 1
        ? members.map((m) => m.role).join(" · ") + " 数据同步"
        : (members[0] ? members[0].role : "照护人") + " · 可在宝宝档案查看同步码";

    const rawSummary = isStaleCacheDay ? {} : data.todaySummary || {};
    const todaySummary = {
      totalMilkMl: 0,
      breastCount: 0,
      breastMinutes: 0,
      sleepCount: 0,
      diaperTotalCount: 0,
      diaperDirtyCount: 0,
      vitaminDDone: false,
      ...rawSummary,
      sleepText: formatDurationCN(rawSummary.sleepMinutes || 0),
    };

    const ls = data.lastStates || {};
    this._latestRawLastStates = ls;
    const handoff = this.computeHandoffView(ls);
    const activeDate = isStaleCacheDay
      ? todayKey
      : !this._userViewingHistory
      ? todayKey
      : data.dateKey || this.data.dateKey || todayKey;
    const rawLogs = isStaleCacheDay ? [] : data.todayLogs || [];

    this.setData({
      loaded: true,
      hasFamily: true,
      family: data.family,
      babies: data.babies || [],
      currentBaby: baby,
      myMember: data.myMember || { role: "妈妈" },
      babyAge: baby ? calcBabyAge(baby.birthDate, todayKey) : { fullText: "" },
      familyMembersText,
      dateKey: activeDate,
      todayMaxDate: todayKey,
      dateFriendly: formatDateFriendly(activeDate),
      isToday: activeDate === todayKey,
      todaySummary,
      lastStates: {
        lastBottleMl: ls.lastBottleMl || 120,
        lastBreastSide: ls.lastBreastSide || "",
        recommendedNextSide: ls.recommendedNextSide || "left",
      },
      handoff,
      todayLogs: rawLogs.map(decorateCareLog),
    });
  },

  computeHandoffView(ls) {
    let feedAgo = "暂无记录";
    let feedSub = "点击记第一顿";
    if (ls.lastFeeding) {
      feedAgo = formatElapsedSince(ls.lastFeeding.recordTime);
      const dec = decorateCareLog(ls.lastFeeding);
      feedSub = `${dec.displayTitle} ${dec.displayDetail}`;
    }

    let sleepAgo = "暂无记录";
    let sleepSub = "点击记睡眠";
    if (ls.lastSleep) {
      sleepAgo = formatElapsedSince(ls.lastSleep.recordTime);
      sleepSub = `睡了 ${formatDurationCN(ls.lastSleep.durationMin || 0)}`;
    }

    let diaperAgo = "暂无记录";
    let diaperSub = "点击记尿布";
    if (ls.lastDiaper) {
      diaperAgo = formatElapsedSince(ls.lastDiaper.recordTime);
      const dMap = { wet: "嘘嘘", dirty: "便便", both: "嘘嘘+便便" };
      diaperSub = dMap[ls.lastDiaper.diaperType] || "已更换";
    }

    return { feedAgo, feedSub, sleepAgo, sleepSub, diaperAgo, diaperSub };
  },

  // 引导建档与加入家庭
  onSwitchOnboardMode(e) {
    this.setData({ onboardMode: e.currentTarget.dataset.mode });
  },
  onPickCreateRole(e) {
    this.setData({ "createForm.role": e.currentTarget.dataset.role });
  },
  onPickCreateGender(e) {
    this.setData({ "createForm.gender": e.currentTarget.dataset.gender });
  },
  onCreateBirthChange(e) {
    this.setData({ "createForm.birthDate": e.detail.value });
  },
  onCreateInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`createForm.${field}`]: e.detail.value });
  },
  onJoinInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`joinForm.${field}`]: e.detail.value });
  },
  onPickJoinRole(e) {
    this.setData({ "joinForm.role": e.currentTarget.dataset.role });
  },

  async onSubmitCreateFamily() {
    if (this.data.submitting) return;
    const { createForm } = this.data;
    if (!String(createForm.name || "").trim()) {
      wx.showToast({ title: "请填写宝宝昵称", icon: "none" });
      return;
    }
    this.setData({ submitting: true });
    try {
      const data = await callFamilyService("saveBabyAndFamily", createForm, {
        showLoading: true,
        loadingTitle: "创建档案中...",
      });
      this.applyBootstrapState(data);
      wx.showToast({ title: "宝宝档案已创建", icon: "success" });
    } finally {
      this.setData({ submitting: false });
    }
  },

  async onSubmitJoinFamily() {
    if (this.data.submitting) return;
    const { joinForm } = this.data;
    if (!/^\d{6}$/.test(String(joinForm.inviteCode || "").trim())) {
      wx.showToast({ title: "请输入 6 位数字邀请码", icon: "none" });
      return;
    }
    this.setData({ submitting: true });
    try {
      const data = await callFamilyService("joinFamilyByCode", joinForm, {
        showLoading: true,
        loadingTitle: "正在加入家庭...",
      });
      this.applyBootstrapState(data);
      wx.showToast({ title: "成功加入家庭", icon: "success" });
    } finally {
      this.setData({ submitting: false });
    }
  },

  onGoFamilyPage() {
    wx.switchTab({ url: "/pages/family/family" });
  },

  // 日期切换
  async onShiftDate(e) {
    const delta = Number(e.currentTarget.dataset.delta || 0);
    const todayKey = getTodayDateKey();
    if (delta > 0 && this.data.dateKey >= todayKey) return;
    const nextDate = shiftDateKey(this.data.dateKey, delta);
    await this.reloadLogsForDate(nextDate);
  },

  async onPickDate(e) {
    const nextDate = e.detail.value;
    await this.reloadLogsForDate(nextDate);
  },

  async onBackToToday() {
    this._userViewingHistory = false;
    await this.reloadLogsForDate(getTodayDateKey());
  },

  async reloadLogsForDate(targetDate) {
    const todayKey = getTodayDateKey();
    const safeDate = targetDate > todayKey ? todayKey : targetDate;
    this._userViewingHistory = safeDate !== todayKey;
    this._lastRealTodayKey = todayKey;
    const res = await callFamilyService(
      "listCareLogs",
      {
        familyId: this.data.family._id,
        babyId: this.data.currentBaby._id,
        dateKey: safeDate,
      },
      { showLoading: true, loadingTitle: "加载记录..." }
    );
    const rawSummary = res.todaySummary || {};
    this._latestRawLastStates = res.lastStates || {};
    this.setData({
      dateKey: safeDate,
      todayMaxDate: todayKey,
      dateFriendly: formatDateFriendly(safeDate),
      isToday: safeDate === todayKey,
      todayLogs: (res.todayLogs || []).map(decorateCareLog),
      todaySummary: {
        ...rawSummary,
        sleepText: formatDurationCN(rawSummary.sleepMinutes || 0),
      },
      handoff: this.computeHandoffView(res.lastStates || {}),
    });
  },

  // 维D3 一键打卡
  async onQuickCheckVitaminD() {
    if (this.data.submitting) return;
    this.setData({ submitting: true });
    try {
      const todayKey = getTodayDateKey();
      this._userViewingHistory = false;
      this._lastRealTodayKey = todayKey;
      await callFamilyService(
        "addCareLog",
        {
          familyId: this.data.family._id,
          babyId: this.data.currentBaby._id,
          type: "health",
          subType: "vitamin_d",
          supplementName: "维生素D3",
          recordTime: Date.now(),
          dateKey: todayKey,
        },
        { showLoading: true, loadingTitle: "打卡中..." }
      );
      wx.showToast({ title: "维D3 已打卡", icon: "success" });
      await this.loadBootstrap(false, todayKey);
    } finally {
      this.setData({ submitting: false });
    }
  },

  // 实时睡眠计时器
  onStartSleepTimer() {
    const now = Date.now();
    wx.setStorageSync(SLEEP_TIMER_KEY, now);
    this.syncSleepTimerFromStorage();
    this.setData({ drawerOpen: false });
    setTabBarState(this, { hidden: false });
    wx.showToast({ title: "已开启睡眠计时", icon: "success" });
  },

  onCancelSleepTimer() {
    wx.showModal({
      title: "取消睡眠计时",
      content: "确定放弃本次正在进行的睡眠计时吗？",
      confirmColor: "#D97757",
      success: (res) => {
        if (res.confirm) {
          wx.removeStorageSync(SLEEP_TIMER_KEY);
          this.syncSleepTimerFromStorage();
        }
      },
    });
  },

  async onFinishSleepTimer() {
    const startTs = Number(wx.getStorageSync(SLEEP_TIMER_KEY) || 0);
    if (!startTs) return;
    const now = Date.now();
    const todayKey = getTodayDateKey(now);
    const durationMin = Math.max(1, Math.round((now - startTs) / 60000));
    await callFamilyService(
      "addCareLog",
      {
        familyId: this.data.family._id,
        babyId: this.data.currentBaby._id,
        type: "sleep",
        subType: "nap",
        durationMin,
        recordTime: now,
        dateKey: todayKey,
        note: `入睡 ${formatTimeHM(startTs)} ~ 醒来 ${formatTimeHM(now)}`,
      },
      { showLoading: true, loadingTitle: "保存睡眠..." }
    );
    wx.removeStorageSync(SLEEP_TIMER_KEY);
    this.syncSleepTimerFromStorage();
    this._userViewingHistory = false;
    this._lastRealTodayKey = todayKey;
    wx.showToast({ title: `已记睡眠 ${durationMin} 分钟`, icon: "success" });
    await this.loadBootstrap(false, todayKey);
  },

  // 实时母乳亲喂计时器（支持暂停拍嗝、一键换侧累计）
  onStartBreastTimer() {
    const pickedSide = this.data.feedForm.side === "right" ? "right" : "left";
    const now = Date.now();
    wx.setStorageSync(BREAST_TIMER_KEY, {
      firstStartTs: now,
      segmentStartTs: now,
      currentSide: pickedSide,
      leftAccSec: 0,
      rightAccSec: 0,
      paused: false,
    });
    this.syncBreastTimerFromStorage();
    this.setData({ drawerOpen: false });
    setTabBarState(this, { hidden: false });
    wx.showToast({
      title: `已开启${pickedSide === "right" ? "右侧" : "左侧"}计时`,
      icon: "success",
    });
  },

  onTogglePauseBreastTimer() {
    const raw = wx.getStorageSync(BREAST_TIMER_KEY);
    if (!raw || !raw.firstStartTs) return;
    const now = Date.now();
    if (!raw.paused) {
      const delta =
        raw.segmentStartTs > 0 ? Math.max(0, Math.floor((now - raw.segmentStartTs) / 1000)) : 0;
      const next = {
        ...raw,
        leftAccSec: Number(raw.leftAccSec || 0) + (raw.currentSide === "left" ? delta : 0),
        rightAccSec: Number(raw.rightAccSec || 0) + (raw.currentSide === "right" ? delta : 0),
        segmentStartTs: 0,
        paused: true,
      };
      wx.setStorageSync(BREAST_TIMER_KEY, next);
    } else {
      wx.setStorageSync(BREAST_TIMER_KEY, {
        ...raw,
        segmentStartTs: now,
        paused: false,
      });
    }
    this.syncBreastTimerFromStorage();
  },

  onSwitchBreastTimerSide() {
    const raw = wx.getStorageSync(BREAST_TIMER_KEY);
    if (!raw || !raw.firstStartTs) return;
    const now = Date.now();
    const delta =
      !raw.paused && raw.segmentStartTs > 0
        ? Math.max(0, Math.floor((now - raw.segmentStartTs) / 1000))
        : 0;
    const nextSide = raw.currentSide === "left" ? "right" : "left";
    const next = {
      ...raw,
      leftAccSec: Number(raw.leftAccSec || 0) + (raw.currentSide === "left" ? delta : 0),
      rightAccSec: Number(raw.rightAccSec || 0) + (raw.currentSide === "right" ? delta : 0),
      currentSide: nextSide,
      segmentStartTs: now,
      paused: false,
    };
    wx.setStorageSync(BREAST_TIMER_KEY, next);
    this.syncBreastTimerFromStorage();
    wx.showToast({
      title: `已切换至${nextSide === "right" ? "右侧" : "左侧"}继续计时`,
      icon: "none",
    });
  },

  onCancelBreastTimer() {
    wx.showModal({
      title: "取消亲喂计时",
      content: "确定放弃本次正在进行的亲喂计时吗？",
      confirmColor: "#D97757",
      success: (res) => {
        if (res.confirm) {
          wx.removeStorageSync(BREAST_TIMER_KEY);
          this.syncBreastTimerFromStorage();
        }
      },
    });
  },

  async onFinishBreastTimer() {
    const raw = wx.getStorageSync(BREAST_TIMER_KEY);
    const snap = calcBreastTimerSnapshot(raw);
    if (!snap) return;

    const durationMin = Math.max(1, Math.round(snap.totalSec / 60));
    let finalSide = snap.currentSide || "left";
    if (snap.leftSec >= 15 && snap.rightSec >= 15) {
      finalSide = "both";
    } else if (snap.leftSec > snap.rightSec) {
      finalSide = "left";
    } else if (snap.rightSec > snap.leftSec) {
      finalSide = "right";
    }

    const now = Date.now();
    const todayKey = getTodayDateKey(now);
    const rangeText = `${formatTimeHM(snap.firstStartTs)} ~ ${formatTimeHM(now)}`;
    const note =
      finalSide === "both"
        ? `左 ${Math.max(1, Math.round(snap.leftSec / 60))}分 + 右 ${Math.max(1, Math.round(snap.rightSec / 60))}分（${rangeText}）`
        : `亲喂实时计时（${rangeText}）`;

    await callFamilyService(
      "addCareLog",
      {
        familyId: this.data.family._id,
        babyId: this.data.currentBaby._id,
        type: "feeding",
        subType: "breast",
        side: finalSide,
        durationMin,
        recordTime: now,
        dateKey: todayKey,
        note,
      },
      { showLoading: true, loadingTitle: "保存亲喂..." }
    );

    wx.removeStorageSync(BREAST_TIMER_KEY);
    this.syncBreastTimerFromStorage();
    if (this.data.drawerOpen) {
      this.setData({ drawerOpen: false });
      setTabBarState(this, { hidden: false });
    }
    this._userViewingHistory = false;
    this._lastRealTodayKey = todayKey;
    wx.showToast({ title: `已记亲喂 ${durationMin} 分钟`, icon: "success" });
    await this.loadBootstrap(false, todayKey);
  },

  // 打开底部极速抽屉
  onOpenDrawer(e) {
    this.ensureTodayRollover(false);
    const type = e.currentTarget.dataset.type || "feeding";
    const titles = {
      feeding: "记录宝宝喂养",
      sleep: "记录安稳睡眠",
      diaper: "记录更换尿布",
      health: "护理与健康记录",
    };
    const { lastStates } = this.data;
    const realToday = getTodayDateKey();
    const defaultDrawerDate = this._userViewingHistory ? this.data.dateKey : realToday;
    this._userPickedDrawerDate = false;
    this._userPickedDrawerTime = false;
    setTabBarState(this, { hidden: true });
    const nextFeedSub =
      type === "feeding" && this.data.activeBreastActive
        ? "breast"
        : this.data.feedForm.subType;
    this.setData({
      drawerOpen: true,
      drawerType: type,
      drawerTitle: titles[type] || "新增记录",
      todayMaxDate: realToday,
      recordDateKey: defaultDrawerDate,
      recordDateShort: formatShortRecordDate(defaultDrawerDate),
      recordTimeHM: formatTimeHM(Date.now()),
      drawerNote: "",
      "feedForm.subType": nextFeedSub,
      "feedForm.amountMl": lastStates.lastBottleMl || 120,
      "feedForm.side": lastStates.recommendedNextSide || "left",
    });
  },

  onCloseDrawer() {
    this.setData({ drawerOpen: false });
    setTabBarState(this, { hidden: false });
  },

  // 喂养控件事件
  onSwitchFeedSub(e) {
    this.setData({ "feedForm.subType": e.currentTarget.dataset.sub });
  },
  onStepMilk(e) {
    const step = Number(e.currentTarget.dataset.step || 0);
    const next = Math.max(10, Math.min(600, Number(this.data.feedForm.amountMl || 0) + step));
    this.setData({ "feedForm.amountMl": next });
  },
  onInputMilkMl(e) {
    this.setData({ "feedForm.amountMl": e.detail.value });
  },
  onPickMilkPreset(e) {
    this.setData({ "feedForm.amountMl": Number(e.currentTarget.dataset.val) });
  },
  onPickBreastSide(e) {
    this.setData({ "feedForm.side": e.currentTarget.dataset.side });
  },
  onStepBreastMin(e) {
    const step = Number(e.currentTarget.dataset.step || 0);
    const next = Math.max(1, Math.min(120, Number(this.data.feedForm.durationMin || 0) + step));
    this.setData({ "feedForm.durationMin": next });
  },
  onInputBreastMin(e) {
    this.setData({ "feedForm.durationMin": e.detail.value });
  },
  onPickBreastPreset(e) {
    this.setData({ "feedForm.durationMin": Number(e.currentTarget.dataset.val) });
  },
  onInputFoodName(e) {
    this.setData({ "feedForm.foodName": e.detail.value });
  },
  onPickSolidPreset(e) {
    this.setData({ "feedForm.foodName": e.currentTarget.dataset.val });
  },
  onPickAllergyStatus(e) {
    this.setData({ "feedForm.allergyStatus": e.currentTarget.dataset.status });
  },

  // 睡眠控件事件
  onStepSleepMin(e) {
    const step = Number(e.currentTarget.dataset.step || 0);
    const next = Math.max(5, Math.min(720, Number(this.data.sleepForm.durationMin || 0) + step));
    this.setData({ "sleepForm.durationMin": next });
  },
  onInputSleepMin(e) {
    this.setData({ "sleepForm.durationMin": e.detail.value });
  },
  onPickSleepPreset(e) {
    this.setData({ "sleepForm.durationMin": Number(e.currentTarget.dataset.val) });
  },

  // 尿布控件事件
  onPickDiaperType(e) {
    this.setData({ "diaperForm.diaperType": e.currentTarget.dataset.dtype });
  },
  onPickPoopColor(e) {
    this.setData({ "diaperForm.poopColor": e.currentTarget.dataset.color });
  },

  // 健康控件事件
  onSwitchHealthSub(e) {
    this.setData({ "healthForm.subType": e.currentTarget.dataset.sub });
  },
  onPickSupplement(e) {
    this.setData({ "healthForm.supplementName": e.currentTarget.dataset.name });
  },
  onPickBathType(e) {
    this.setData({ "healthForm.bathType": e.currentTarget.dataset.val });
  },
  onPickBathMood(e) {
    this.setData({ "healthForm.bathMood": e.currentTarget.dataset.val });
  },
  onStepTemp(e) {
    const step = Number(e.currentTarget.dataset.step || 0);
    const cur = Number(this.data.healthForm.temperatureC || 36.6);
    const next = Math.max(35.0, Math.min(42.0, Number((cur + step).toFixed(1))));
    this.setData({ "healthForm.temperatureC": next.toFixed(1) });
  },
  onInputTemp(e) {
    this.setData({ "healthForm.temperatureC": e.detail.value });
  },

  onPickRecordDate(e) {
    const picked = e.detail.value;
    const realToday = getTodayDateKey();
    const safeDate = picked > realToday ? realToday : picked;
    this._userPickedDrawerDate = true;
    this.setData({
      recordDateKey: safeDate,
      recordDateShort: formatShortRecordDate(safeDate),
    });
  },
  onPickRecordTime(e) {
    this._userPickedDrawerTime = true;
    this.setData({ recordTimeHM: e.detail.value });
  },
  onInputDrawerNote(e) {
    this.setData({ drawerNote: e.detail.value });
  },

  async onSubmitCareLog() {
    if (this.data.submitting) return;
    const {
      drawerType,
      feedForm,
      sleepForm,
      diaperForm,
      healthForm,
      recordDateKey,
      recordTimeHM,
      drawerNote,
      family,
      currentBaby,
    } = this.data;

    // 若用户在 23:59 打开抽屉、00:01 点击保存，且未手动指定历史日期，自动对齐到最新跨零点后的日期与时刻
    const realToday = getTodayDateKey();
    let targetDateKey = recordDateKey || realToday;
    let targetTimeHM = recordTimeHM;
    if (!this._userPickedDrawerDate && !this._userViewingHistory && targetDateKey !== realToday) {
      if (!this._userPickedDrawerTime) {
        targetDateKey = realToday;
        targetTimeHM = formatTimeHM(Date.now());
      } else if (buildTimestampFromHM(realToday, targetTimeHM) <= Date.now() + 60000) {
        targetDateKey = realToday;
      }
    }

    const recordTime = buildTimestampFromHM(targetDateKey, targetTimeHM);
    let payload = {
      familyId: family._id,
      babyId: currentBaby._id,
      type: drawerType,
      recordTime,
      dateKey: targetDateKey,
      note: drawerNote,
    };

    if (drawerType === "feeding") {
      payload = { ...payload, ...feedForm };
    } else if (drawerType === "sleep") {
      payload = { ...payload, subType: "nap", durationMin: sleepForm.durationMin };
    } else if (drawerType === "diaper") {
      payload = { ...payload, subType: diaperForm.diaperType, ...diaperForm };
    } else if (drawerType === "health") {
      if (healthForm.subType === "bath") {
        payload = {
          ...payload,
          subType: "bath",
          supplementName: healthForm.bathType || "洗头+洗澡",
          note: healthForm.bathMood || "开心配合",
        };
      } else {
        payload = { ...payload, ...healthForm };
      }
    }

    this.setData({ submitting: true });
    try {
      await callFamilyService("addCareLog", payload, {
        showLoading: true,
        loadingTitle: "保存中...",
      });
      this._lastRealTodayKey = realToday;
      this._userViewingHistory = targetDateKey !== realToday;
      this.setData({ drawerOpen: false, dateKey: targetDateKey });
      setTabBarState(this, { hidden: false });
      wx.showToast({ title: "已同步至家庭账本", icon: "success" });
      await this.loadBootstrap(false, targetDateKey);
    } finally {
      this.setData({ submitting: false });
    }
  },

  onDeleteLog(e) {
    const logId = e.currentTarget.dataset.id;
    const target = (this.data.todayLogs || []).find((item) => item._id === logId);
    const isVaccine = Boolean(target && target.type === "health" && target.subType === "vaccine");
    wx.showModal({
      title: isVaccine ? "删除疫苗记录" : "删除记录",
      content: isVaccine
        ? "确定要删除这条疫苗记录吗？将同步删除「成长曲线 → 疫苗接种本」中的对应档案。"
        : "确定要删除这条照护记录吗？",
      confirmColor: "#C95B4B",
      success: async (res) => {
        if (!res.confirm) return;
        await callFamilyService(
          "deleteCareLog",
          { familyId: this.data.family._id, logId },
          { showLoading: true, loadingTitle: "删除中..." }
        );
        wx.showToast({ title: "已删除", icon: "none" });
        await this.loadBootstrap(false);
      },
    });
  },
});
