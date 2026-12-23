Component({
  data: {
    selected: 0,
    hidden: false,
    list: [
      { pagePath: "/pages/index/index", text: "今日照护" },
      { pagePath: "/pages/growth/growth", text: "成长曲线" },
      { pagePath: "/pages/family/family", text: "宝宝档案" },
    ],
  },
  methods: {
    onSwitchTab(e) {
      const { path, index } = e.currentTarget.dataset;
      if (index === this.data.selected) return;
      wx.switchTab({ url: path });
    },
  },
});
