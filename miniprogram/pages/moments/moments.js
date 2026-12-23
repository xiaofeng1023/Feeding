const { ICONS } = require("../../utils/icons");
const {
  callFamilyService,
  getCachedBootstrap,
  uploadCloudPhoto,
} = require("../../utils/api");
const {
  getTodayDateKey,
  calcBabyAge,
  getRoleThemeClass,
  setTabBarState,
} = require("../../utils/baby-age");

Page({
  data: {
    icons: ICONS,
    hasFamily: false,
    submitting: false,
    family: null,
    currentBaby: null,
    milestones: [],

    drawerOpen: false,
    todayMaxDate: getTodayDateKey(),
    presetTags: [
      "第一次微笑",
      "满月纪念",
      "第一次抬头",
      "百天纪念",
      "第一次翻身",
      "第一口辅食",
      "第一颗乳牙",
      "第一次独坐",
      "第一次爬行",
      "第一次叫爸妈",
      "周岁抓周",
      "日常萌照",
    ],
    form: {
      milestoneTag: "第一次微笑",
      recordDate: getTodayDateKey(),
      title: "",
      content: "",
    },
    previewAgeText: "",
    localPhotos: [],
  },

  onShow() {
    setTabBarState(this, { selected: 2, hidden: Boolean(this.data.drawerOpen) });
    this.setData({ todayMaxDate: getTodayDateKey() });
    this.loadMilestones();
  },

  onShareAppMessage() {
    const { family, currentBaby } = this.data;
    const code = (family && family.inviteCode) || "";
    const babyName = (currentBaby && currentBaby.name) || "宝宝";
    return {
      title: `一起珍藏「${babyName}」的成长纪念册`,
      path: code ? `/pages/index/index?inviteCode=${code}` : "/pages/index/index",
    };
  },

  onHide() {
    setTabBarState(this, { hidden: false });
  },

  async onPullDownRefresh() {
    await this.loadMilestones();
    wx.stopPullDownRefresh();
  },

  noop() {},

  async loadMilestones() {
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
      const res = await callFamilyService("listGrowthMilestones", {
        familyId: boot.family._id,
        babyId: boot.currentBaby._id,
        recordKind: "milestone",
      });
      const milestones = (res.items || []).map((m) => ({
        ...m,
        displayPhotos:
          Array.isArray(m.photoUrls) && m.photoUrls.length > 0
            ? m.photoUrls
            : m.photoFileIds || [],
        roleClass: getRoleThemeClass(m.authorRole),
      }));
      this.setData({ milestones });
    } catch (e) {
      // handled by api helper
    }
  },

  onOpenMilestoneDrawer() {
    const today = getTodayDateKey();
    const age = this.data.currentBaby
      ? calcBabyAge(this.data.currentBaby.birthDate, today).fullText
      : "";
    setTabBarState(this, { hidden: true });
    this.setData({
      drawerOpen: true,
      form: {
        milestoneTag: "第一次微笑",
        recordDate: today,
        title: "",
        content: "",
      },
      previewAgeText: age,
      localPhotos: [],
    });
  },

  onCloseDrawer() {
    this.setData({ drawerOpen: false });
    setTabBarState(this, { hidden: false });
  },

  onPickTag(e) {
    const tag = e.currentTarget.dataset.tag;
    const updates = { "form.milestoneTag": tag };
    if (!this.data.form.title) {
      updates["form.title"] = tag;
    }
    this.setData(updates);
  },

  onPickDate(e) {
    const recordDate = e.detail.value;
    const previewAgeText = this.data.currentBaby
      ? calcBabyAge(this.data.currentBaby.birthDate, recordDate).fullText
      : "";
    this.setData({
      "form.recordDate": recordDate,
      previewAgeText,
    });
  },

  onFormInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  onChoosePhotos() {
    const remain = 6 - this.data.localPhotos.length;
    if (remain <= 0) return;
    wx.chooseMedia({
      count: remain,
      mediaType: ["image"],
      sizeType: ["compressed"],
      sourceType: ["album", "camera"],
      success: (res) => {
        const paths = (res.tempFiles || []).map((f) => f.tempFilePath);
        this.setData({
          localPhotos: [...this.data.localPhotos, ...paths].slice(0, 6),
        });
      },
    });
  },

  onRemovePhoto(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const copy = [...this.data.localPhotos];
    copy.splice(idx, 1);
    this.setData({ localPhotos: copy });
  },

  async onSubmitMilestone() {
    if (this.data.submitting) return;
    const { form, localPhotos, family, currentBaby } = this.data;
    if (!String(form.title || "").trim() && !String(form.content || "").trim() && localPhotos.length === 0) {
      wx.showToast({ title: "请填写标题、寄语或上传照片", icon: "none" });
      return;
    }

    this.setData({ submitting: true });
    wx.showLoading({ title: "上传珍藏中...", mask: true });
    try {
      const photoFileIds = [];
      for (const localPath of localPhotos) {
        const fid = await uploadCloudPhoto(localPath, `milestones/${family._id}`);
        photoFileIds.push(fid);
      }

      await callFamilyService(
        "addGrowthMilestone",
        {
          familyId: family._id,
          babyId: currentBaby._id,
          recordKind: "milestone",
          milestoneTag: form.milestoneTag,
          recordDate: form.recordDate,
          title: form.title || form.milestoneTag,
          content: form.content,
          photoFileIds,
        },
        { showLoading: false }
      );

      wx.hideLoading();
      this.setData({ drawerOpen: false });
      setTabBarState(this, { hidden: false });
      wx.showToast({ title: "已存入纪念册", icon: "success" });
      await this.loadMilestones();
    } catch (err) {
      wx.hideLoading();
      if (!err || err.code === undefined) {
        wx.showToast({ title: "上传失败，请检查网络后重试", icon: "none" });
      }
    } finally {
      this.setData({ submitting: false });
    }
  },

  onPreviewPhoto(e) {
    const { urls, current } = e.currentTarget.dataset;
    wx.previewImage({
      urls: urls || [current],
      current,
    });
  },

  onDeleteMilestone(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: "删除纪念动态",
      content: "确定要删除这条成长里程碑记录吗？",
      confirmColor: "#C95B4B",
      success: async (res) => {
        if (!res.confirm) return;
        await callFamilyService(
          "deleteGrowthMilestone",
          { familyId: this.data.family._id, id },
          { showLoading: true, loadingTitle: "删除中..." }
        );
        await this.loadMilestones();
      },
    });
  },
});
