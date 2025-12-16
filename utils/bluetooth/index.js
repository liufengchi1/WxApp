// J2208蓝牙管理器 - 主入口文件
const { BLUETOOTH_CONFIG } = require('./config.js');
const { COMMANDS } = require('./commands.js');

// 导入各个功能模块
const { TimeSyncModule } = require('./modules/time-sync.js');
const { SoftwareVersionModule } = require('./modules/software-version.js');
const { MacAddressModule } = require('./modules/mac-address.js');
const { BatteryModule } = require('./modules/battery.js');
const { DeviceInfoModule } = require('./modules/device-info.js');
const { HeartRateModule } = require('./modules/heart-rate.js');

class J2208Bluetooth {
  constructor() {
    this.config = BLUETOOTH_CONFIG;
    this.connected = false;
    this.deviceId = '';
    this.deviceFoundCallback = null;

    // 初始化各个功能模块
    this.timeSync = new TimeSyncModule(this.config);
    this.softwareVersion = new SoftwareVersionModule(this.config);
    this.macAddress = new MacAddressModule(this.config);
    this.battery = new BatteryModule(this.config);
    this.deviceInfo = new DeviceInfoModule(this.config);
    this.heartRate = new HeartRateModule(this.config);

    // 核心回调管理
    this.callbacks = new Map();

    // 统一数据对象 - 存储所有设备数据
    this.deviceData = {
      // 设备状态
      connected: false,
      deviceId: '',

      // 核心数据
      heartRate: 0,
      batteryLevel: 0,
      deviceInfo: {},
      macAddress: '',
      softwareVersion: '',
      softwareVersionTime: '',
      timeInfo: '',

      // 状态标记
      loadingHeartRate: false,
      loadingBattery: false,
      loadingDeviceInfo: false,
      loadingMacAddress: false,
      loadingSoftwareVersion: false,
      loadingTimeSync: false,

      // 最后更新时间
      lastUpdate: null
    };

    // 初始化蓝牙适配器
    this.init();
  }

// 初始化蓝牙适配器
  async init() {
    return new Promise((resolve, reject) => {
      wx.openBluetoothAdapter({
        success: (res) => {
          console.log('BLE蓝牙适配器初始化成功:', res);

          // BLE设备特殊设置
          this.setupBLEListeners();
          resolve(res);
        },
        fail: (err) => {
          console.error('❌ 蓝牙适配器初始化失败:', err);
          reject(err);
        }
      });
    });
  }

  // 开始扫描设备
  startScan(callback) {
    return new Promise((resolve, reject) => {
      // 停止之前的扫描
      this.stopScan();

      // BLE设备扫描设置，指定服务UUID进行过滤
      wx.startBluetoothDevicesDiscovery({
        services: [this.config.SERVICE_UUID], // 只扫描包含我们目标服务的设备
        allowDuplicatesKey: true,
        interval: 300, // 扫描间隔300ms，适合穿戴设备
        success: () => {
          console.log('🔍 开始扫描包含指定UUID的BLE穿戴设备:', this.config.SERVICE_UUID);
          this.onDeviceFound(callback);
          resolve();
        },
        fail: (err) => {
          console.error('❌ BLE扫描失败:', err);
          // 如果指定服务UUID失败，尝试扫描所有设备
          console.log('尝试扫描所有BLE设备...');
          wx.startBluetoothDevicesDiscovery({
            allowDuplicatesKey: true,
            interval: 300,
            success: () => {
              console.log('开始扫描所有BLE设备');
              this.onDeviceFound(callback);
              resolve();
            },
            fail: (rejectErr) => {
              console.error('❌ 完全扫描失败:', rejectErr);
              reject(rejectErr);
            }
          });
        }
      });
    });
  }

  // 停止扫描
  stopScan() {
    wx.stopBluetoothDevicesDiscovery({
      success: () => {
        console.log('🛑 停止扫描');
      }
    });
  }

  // 监听发现设备
  onDeviceFound(callback) {
    wx.onBluetoothDeviceFound((res) => {
      if (res.devices.length > 0) {
        const device = res.devices[0];

        // 由于已经在扫描时指定了服务UUID，所以发现的设备都是目标设备
        console.log('📱 发现目标设备:', device.name || '未知设备', device.deviceId);
        callback && callback(device);
      }
    });
  }

