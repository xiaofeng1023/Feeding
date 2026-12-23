const { ICONS } = require("../../utils/icons");
const { callFamilyService, getCachedBootstrap } = require("../../utils/api");
const { getTodayDateKey, getRoleThemeClass, setTabBarState } = require("../../utils/baby-age");

function buildTrendSvgDataUri(points, unitLabel) {
  if (!points || points.length === 0) return "";
  const w = 620;
  const h = 220;
  const padX = 68;
  const padTop = 34;
  const padBottom = 42;
  const plotW = w - padX * 2;
  const plotH = h - padTop - padBottom;

  const vals = points.map((p) => Number(p.val));
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = maxV - minV || 1;

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? w / 2
        : padX + (idx / (points.length - 1)) * plotW;
    const y =
      points.length === 1
        ? padTop + plotH / 2
        : padTop + plotH - ((Number(p.val) - minV) / span) * plotH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), label: p.label, val: p.val };
  });

  const polyPoints = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const areaPath =
    coords.length > 1
      ? `M ${coords[0].x} ${padTop + plotH} L ` +
        coords.map((c) => `${c.x} ${c.y}`).join(" L ") +
        ` L ${coords[coords.length - 1].x} ${padTop + plotH} Z`
      : "";

  const circles = coords
    .map(
      (c) =>
        `<circle cx="${c.x}" cy="${c.y}" r="5" fill="#5B8A72" stroke="#FFFDF9" stroke-width="2.5"/>` +
        `<text x="${c.x}" y="${c.y - 11}" text-anchor="middle" font-size="18" fill="#2C2520" font-weight="600">${c.val}${unitLabel}</text>` +
        `<text x="${c.x}" y="${h - 12}" text-anchor="middle" font-size="16" fill="#75685E">${c.label}</text>`
    )
    .join("");

  const gridLines = [0, 0.5, 1]
    .map((ratio) => {
      const gy = (padTop + plotH * ratio).toFixed(1);
      return `<line x1="${padX - 10}" y1="${gy}" x2="${w - padX + 10}" y2="${gy}" stroke="#EFE7DC" stroke-dasharray="4 4" stroke-width="1.5"/>`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
    <rect x="0" y="0" width="${w}" height="${h}" rx="16" fill="#FAF6F0"/>
    ${gridLines}
    ${areaPath ? `<path d="${areaPath}" fill="#E6F1EB" opacity="0.75"/>` : ""}
    ${coords.length > 1 ? `<polyline fill="none" stroke="#5B8A72" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" points="${polyPoints}"/>` : ""}
    ${circles}
  </svg>`;

  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

Page({
  data: {
    icons: ICONS,
    hasFamily: false,
    submitting: false,
    family: null,
    currentBaby: null,

    chartMetric: "milk",
    dailySeries: [],
    barItems: [],
    partnerStats: [],
    totalLogs7d: 0,

    growthMetric: "weightKg",
    measurements: [],
    measurementsDesc: [],
    latestMeasure: {},
    trendSvgUri: "",
    curvePointCount: 0,

    measureDrawerOpen: false,
    vaccineDrawerOpen: false,
    todayMaxDate: getTodayDateKey(),
    vaccines: [],
    vaccineOptions: [
      "乙肝疫苗",
      "卡介苗",
      "脊灰疫苗",
      "百白破",
      "流脑疫苗",
      "麻腮风",
      "乙脑疫苗",
      "甲肝疫苗",
      "五联疫苗",
      "13价肺炎",
      "轮状病毒",
      "手足口(EV71)",
      "流感疫苗",
      "水痘疫苗",
    ],
    doseOptions: ["第1剂", "第2剂", "第3剂", "第4剂", "加强针"],
    reactionOptions: ["状态良好", "局部微红", "低热观察", "嗜睡观察"],
    vaccineForm: {
      vaccineName: "乙肝疫苗",
      doseLabel: "第1剂",
      recordDate: getTodayDateKey(),
      reaction: "状态良好",
    },
    measureForm: {
      recordDate: getTodayDateKey(),
      weightKg: "",
      heightCm: "",
      headCm: "",
      note: "",
    },
  },

  onShow() {
    setTabBarState(this, {
      selected: 1,
      hidden: Boolean(this.data.measureDrawerOpen || this.data.vaccineDrawerOpen),
    });
    this.setData({ todayMaxDate: getTodayDateKey() });
    this.refreshAnalytics();
  },

  onHide() {
    setTabBarState(this, { hidden: false });
  },

  async onPullDownRefresh() {
    await this.refreshAnalytics();
    wx.stopPullDownRefresh();
  },

  noop() {},

  async refreshAnalytics() {
    let boot = getCachedBootstrap();
    if (!boot || !boot.hasFamily) {
      try {
        boot = await callFamilyService("bootstrap", {});
      } catch (e) {
        return;
      }
    }
    if (!boot || !boot.hasFamily || !boot.currentBaby) {
      this.setData({ hasFamily: false });
      return;
    }

    this.setData({
      hasFamily: true,
      family: boot.family,
      currentBaby: boot.currentBaby,
    });

    try {
      const res = await callFamilyService("getAnalytics", {
        familyId: boot.family._id,
        babyId: boot.currentBaby._id,
      });

      const measurements = res.measurements || [];
      const latestMeasure = {};
      for (let i = measurements.length - 1; i >= 0; i -= 1) {
        const m = measurements[i];
        if (!latestMeasure.weightKg && m.weightKg) latestMeasure.weightKg = m.weightKg;
        if (!latestMeasure.heightCm && m.heightCm) latestMeasure.heightCm = m.heightCm;
        if (!latestMeasure.headCm && m.headCm) latestMeasure.headCm = m.headCm;
      }

      const partnerStats = (res.partnerStats || []).map((p) => ({
        ...p,
        roleClass: getRoleThemeClass(p.role),
      }));

      const measurementsDesc = [...measurements]
        .reverse()
        .map((m) => ({
          ...m,
          roleClass: getRoleThemeClass(m.authorRole),
        }));

      const vaccines = (res.vaccines || []).map((v) => ({
        ...v,
        roleClass: getRoleThemeClass(v.authorRole),
      }));

      const series = res.dailySeries || [];
      let nextMetric = this.data.chartMetric;
      if (!this._userPickedChartMetric) {
        const sumMilk = series.reduce((s, d) => s + Number(d.milkMl || 0), 0);
        const sumBreast = series.reduce((s, d) => s + Number(d.breastMin || 0), 0);
        if (sumMilk === 0 && sumBreast > 0) {
          nextMetric = "breast";
        }
      }

      this.setData(
        {
          chartMetric: nextMetric,
          dailySeries: series,
          partnerStats,
          totalLogs7d: res.totalLogs7d || 0,
          measurements,
          measurementsDesc,
          vaccines,
          latestMeasure,
        },
        () => {
          this.rebuildBars();
          this.rebuildGrowthCurve();
        }
      );
    } catch (e) {
      // handled by api helper
    }
  },

  onSwitchChartMetric(e) {
    this._userPickedChartMetric = true;
    this.setData({ chartMetric: e.currentTarget.dataset.metric }, () => {
      this.rebuildBars();
    });
  },

  rebuildBars() {
    const { dailySeries, chartMetric } = this.data;
    const rawVals = dailySeries.map((d) => {
      if (chartMetric === "sleep") return Number(((d.sleepMin || 0) / 60).toFixed(1));
      if (chartMetric === "breast") return Number(d.breastMin || 0);
      return Number(d.milkMl || 0);
    });
    const floorMax = chartMetric === "sleep" ? 12 : chartMetric === "breast" ? 60 : 600;
    const maxVal = Math.max(...rawVals, floorMax);
    const barItems = dailySeries.map((d, idx) => {
      const v = rawVals[idx];
      const heightPct = v > 0 ? Math.max(10, Math.round((v / maxVal) * 100)) : 5;
      return {
        ...d,
        displayValue: v > 0 ? String(v) : "-",
        heightPct,
      };
    });
    this.setData({ barItems });
  },

  onSwitchGrowthMetric(e) {
    this.setData({ growthMetric: e.currentTarget.dataset.gmetric }, () => {
      this.rebuildGrowthCurve();
    });
  },

  rebuildGrowthCurve() {
    const { measurements, growthMetric } = this.data;
    const unitMap = { weightKg: "kg", heightCm: "cm", headCm: "cm" };
    const filtered = (measurements || [])
      .filter((m) => m[growthMetric] !== null && m[growthMetric] !== undefined && m[growthMetric] !== "")
      .slice(-6)
      .map((m) => ({
        label: String(m.recordDate || "").slice(5),
        val: Number(m[growthMetric]),
      }));
    const trendSvgUri = buildTrendSvgDataUri(filtered, unitMap[growthMetric] || "");
    this.setData({ trendSvgUri, curvePointCount: filtered.length });
  },

  onOpenMeasureDrawer() {
    setTabBarState(this, { hidden: true });
    this.setData({
      measureDrawerOpen: true,
      measureForm: {
        recordDate: getTodayDateKey(),
        weightKg: "",
        heightCm: "",
        headCm: "",
        note: "",
      },
    });
  },

  onCloseMeasureDrawer() {
    this.setData({ measureDrawerOpen: false });
    setTabBarState(this, { hidden: false });
  },

  onPickMeasureDate(e) {
    this.setData({ "measureForm.recordDate": e.detail.value });
  },

  onMeasureInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`measureForm.${field}`]: e.detail.value });
  },

  async onSubmitMeasure() {
    if (this.data.submitting) return;
    const { measureForm, family, currentBaby } = this.data;
    if (!measureForm.weightKg && !measureForm.heightCm && !measureForm.headCm) {
      wx.showToast({ title: "体重、身高、头围请至少填一项", icon: "none" });
      return;
    }
    this.setData({ submitting: true });
    try {
      await callFamilyService(
        "addGrowthMilestone",
        {
          familyId: family._id,
          babyId: currentBaby._id,
          recordKind: "measurement",
          ...measureForm,
        },
        { showLoading: true, loadingTitle: "保存体格数据..." }
      );
      this.setData({ measureDrawerOpen: false });
      setTabBarState(this, { hidden: false });
      wx.showToast({ title: "体格数据已记录", icon: "success" });
      await this.refreshAnalytics();
    } finally {
      this.setData({ submitting: false });
    }
  },

  onDeleteMeasure(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: "删除测量记录",
      content: "确定要删除这条体格测量记录吗？",
      confirmColor: "#C95B4B",
      success: async (res) => {
        if (!res.confirm) return;
        await callFamilyService(
          "deleteGrowthMilestone",
          { familyId: this.data.family._id, id },
          { showLoading: true, loadingTitle: "删除中..." }
        );
        await this.refreshAnalytics();
      },
    });
  },

  onOpenVaccineDrawer() {
    const today = getTodayDateKey();
    setTabBarState(this, { hidden: true });
    this.setData({
      vaccineDrawerOpen: true,
      todayMaxDate: today,
      vaccineForm: {
        vaccineName: "乙肝疫苗",
        doseLabel: "第1剂",
        recordDate: today,
        reaction: "状态良好",
      },
    });
  },

  onCloseVaccineDrawer() {
    this.setData({ vaccineDrawerOpen: false });
    setTabBarState(this, { hidden: false });
  },

  onPickVaccineName(e) {
    this.setData({ "vaccineForm.vaccineName": e.currentTarget.dataset.val });
  },

  onPickVaccineDose(e) {
    this.setData({ "vaccineForm.doseLabel": e.currentTarget.dataset.val });
  },

  onPickVaccineDate(e) {
    this.setData({ "vaccineForm.recordDate": e.detail.value });
  },

  onPickVaccineReaction(e) {
    this.setData({ "vaccineForm.reaction": e.currentTarget.dataset.val });
  },

  async onSubmitVaccine() {
    if (this.data.submitting) return;
    const { vaccineForm, family, currentBaby } = this.data;
    if (!vaccineForm.vaccineName) {
      wx.showToast({ title: "请选择疫苗名称", icon: "none" });
      return;
    }
    this.setData({ submitting: true });
    try {
      await callFamilyService(
        "addGrowthMilestone",
        {
          familyId: family._id,
          babyId: currentBaby._id,
          recordKind: "vaccine",
          title: vaccineForm.vaccineName,
          milestoneTag: vaccineForm.doseLabel,
          content: vaccineForm.reaction,
          recordDate: vaccineForm.recordDate,
          syncToCareLog: true,
        },
        { showLoading: true, loadingTitle: "保存疫苗记录..." }
      );
      this.setData({ vaccineDrawerOpen: false });
      setTabBarState(this, { hidden: false });
      wx.showToast({ title: "疫苗记录已保存", icon: "success" });
      await this.refreshAnalytics();
    } finally {
      this.setData({ submitting: false });
    }
  },

  onDeleteVaccine(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: "删除疫苗记录",
      content: "确定要删除这条疫苗接种记录吗？将同步清理当日「今日照护」流水中的关联记录。",
      confirmColor: "#C95B4B",
      success: async (res) => {
        if (!res.confirm) return;
        await callFamilyService(
          "deleteGrowthMilestone",
          { familyId: this.data.family._id, id },
          { showLoading: true, loadingTitle: "删除中..." }
        );
        await this.refreshAnalytics();
      },
    });
  },
});
