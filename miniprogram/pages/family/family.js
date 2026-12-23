const { ICONS } = require("../../utils/icons");
const {
  callFamilyService,
  getCachedBootstrap,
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
    roleOptions: ["妈妈", "爸爸", "外婆", "奶奶", "爷爷", "外公"],

    family: null,
    babies: [],
    currentBaby: null,
    myMember: { role: "妈妈" },
    babyAgeText: "",

    babyDrawerOpen: false,
    todayMaxDate: getTodayDateKey(),
    babyForm: {
      babyId: "",
      name: "",
      gender: "girl",
      birthDate: getTodayDateKey(),
      birthWeightKg: "",
      birthHeightCm: "",
    },

    joinDrawerOpen: false,
    joinOtherCode: "",
  },

  onShow() {
    setTabBarState(this, {
      selected: 2,
      hidden: Boolean(this.data.babyDrawerOpen || this.data.joinDrawerOpen),
    });
    this.setData({ todayMaxDate: getTodayDateKey() });
    this.loadFamilyState();
  },

  onHide() {
    setTabBarState(this, { hidden: false });
  },

  async onPullDownRefresh() {
    await this.loadFamilyState(true);
    wx.stopPullDownRefresh();
  },

  noop() {},

  async loadFamilyState(forceRemote = false) {
    let boot = !forceRemote ? getCachedBootstrap() : null;
    try {
      boot = await callFamilyService("bootstrap", {});
    } catch (e) {
      if (!boot) return;
    }
    if (!boot || !boot.hasFamily) {
      this.setData({ hasFamily: false });
      return;
    }
    this.applyBoot(boot);
  },

  applyBoot(boot) {
    const family = {
      ...boot.family,
      members: ((boot.family && boot.family.members) || []).map((m) => ({
        ...m,
        roleClass: getRoleThemeClass(m.role),
      })),
    };
    const baby = boot.currentBaby;
    this.setData({
      hasFamily: true,
      family,
      babies: boot.babies || [],
      currentBaby: baby,
      myMember: boot.myMember || { role: "妈妈" },
      babyAgeText: baby ? calcBabyAge(baby.birthDate).fullText : "",
    });
  },

  async onSwitchBaby(e) {
    const babyId = e.currentTarget.dataset.id;
    if (!babyId || (this.data.currentBaby && babyId === this.data.currentBaby._id)) return;
    const boot = await callFamilyService(
      "switchBaby",
      { familyId: this.data.family._id, babyId },
      { showLoading: true, loadingTitle: "切换宝宝..." }
    );
    this.applyBoot(boot);
  },

  onOpenEditBabyDrawer() {
    const b = this.data.currentBaby;
    if (!b) return;
    setTabBarState(this, { hidden: true });
    this.setData({
      babyDrawerOpen: true,
      babyForm: {
        babyId: b._id,
        name: b.name || "",
        gender: b.gender || "girl",
        birthDate: b.birthDate || getTodayDateKey(),
        birthWeightKg: b.birthWeightKg ? String(b.birthWeightKg) : "",
        birthHeightCm: b.birthHeightCm ? String(b.birthHeightCm) : "",
      },
    });
  },

  onOpenAddBabyDrawer() {
    setTabBarState(this, { hidden: true });
    this.setData({
      babyDrawerOpen: true,
      babyForm: {
        babyId: "",
        name: "",
        gender: "girl",
        birthDate: getTodayDateKey(),
        birthWeightKg: "",
        birthHeightCm: "",
      },
    });
  },

  onCloseBabyDrawer() {
    this.setData({ babyDrawerOpen: false });
    setTabBarState(this, { hidden: false });
  },

  onBabyFormInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`babyForm.${field}`]: e.detail.value });
  },

  onPickBabyGender(e) {
    this.setData({ "babyForm.gender": e.currentTarget.dataset.gender });
  },

  onPickBabyBirth(e) {
    this.setData({ "babyForm.birthDate": e.detail.value });
  },

  async onSubmitBabyForm() {
    if (this.data.submitting) return;
    const { babyForm, family, myMember } = this.data;
    if (!String(babyForm.name || "").trim()) {
      wx.showToast({ title: "请填写宝宝昵称", icon: "none" });
      return;
    }
    this.setData({ submitting: true });
    try {
      const boot = await callFamilyService(
        "saveBabyAndFamily",
        {
          familyId: family._id,
          ...babyForm,
          role: myMember.role,
        },
        { showLoading: true, loadingTitle: "保存中..." }
      );
      this.setData({ babyDrawerOpen: false });
      setTabBarState(this, { hidden: false });
      this.applyBoot(boot);
      wx.showToast({ title: "档案已保存", icon: "success" });
    } finally {
      this.setData({ submitting: false });
    }
  },

  onCopyInviteCode() {
    const code = this.data.family && this.data.family.inviteCode;
    if (!code) return;
    wx.setClipboardData({
      data: String(code),
      success: () => {
        wx.showToast({ title: "同步码已复制", icon: "success" });
      },
    });
  },

  onRegenCode() {
    wx.showModal({
      title: "刷新数据同步码",
      content: "刷新后旧同步码将失效，已同步的设备不受影响。是否继续？",
      confirmColor: "#D97757",
      success: async (res) => {
        if (!res.confirm) return;
        const data = await callFamilyService(
          "regenInviteCode",
          { familyId: this.data.family._id },
          { showLoading: true, loadingTitle: "刷新中..." }
        );
        this.setData({ "family.inviteCode": data.inviteCode });
        wx.showToast({ title: "已生成新同步码", icon: "success" });
      },
    });
  },

  async onChangeMyRole(e) {
    const role = e.currentTarget.dataset.role;
    if (!role || role === this.data.myMember.role) return;
    await callFamilyService(
      "updateMemberRole",
      { familyId: this.data.family._id, role },
      { showLoading: true, loadingTitle: "更新身份..." }
    );
    await this.loadFamilyState(true);
    wx.showToast({ title: `已切换为${role}`, icon: "success" });
  },

  onOpenJoinOtherDrawer() {
    setTabBarState(this, { hidden: true });
    this.setData({ joinDrawerOpen: true, joinOtherCode: "" });
  },

  onCloseJoinDrawer() {
    this.setData({ joinDrawerOpen: false });
    setTabBarState(this, { hidden: false });
  },

  onInputJoinOtherCode(e) {
    this.setData({ joinOtherCode: e.detail.value });
  },

  async onSubmitJoinOther() {
    if (this.data.submitting) return;
    const code = String(this.data.joinOtherCode || "").trim();
    if (!/^\d{6}$/.test(code)) {
      wx.showToast({ title: "请输入 6 位数字同步码", icon: "none" });
      return;
    }
    this.setData({ submitting: true });
    try {
      const boot = await callFamilyService(
        "joinFamilyByCode",
        {
          inviteCode: code,
          role: this.data.myMember.role || "爸爸",
        },
        { showLoading: true, loadingTitle: "正在同步..." }
      );
      this.setData({ joinDrawerOpen: false });
      setTabBarState(this, { hidden: false });
      this.applyBoot(boot);
      wx.showToast({ title: "已同步该宝宝档案", icon: "success" });
    } finally {
      this.setData({ submitting: false });
    }
  },
});