  // 检查是否是J2208设备
  isJ2208Device(device) {
    console.log('检测BLE设备:', {
      device: device,
      name: device.name,
      deviceId: device.deviceId,
      rssi: device.RSSI,
      advertisData: device.advertisData ? Array.from(new Uint8Array(device.advertisData)) : null
    });

    // 检查设备名称
    const localName = device.localName || device.name || '';
    if (localName.includes('J2208') || localName.includes('j2208')) {
      return true;
    }

    // 检查设备ID
    const deviceId = device.deviceId;
    if (deviceId.includes('J2208') || deviceId.includes('j2208')) {
      return true;
    }

    // 由于我们已经在扫描时指定了服务UUID，所以发现的所有设备都应该是目标设备
    // 但为了保险起见，我们还是要验证设备是否包含���标服务

    // 检查设备是否在广播数据中包含我们的服务UUID
    if (device.advertisData && device.advertisData.byteLength > 0) {
      const advertisData = new Uint8Array(device.advertisData);
      const advertisDataHex = Array.from(advertisData).map(b => b.toString(16).padStart(2, '0')).join('');

      console.log('广播数据十六进制:', advertisDataHex);

      // 查找服务UUID在广播数据中的位置 (0xFFF0)
      const serviceUuidHex = this.config.SERVICE_UUID.substring(4, 8).toLowerCase(); // 提取FFF0
      if (advertisDataHex.includes(serviceUuidHex)) {
        console.log('在广播数据中找到目标服务UUID:', serviceUuidHex);
        return true;
      }
    }

    // 如果设备有服务列表，检查是否包含我们的目标服务
    if (device.advertisServiceUUIDs && device.advertisServiceUUIDs.length > 0) {
      return device.advertisServiceUUIDs.includes(this.config.SERVICE_UUID);
    }

    return false;
  }

  // 设置BLE监听器
  setupBLEListeners() {
    // 监听BLE连接状态变化
    wx.onBLEConnectionStateChange((res) => {
      console.log('BLE连接状态变化:', res);
      this.connected = res.connected;

      if (!res.connected) {
        console.log('BLE设备已断开连接');
        // 清理连接状态
        this.deviceId = '';
        this.triggerCallback('disconnected', { deviceId: res.deviceId });
      }
    });

    // 监听适配器状态变化
    wx.onBluetoothAdapterStateChange((res) => {
      console.log('BLE适配器状态变化:', res);
      if (!res.available) {
        console.log('BLE适配器不可用');
        this.connected = false;
        this.triggerCallback('adapterUnavailable');
      }
    });
  }

  // 连接设备
  async connectDevice(deviceId) {
    try {
      console.log('开始连接设备:', deviceId);

      // 创建连接
      await wx.createBLEConnection({
        deviceId: deviceId
      });

      this.deviceId = deviceId;
      this.connected = true; // 立即设置连接状态

      // 更新统一数据对象
      this.updateDeviceData('connected', true);
      this.updateDeviceData('deviceId', deviceId);

      // 为所有模块设置设备ID、连接状态和配置
      const modules = [this.timeSync, this.softwareVersion, this.macAddress, this.battery, this.deviceInfo, this.heartRate];
      modules.forEach(module => {
        module.deviceId = deviceId;
        module.connected = true;
        module.config = this.config;
        // 设置主管理器引用，用于统一数据更新
        if (typeof module.setMainManager === 'function') {
          module.setMainManager(this);
        }
      });

      // 获取服务
      await wx.getBLEDeviceServices({
        deviceId: deviceId
      });

      // 获取特征值
      await wx.getBLEDeviceCharacteristics({
        deviceId: deviceId,
        serviceId: this.config.SERVICE_UUID
      });

      // 启用通知并设置数据接收
      console.log('🔔 启用通知...');
      await this.enableNotify(deviceId);
      console.log('✅ 通知启用成功');

      // 通知启用成功后，设置数据接收监听器
      this.setupDataReceiver();
      console.log('👂 数据接收监听器已设置');

      this.connected = true;
      console.log('✅ 设备连接成功');

      return { success: true, deviceId };

    } catch (error) {
      console.error('❌ 设备连接失败:', error);
      return { success: false, error };
    }
  }

  // 启用通知
  async enableNotify(deviceId) {
    return wx.notifyBLECharacteristicValueChange({
      deviceId: deviceId,
      serviceId: this.config.SERVICE_UUID,
      characteristicId: this.config.RX_CHAR_UUID,
      state: true
    });
  }

  // 断开连接
  async disconnect() {
    if (this.deviceId) {
      try {
        await wx.closeBLEConnection({
          deviceId: this.deviceId
        });
        this.connected = false;
        this.deviceId = '';
        console.log('设备已断开连接');
      } catch (error) {
        console.error('断开连接失败:', error);
      }
    }
  }

  // 设置BLE数据接收监听器
  setupDataReceiver() {
    wx.onBLECharacteristicValueChange((res) => {
      if (res.deviceId === this.deviceId &&
          res.serviceId === this.config.SERVICE_UUID &&
          res.characteristicId === this.config.RX_CHAR_UUID) {

        // 处理接收到的数据
        this.handleReceivedData(new Uint8Array(res.value));
      }
    });
  }

