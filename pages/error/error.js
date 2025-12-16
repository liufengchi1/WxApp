Page({
  data: {
    title: '发生错误',
    message: '应用程序遇到了一个错误',
    errorDetails: '',
    showDetails: false,
    retryText: '重试',
    showHelp: false,
    tips: []
  },

  onLoad(options) {
    // 接收传递的错误参数
    const {
      title = '发生错误',
      message = '应用程序遇到了一个错误',
      errorDetails = '',
      retryText = '重试',
      showHelp = 'false',
      tips = ''
    } = options;

    this.setData({
      title: decodeURIComponent(title),
      message: decodeURIComponent(message),
      errorDetails: decodeURIComponent(errorDetails || ''),
      retryText: decodeURIComponent(retryText),
      showHelp: showHelp === 'true',
      tips: tips ? decodeURIComponent(tips).split('|') : []
    });
  },

  // 重试操作
  retry() {
    wx.navigateBack({
      delta: 1,
      fail: () => {
        // 如果无法返回，跳转到连接页面
        wx.redirectTo({
          url: '/pages/connect/connect'
        });
      }
    });
  },

  // 返回首页
  goHome() {
    wx.redirectTo({
      url: '/pages/connect/connect'
    });
  },

  // 切换详情显示
  toggleDetails() {
    this.setData({
      showDetails: !this.data.showDetails
    });
  }
});