  // 处理接收到的数据
  handleReceivedData(data) {
    console.log('📨 收到蓝牙数据:', Array.from(data).map(b => `0x${b.toString(16)}`).join(' '));

    if (data.length < 2) {
      console.warn('数据包太短，忽略');
      return;
    }

    const cmd = data[0];
    const payload = data.slice(1, -1); // 去掉命令码和CRC

    // 根据命令码分发到对应模块
    switch (cmd) {
      case 0x13: // 电量
        this.battery.parseBatteryData(payload);
        break;
      case 0x04: // 设备信息
        this.deviceInfo.parseDeviceInfoData(payload);
        break;
      case 0x22: // MAC地址
        console.log('🔍 处理MAC地址命令，payload长度:', payload.length);
        console.log('🔍 MAC地址原始payload:', Array.from(payload).map(b => `0x${b.toString(16)}`));
        this.macAddress.parseMacAddressData(payload);
        break;
      case 0x27: // 软件版本
        this.softwareVersion.parseSoftwareVersionData(payload);
        break;
      case 0x41: // 时间同步
        this.timeSync.parseTimeSyncResponse(payload);
        break;
      case 0x28: // 健康测量（心率）
        this.heartRate.parseHealthMeasureResponse(payload);
        break;
      case 0x54: // 心率数据
        this.heartRate.parseHeartRateData(data); // 传递完整数据包用于解析
        break;
      default:
        console.log('未知命令码:', `0x${cmd.toString(16)}`);
    }
  }

  // 回调管理
  on(event, callback) {
    // 注册到主管理器
    if (!this.callbacks.has(event)) {
      this.callbacks.set(event, []);
    }
    this.callbacks.get(event).push(callback);

    // 同时注册到对应模块
    this.timeSync.on(event, callback);
    this.softwareVersion.on(event, callback);
    this.macAddress.on(event, callback);
    this.battery.on(event, callback);
    this.deviceInfo.on(event, callback);
    this.deviceInfo.on('deviceInfoError', callback);
    this.heartRate.on(event, callback);
    this.heartRate.on('realtimeHeartRate', callback);
    this.heartRate.on('realtimeHeartRateError', callback);
  }

  off(event, callback) {
    // 从主管理器移除
    if (this.callbacks.has(event)) {
      const callbacks = this.callbacks.get(event);
      const index = callbacks.indexOf(callback);
      if (index > -1) {
        callbacks.splice(index, 1);
      }
    }

    // 同时从各模块移除
    this.timeSync.off(event, callback);
    this.softwareVersion.off(event, callback);
    this.macAddress.off(event, callback);
    this.battery.off(event, callback);
    this.deviceInfo.off(event, callback);
    this.heartRate.off(event, callback);
  }

  // 各功能模块的方法代理
  async syncTime() {
    return this.timeSync.syncTime();
  }
  //获取软件版本
  async getSoftwareVersion() {
    return this.softwareVersion.getSoftwareVersion();
  }
  //获取MAC地址
  async getMacAddress() {
    return this.macAddress.getMacAddress();
  }
  //获取电池容量
  async getBattery() {
    return this.battery.getBattery();
  }
  //获取设备信息
  async getDeviceInfo() {
    return this.deviceInfo.getDeviceInfo();
  }
  //获取最后一次心率
  async getLatestHeartRate() {
    return this.heartRate.getLatestHeartRate();
  }

  async measureHeartRate() {
    return this.heartRate.measureHeartRate();
  }
  //一进入页面时获取的核心数据部分
  async getAllCoreData() {
    console.log('获取所有核心数据...');

    wx.showLoading({ title: '获取数据中...' });

    try {
      await Promise.all([
        this.getDeviceInfo(),
        this.getBattery(),
        this.getMacAddress(),
        this.getSoftwareVersion(),
        this.syncTime()
      ]);

      wx.hideLoading();
      wx.showToast({ title: '数据获取完成', icon: 'success' });

    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: '获取失败', icon: 'none' });
    }
  }

  // 兼容旧版本的方法名
  connect() {
    // 这是一个兼容方法，实际设备连接需要具体的deviceId
    console.log('请使用 connectDevice(deviceId) 方法');
  }

  // 获取连接状态
  isConnected() {
    return this.connected;
  }

  // 获取设备ID
  getDeviceId() {
    return this.deviceId;
  }

  // 统一更新设备数据并触发事件
  updateDeviceData(key, value) {
    const oldValue = this.deviceData[key];
    this.deviceData[key] = value;
    this.deviceData.lastUpdate = new Date();

    console.log(`🔄 数据更新: ${key} = ${value} (之前: ${oldValue})`);

    // 触发统一数据更新事件
    this.triggerCallback('dataUpdate', { ...this.deviceData });

    // 也触发单独的事件以保持兼容性
    this.triggerCallback(key, value);
  }

  // 获取完整设备数据
  getDeviceData() {
    return { ...this.deviceData };
  }

  // 更新加载状态
  updateLoadingStatus(key, loading) {
    this.deviceData[`loading${key}`] = loading;
    this.triggerCallback('dataUpdate', { ...this.deviceData });
  }

  // 测试BLE设备通信 (心率检测)
  testCommunication() {
    if (!this.connected) {
      return Promise.reject(new Error('设备未连接'));
    }

    console.log('测试BLE设备通信...');
    return this.heartRate.getLatestHeartRate();
  }

  // 触发回调
  triggerCallback(event, data) {
    if (this.callbacks.has(event)) {
      this.callbacks.get(event).forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          console.error(`回调执行错误 (${event}):`, error);
        }
      });
    }
  }
}

// 创建全局实例
const bluetooth = new J2208Bluetooth();

// 导出实例 (CommonJS格式)
module.exports = bluetooth;