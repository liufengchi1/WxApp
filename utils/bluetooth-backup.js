// 蓝牙通信管理器
class BluetoothManager {
  constructor() {
    this.deviceId = '';
    this.connected = false;
    this.callbacks = {};

    // 根据厂家文档J2208更新UUID
    this.SERVICE_UUID = '0000FFF0-0000-1000-8000-00805F9B34FB';  // J2208主服务UUID (基于0xFFF0)
    this.TX_CHAR_UUID = '0000FFF6-0000-1000-8000-00805F9B34FB';  // TX特征值UUID (基于0xFFF6，手机发送数据给手环)
    this.RX_CHAR_UUID = '0000FFF7-0000-1000-8000-00805F9B34FB';  // RX特征值UUID (基于0xFFF7，手环发送数据给手机)
    this.PACKET_LENGTH = 16; // 数据包长度固定为16字节

    // 数据包处理配置 - 根据命令类型动态设置长度
    this.DATA_PACKET_CONFIG = {
      MAX_RAW_LENGTH: 240,        // 原始数据最大长度
      COMMAND_LENGTHS: {
        [0x54]: 21,  // 心率数据：0x54 + 20字节数据 = 21字节（文档明确说明最小21字节）
        [0x13]: 16,  // 电量数据：16字节标准
        [0x04]: 16,  // 设备信息：16字节标准
        [0x22]: 16,  // MAC地址：16字节标准
        [0x27]: 16,  // 软件版本：16字节标准
        [0x28]: 16,  // 健康测量：16字节标准
        [0x41]: 16,  // 时间获取：16字节标准
        [0x01]: 16,   // 设置时间 16字节标准
        DEFAULT: 16   // 默认长度
      },
      // 特殊命令的失败返回码
      ERROR_COMMANDS: {
        [0xA7]: 0x27,  // 软件版本失败返回0xA7，对应成功命令0x27
        [0x84]: 0x04,  // 设备信息失败返回0x84，对应成功命令0x04
        [0xC1]: 0x41,   // 时间获取失败返回0xC1，对应成功命令0x41
        [0x81]: 0x01   //设置时间部分失败返回0x81 成功返回0x01
      }
    };

    // 核心功能指令定义
    this.CMD = {
      // 查询指令
      GET_BATTERY: 0x13,           // 查询电量
      GET_HEART_RATE: 0x54,        // 查询历史心率数据
      SYNC_TIME: 0x41,             // 获取时间
      GET_DEVICE_INFO: 0x04,       // 读取手环基本参数
      GET_MAC_ADDRESS: 0x22,       // 读取MAC地址
      GET_SOFTWARE_VERSION: 0x27,  // 读取软件版本号
      SET_TIME:0x01,   //设置时间部分

      // 健康测量控制
      HEALTH_MEASURE: 0x28,        // 健康测量控制（实时心率测量）
      // 健康测量控制参数 (根据第16页文档)
      HEALTH_MEASURE_PARAM: {
        HRV: 0x01,                 // HRV测量
        HEART_RATE: 0x02,          // 心率测量
        BLOOD_OXYGEN: 0x03,        // 血氧测量
        TEMPERATURE: 0x04,         // 温度测量
        MEASURE_ON: 0x01,          // 开启测量 (BB参数)
        MEASURE_OFF: 0x00          // 关闭测量 (BB参数)
      }
    };
  }

  // 初始化蓝牙适配器 (BLE设备专用)
  init() {
    return new Promise((resolve, reject) => {
      wx.openBluetoothAdapter({
        success: (res) => {
          console.log('BLE蓝牙适配器初始化成功:', res);

          // BLE设备特殊设置
          this.setupBLEListeners();
          resolve(res);
        },
        fail: (err) => {
          console.error('BLE蓝牙初始化失败:', err);
          reject(err);
        }
      });
    });
  }

  // 设置BLE设备专用监听器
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

  // 开始扫描BLE设备 (基于UUID过滤)
  startScan(callback) {
    return new Promise((resolve, reject) => {
      // 停止之前的扫描
      this.stopScan();

      // BLE设备扫描设置，指定服务UUID进行过滤
      wx.startBluetoothDevicesDiscovery({
        services: [this.SERVICE_UUID], // 只扫描包含我们目标服务的设备
        allowDuplicatesKey: true,
        interval: 300, // 扫描间隔300ms，适合穿戴设备
        success: () => {
          console.log('开始扫描包含指定UUID的BLE穿戴设备:', this.SERVICE_UUID);
          this.onDeviceFound(callback);
          resolve();
        },
        fail: (err) => {
          console.error('BLE扫描失败:', err);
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
              console.error('完全扫描失败:', rejectErr);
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
        console.log('停止扫描');
      }
    });
  }

  // 监听发现设备
  onDeviceFound(callback) {
    wx.onBluetoothDeviceFound((res) => {
      if (res.devices.length > 0) {
        const device = res.devices[0];

        // 根据厂家文档过滤J2208手环
        if (this.isJ2208Device(device)) {
          console.log('发现J2208手环:', device.name, device.deviceId);
          callback(device);
        } else {
          console.log('发现其他设备:', device.name || '无名称', device.deviceId);
        }
      }
    });
  }

  // 判断是否为目标BLE设备 (基于UUID)
  isJ2208Device(device) {
    console.log('检测BLE设备:', {
      device: device,
      name: device.name,
      deviceId: device.deviceId,
      rssi: device.RSSI,
      advertisData: device.advertisData ? Array.from(new Uint8Array(device.advertisData)) : null
    });

    // 由于我们已经在扫描时指定了服务UUID，所以发现的所有设备都应该是目标设备
    // 但为了保险起见，我们还是要验证设备是否包含目标服务

    // 检查设备是否在广播数据中包含我们的服务UUID
    if (device.advertisData && device.advertisData.byteLength > 0) {
      const advertisData = new Uint8Array(device.advertisData);
      const advertisDataHex = Array.from(advertisData).map(b => b.toString(16).padStart(2, '0')).join('');

      console.log('广播数据十六进制:', advertisDataHex);

      // 查找服务UUID在广播数据中的位置 (0xFFF0)
      const serviceUuidHex = this.SERVICE_UUID.substring(4, 8).toLowerCase(); // 提取FFF0
      if (advertisDataHex.includes(serviceUuidHex)) {
        console.log('在广播数据中找到目标服务UUID:', serviceUuidHex);
        return true;
      }
    }

    // 如果设备有服务列表，检查是否包含我们的目标服务
    if (device.advertisServiceUUIDs && device.advertisServiceUUIDs.length > 0) {
      console.log('设备广播的服务UUIDs:', device.advertisServiceUUIDs);

      const hasTargetService = device.advertisServiceUUIDs.some(serviceUuid =>
        serviceUuid.toUpperCase().includes('FFF0')
      );

      if (hasTargetService) {
        console.log('在广播服务中找到目标服务UUID');
        return true;
      }
    }

    // 如果扫描时指定了服务UUID，那么发现的设备理论上都是目标设备
    console.log('基于扫描UUID过滤，认为是目标设备');
    return true;
  }

  // 连接BLE设备
  connectDevice(deviceId) {
    return new Promise((resolve, reject) => {
      console.log('开始连接BLE设备:', deviceId);

      wx.createBLEConnection({
        deviceId: deviceId,
        timeout: 15000, // BLE设备连接超时时间15秒
        success: () => {
          this.deviceId = deviceId;
          this.connected = true;
          console.log('BLE设备连接成功:', deviceId);

          // 短暂延时后获取服务 (BLE设备需要时间稳定连接)
          setTimeout(() => {
            this.getServices()
              .then((service) => {
                this.serviceId = service.uuid;
                console.log('获取BLE服务成功:', service.uuid);
                return this.setupNotification();
              })
              .then(() => {
                console.log('BLE设备完整连接成功');
                resolve();
              })
              .catch((err) => {
                console.error('BLE服务设置失败:', err);
                reject(err);
              });
          }, 1000);
        },
        fail: (err) => {
          console.error('BLE设备连接失败:', err);
          this.connected = false;
          reject(err);
        }
      });
    });
  }

  // 获取设备服务并验证
  getServices() {
    return new Promise((resolve, reject) => {
      wx.getBLEDeviceServices({
        deviceId: this.deviceId,
        success: (res) => {
          console.log('找到所有服务:', res.services.map(s => s.uuid));

          // 查找目标服务UUID
          const targetService = res.services.find(s => s.uuid === this.SERVICE_UUID);

          if (targetService) {
            console.log('找到目标服务:', targetService.uuid);
            // 保存服务ID
            this.serviceId = targetService.uuid;

            // 进一步验证服务，获取特征值
            this.getCharacteristics(targetService)
              .then(() => {
                resolve(targetService);
              })
              .catch(reject);
          } else {
            console.error('未找到目标服务:', this.SERVICE_UUID);
            console.log('可用服务:', res.services.map(s => s.uuid));

            // 检查是否有类似的服务（可能UUID格式不同）
            const similarService = res.services.find(s =>
              s.uuid.includes('FFF0') || s.uuid.toLowerCase().includes('fff0')
            );

            if (similarService) {
              console.log('找到类似的服务，可能UUID格式不同:', similarService.uuid);
              // 更新服务UUID为实际找到的
              this.SERVICE_UUID = similarService.uuid;
              this.serviceId = similarService.uuid;
              this.getCharacteristics(similarService)
                .then(() => {
                  resolve(similarService);
                })
                .catch(reject);
            } else {
              reject(new Error(`未找到目标服务 ${this.SERVICE_UUID}，请确认设备正确`));
            }
          }
        },
        fail: reject
      });
    });
  }

  // 获取特征值并验证TX/RX UUID
  getCharacteristics(service) {
    return new Promise((resolve, reject) => {
      wx.getBLEDeviceCharacteristics({
        deviceId: this.deviceId,
        serviceId: service.uuid,
        success: (res) => {
          console.log('找到所有特征值:', res.characteristics.map(c => c.uuid));

          const txChar = res.characteristics.find(c => c.uuid === this.TX_CHAR_UUID);
          const rxChar = res.characteristics.find(c => c.uuid === this.RX_CHAR_UUID);

          if (txChar && rxChar) {
            console.log('找到TX和RX特征值');
            resolve({ service, txChar, rxChar });
          } else {
            // 检查是否有类似的特征值
            const similarTx = res.characteristics.find(c =>
              c.uuid.includes('FFF6') || c.uuid.toLowerCase().includes('fff6')
            );
            const similarRx = res.characteristics.find(c =>
              c.uuid.includes('FFF7') || c.uuid.toLowerCase().includes('fff7')
            );

            if (similarTx && similarRx) {
              console.log('找到类似的TX/RX特征值，更新UUID');
              this.TX_CHAR_UUID = similarTx.uuid;
              this.RX_CHAR_UUID = similarRx.uuid;
              resolve({ service, similarTx, similarRx });
            } else {
              console.error('TX/RX特征值不完整');
              console.log('找到的特征值:', res.characteristics.map(c => c.uuid));
              reject(new Error('未找到完整的TX/RX特征值'));
            }
          }
        },
        fail: reject
      });
    });
  }

  // 开启通知
  setupNotification() {
    console.log('=== 开启J2208通知 ===');
    console.log('设备ID:', this.deviceId);
    console.log('服务ID:', this.serviceId || this.SERVICE_UUID);
    console.log('RX特征UUID:', this.RX_CHAR_UUID);

    return new Promise((resolve, reject) => {
      // 使用J2208主服务
      const serviceId = this.serviceId || this.SERVICE_UUID;

      wx.notifyBLECharacteristicValueChange({
        deviceId: this.deviceId,
        serviceId: serviceId,
        characteristicId: this.RX_CHAR_UUID,
        state: true,
        success: () => {
          console.log('✅ J2208通知开启成功');
          console.log('开始监听设备数据...');
          this.onDataReceived();
          resolve();
        },
        fail: (err) => {
          console.error('❌ J2208通知开启失败:', err);
          console.error('可能的原因: 1. 设备连接不稳定 2. 特征值不支持通知 3. 权限问题');
          reject(err);
        }
      });
    });
  }

  // 监听数据接收
  onDataReceived() {
    console.log('设置BLE数据接收监听器...');
    wx.onBLECharacteristicValueChange((res) => {
      const rawData = new Uint8Array(res.value);

      // 根据命令码动态处理数据包长度
      let limitedData = rawData;
      if (rawData.length > 16) {
        // 查找命令码位置（可能在第0位或第1位）
        const commandCode = this.detectCommandCode(rawData);
        const expectedLength = this.DATA_PACKET_CONFIG.COMMAND_LENGTHS[commandCode] || this.DATA_PACKET_CONFIG.COMMAND_LENGTHS.DEFAULT;

        console.log('📡 检测到命令码:', `0x${commandCode.toString(16)}`, '期望长度:', expectedLength, '字节');

        // 根据命令码智能截取
        limitedData = this.truncateByCommand(rawData, commandCode, expectedLength);
        console.log('📡 根据命令码截取数据:', rawData.length, '->', limitedData.length);
      }

      console.log('📡 收到BLE数据广播:', {
        deviceId: res.deviceId,
        serviceId: res.serviceId,
        characteristicId: res.characteristicId,
        originalLength: rawData.length,
        processedLength: limitedData.length,
        value: Array.from(limitedData),
        hexString: Array.from(limitedData).map(b => `0x${b.toString(16).padStart(2, '0')}`).join(' ')
      });

      // 检查是否是正确的特征值
      if (res.serviceId === this.SERVICE_UUID && res.characteristicId === this.RX_CHAR_UUID) {
        console.log('✅ 服务UUID和特征UUID匹配，开始解析...');

        // 即使设备ID不匹配也尝试解析，用于调试
        if (res.deviceId !== this.deviceId) {
          console.log('⚠️ 设备ID不匹配，但仍尝试解析');
          console.log('当前设备ID:', this.deviceId);
          console.log('收到数据设备ID:', res.deviceId);
        }

        // 使用限制后的数据进行解析
        if (limitedData.length >= 9) {
          // 检查是否是有效的指令响应
          const cmd = limitedData[0];
          console.log('🔍 指令码检查:', {
            '原始第一个字节': limitedData[0],
            '十六进制显示': `0x${limitedData[0].toString(16)}`,
            '十进制值': limitedData[0],
            '期望GET_SOFTWARE_VERSION': this.CMD.GET_SOFTWARE_VERSION,
            '期望SYNC_TIME': this.CMD.SYNC_TIME
          });

          if (cmd === this.CMD.GET_BATTERY || cmd === this.CMD.GET_HEART_RATE ||
              cmd === this.CMD.GET_MAC_ADDRESS || cmd === this.CMD.GET_SOFTWARE_VERSION ||
              cmd === this.CMD.HEALTH_MEASURE || cmd === this.CMD.SYNC_TIME ||
              cmd === this.CMD.GET_DEVICE_INFO) {
            console.log(`✅ 收到指令响应 (0x${cmd.toString(16)})，长度: ${limitedData.length}`);
            this.parseResponse(limitedData);
          } else {
            console.warn(`⚠️ 未知指令响应: 0x${cmd.toString(16)}`);
            console.log('前20字节数据:', Array.from(limitedData).map(b => `0x${b.toString(16).padStart(2, '0')}`).join(' '));
          }
        } else {
          console.warn(`⚠️ 数据包长度过短: ${limitedData.length}字节，期望至少9字节`);
        }
      } else {
        console.log('❌ 服务UUID或特征UUID不匹配，忽略数据');
        console.log('期望服务:', this.SERVICE_UUID);
        console.log('期望特征:', this.RX_CHAR_UUID);
        console.log('实际服务:', res.serviceId);
        console.log('实际特征:', res.characteristicId);
      }
    });
  }

  // 计算CRC校验码
  calculateCRC(data) {
    let crc = 0;
    for (let i = 0; i < data.length; i++) {
      crc += data[i];
    }
    return crc & 0xFF;
  }

  // 验证CRC校验码
  verifyCRC(data) {
    if (data.length !== 16) {
      console.warn('CRC验证失败: 数据包长度不正确');
      return false;
    }

    const calculatedCRC = this.calculateCRC(data.slice(0, 15));
    const receivedCRC = data[15];

    console.log('CRC验证:', {
      calculated: `0x${calculatedCRC.toString(16)}`,
      received: `0x${receivedCRC.toString(16)}`,
      valid: calculatedCRC === receivedCRC
    });

    return calculatedCRC === receivedCRC;
  }

  // 发送指令 (16字节固定长度)
  sendCommand(cmd, data = new Uint8Array(0)) {
    if (!this.connected) {
      throw new Error('设备未连接');
    }

    console.log('🚀 构造指令包，命令码:', `0x${cmd.toString(16)}`);

    const packet = new Uint8Array(16);
    packet[0] = cmd;  // 命令码

    // 数据内容 (14字节)
    const dataLength = Math.min(data.length, 14);
    for (let i = 0; i < dataLength; i++) {
      packet[1 + i] = data[i];
    }

    // CRC校验
    packet[15] = this.calculateCRC(packet.slice(0, 15));

    console.log('📤 发送数据包:', Array.from(packet).map(b => `0x${b.toString(16)}`).join(' '));

    return this.sendRawData(packet);
  }

  // 解析响应数据 (处理不同长度)
  parseResponse(data) {
    console.log('📨 收到蓝牙响应数据，长度:', data.length);
    console.log('📨 响应数据:', Array.from(data).map(b => `0x${b.toString(16)}`).join(' '));

    // 检查最小长度要求
    if (data.length < 2) {
      console.warn('❌ 数据包太短，忽略');
      return;
    }

    // 如果不是16字节，可能是不同格式的响应，尝试解析
    if (data.length !== 16) {
      console.warn('⚠️ 数据包长度不标准:', data.length, '尝试兼容解析');
    }

    // 如果是16字节，进行CRC校验
    if (data.length === 16 && !this.verifyCRC(data)) {
      console.warn('⚠️ CRC校验失败，但继续尝试解析');
    }

    // 根据数据包长度选择解析方式
    let cmd, payload;

    if (data.length === 16) {
      // 标准16字节格式: 命令(1) + 数据(14) + CRC(1)
      cmd = data[0];                // B1: 命令码
      payload = data.slice(1, 15); // B2-B15: 14字节数据
      console.log('📨 标准16字节格式，指令码:', `0x${cmd.toString(16)} (${cmd})`);
      console.log('📨 载荷:', Array.from(payload));
    } else if (data.length >= 9) {
      // J2208简化格式: 指令(1) + 数据(n) + CRC(1)
      cmd = data[0];                // B1: 命令码
      payload = data.slice(1, -1);  // B2 - 倒数第二字节: 数据载荷
      console.log('📨 J2208简化格式，指令码:', `0x${cmd.toString(16)} (${cmd})`);
      console.log('📨 载荷:', Array.from(payload));
      console.log('📨 CRC:', `0x${data[data.length-1].toString(16)}`);
    } else {
      console.error('❌ 数据包太短，无法解析');
      return;
    }

    // 检查命令码 - 对于J2208，Bit7可能不是CRC错误标志
    const originalCmd = cmd;  // 直接使用原始命令码，不修改

    console.log(`解析结果:`);
    console.log(`  原始命令码: 0x${cmd.toString(16)} (${cmd})`);
    console.log(`  命令码匹配: ${originalCmd}`);
    console.log(`  载荷数据:`, Array.from(payload));

    // 检查是否是错误响应（根据文档，0x93表示电量查询失败）
    if (cmd === 0x93) {
      console.error('❌ 设备返回错误响应 (0x93) - 电量查询失败');
      this.triggerCallback('battery', 0);
      return;
    }

    // 特殊处理：如果是心率响应(0x54)，使用新的解析格式
    if (cmd === this.CMD.GET_HEART_RATE) {
      console.log('🔍 检测到心率响应(0x54)，使用新格式解析:');
      console.log('  数据包长度:', data.length);
      console.log('  期望格式: 0x54 ID1 ID2 YY MM DD HH mm SS SD1 SD2...SD12');

      if (data.length >= 9) { // 至少需要9个字节才能解析基本信息
        console.log('  解析心率历史数据:');
        const id1 = data[1] || 0;
        const id2 = data[2] || 0;
        const year = data[3] || 0;
        const month = data[4] || 0;
        const day = data[5] || 0;
        const hour = data[6] || 0;
        const minute = data[7] || 0;
        const second = data[8] || 0;

        // 正确解析年份
        const fullYear = 2000 + year; // 两位数年份 + 2000
        console.log(`    数据ID: ${id1}${id2}`);
        console.log(`    原始年份数据: ${year}`);
        console.log(`    时间: ${fullYear}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')} ${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')}`);

        // 解析心率数据 (从第9字节开始，每个字节代表10秒的心率值)
        if (data.length > 9) {
          const heartRates = [];
          for (let i = 9; i < data.length; i++) {
            const hr = data[i];
            if (hr > 0 && hr <= 220) { // 有效心率范围
              heartRates.push(hr);
            }
          }

          console.log(`    心率数据 (${heartRates.length}个):`, heartRates);

          if (heartRates.length > 0) {
            // 使用最新的心率值（最后一个）
            const latestHeartRate = heartRates[heartRates.length - 1];
            console.log(`    最新心率: ${latestHeartRate}`);
            this.parseHeartRateData(new Uint8Array([latestHeartRate]));
            return; // 直接返回，不进入switch
          }
        }
      }

      console.log('  数据格式不完整，无法解析心率');
    }

    // 特殊处理：如果收到0x54，分析完整数据包结构
    if (cmd === 0x54) {
      console.log('🔍 检测到0x54，可能是旧格式响应:');
      console.log('  第0字节 (指令码?):', data[0], `0x${data[0].toString(16)}`);
      console.log('  第1字节 (长度?):', data[1], `0x${data[1].toString(16)}`);
      console.log('  第2字节 (可能是心率?):', data[2], `0x${data[2].toString(16)}`);

      // 尝试将第2字节作为心率数据
      if (data.length >= 3 && data[2] > 0 && data[2] <= 220) {
        console.log(`    可能的心率值: ${data[2]} (在合理范围内)`);
        this.parseHeartRateData(new Uint8Array([data[2]]));
        return; // 直接返回，不进入switch
      }
    }

    // 根据指令码解析数据 (使用清理后的命令码，忽略CRC错误位)
    switch (originalCmd) {
      // 查询指令响应
      case this.CMD.GET_BATTERY: // 电量数据 (0x13)
        console.log('解析电量数据，指令码:', `0x${this.CMD.GET_BATTERY.toString(16)}`);
        this.parseBatteryData(payload);
        break;

      case this.CMD.GET_HEART_RATE: // 历史心率数据 (0x54)
        console.log('💓 解析心率数据，指令码:', `0x${this.CMD.GET_HEART_RATE.toString(16)}`);
        console.log('心率载荷:', Array.from(payload));
        this.parseHeartRateData(payload);
        break;

      
      case this.CMD.GET_BLOOD_PRESSURE: // 血压数据 (0x87)
        console.log('解析血压数据，指令码:', `0x${this.CMD.GET_BLOOD_PRESSURE.toString(16)}`);
        this.parseBloodPressureData(payload);
        break;

      case this.CMD.GET_BLOOD_SUGAR: // 血糖数据 (0x78)
        console.log('解析血糖数据，指令码:', `0x${this.CMD.GET_BLOOD_SUGAR.toString(16)}`);
        this.parseBloodSugarData(payload);
        break;

      case this.CMD.SYNC_TIME: // 时间同步响应 (0x41)
        console.log('解析时间同步响应，指令码:', `0x${this.CMD.SYNC_TIME.toString(16)}`);
        this.parseTimeSyncResponse(payload);
        break;

      case this.CMD.GET_DEVICE_INFO: // 设备信息 (0x04)
        console.log('解析设备信息，指令码:', `0x${this.CMD.GET_DEVICE_INFO.toString(16)}`);
        this.parseDeviceInfoData(payload);
        break;

      case this.CMD.GET_MAC_ADDRESS: // MAC地址 (0x22)
        console.log('解析MAC地址，指令码:', `0x${this.CMD.GET_MAC_ADDRESS.toString(16)}`);
        this.parseMacAddressData(payload);
        break;

      case this.CMD.GET_SOFTWARE_VERSION: // 软件版本 (0x27)
        console.log('解析软件版本，指令码:', `0x${this.CMD.GET_SOFTWARE_VERSION.toString(16)}`);
        this.parseSoftwareVersionData(payload);
        break;

      case this.CMD.HEALTH_MEASURE: // 健康测量控制响应 (0x28)
        console.log('解析健康测量响应，指令码:', `0x${this.CMD.HEALTH_MEASURE.toString(16)}`);
        this.parseHealthMeasureResponse(payload);
        break;

      // 设置指令响应
      case this.CMD.SET_HEART_RATE_ALARM: // 心率报警响应
        this.parseHeartRateAlarmResponse(payload);
        break;

      case this.CMD.SET_BLOOD_PRESSURE_ALARM: // 血压报警响应
        this.parseBloodPressureAlarmResponse(payload);
        break;

      case this.CMD.SET_BLOOD_SUGAR_ALARM: // 血糖报警响应
        this.parseBloodSugarAlarmResponse(payload);
        break;

      case this.CMD.SET_LANGUAGE: // 语言设置响应
        this.parseLanguageResponse(payload);
        break;

      case this.CMD.SET_TIME_FORMAT: // 时间格式响应
        this.parseTimeFormatResponse(payload);
        break;

      case this.CMD.SET_UNIT: // 单位设置响应
        this.parseUnitResponse(payload);
        break;

      // 通用指令
      case this.CMD.APP_ACK: // APP确认
        this.parseAppAckResponse(payload);
        break;

      case this.CMD.DEVICE_ACK: // 设备确认
        this.parseDeviceAckResponse(payload);
        break;

      case this.CMD.REAL_TIME_UPLOAD: // 实时上传数据
        this.parseRealtimeData(payload);
        break;

      default:
        console.log('❌ 未知指令码:', `0x${originalCmd.toString(16)} (${originalCmd})`);
        console.log('原始命令码:', `0x${cmd.toString(16)} (${cmd})`);
        console.log('完整数据包:', Array.from(data));
        console.log('载荷数据:', Array.from(payload));
        console.log('发送的心率指令:', `0x${this.CMD.GET_HEART_RATE.toString(16)} (${this.CMD.GET_HEART_RATE})`);

        // 检查是否是特殊的心率响应格式
        if (originalCmd === 0x54 || cmd === 0x54) {
          console.log('🔍 检测到0x54指令码，可能的心率响应变体');
          console.log('尝试解析为心率数据...');
          this.parseHeartRateData(payload);
        } else {
          console.log('已定义的指令码:', {
            '0x13': 'GET_BATTERY',
            '0x54': 'GET_HEART_RATE',
            '0x87': 'GET_BLOOD_PRESSURE',
            '0x78': 'GET_BLOOD_SUGAR',
            '0x41': 'SYNC_TIME',
            '0x04': 'GET_DEVICE_INFO'
          });
        console.log('注意: 0x54不在文档中，可能是设备特定的响应格式');
        }
    }
  }

  // 数组比较工具函数
  arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  // 解析时间同步响应（根据文档BCD格式）
  parseTimeSyncResponse(payload) {
    // 先显示原始数据的十六进制格式
    console.log('📅 时间同步原始数据:', Array.from(payload).map(b => `0x${b.toString(16)}`).join(' '));

    // 检查错误响应码：0xC1
    if (payload[0] === 0xC1) {
      console.error('❌ 时间同步失败 - 错误响应 0xC1');
      this.triggerCallback('timeSync', { success: false, error: 'Command error', code: 0xC1 });
      return;
    }

    if (payload.length < 7) {
      console.error('❌ 时间同步响应数据太短');
      this.triggerCallback('timeSync', { success: false, error: '数据长度不足' });
      return;
    }

    // 根据文档：0x41 AA BB CC DD EE FF WW GG HH II JJ KK LL 00 00 CRC
    // AA:年, BB:月, CC:日, DD:小时, EE:分钟, FF:秒, WW GG HH II JJ KK LL (全部BCD格式)
    const bcdYear = payload[0] || 0;      // AA: 年
    const bcdMonth = payload[1] || 0;     // BB: 月
    const bcdDay = payload[2] || 0;       // CC: 日
    const bcdHour = payload[3] || 0;      // DD: 小时
    const bcdMinute = payload[4] || 0;    // EE: 分钟
    const bcdSecond = payload[5] || 0;    // FF: 秒

    // 其他BCD字段
    const bcdField1 = payload[6] || 0;    // WW
    const bcdField2 = payload[7] || 0;    // GG
    const bcdField3 = payload[8] || 0;    // HH
    const bcdField4 = payload[9] || 0;    // II
    const bcdField5 = payload[10] || 0;   // JJ
    const bcdField6 = payload[11] || 0;   // KK
    const bcdField7 = payload[12] || 0;   // LL

    // BCD码解析函数
    const parseBCD = (bcdValue) => {
      const high = (bcdValue & 0xF0) >> 4;  // 高4位
      const low = bcdValue & 0x0F;       // 低4位
      return high * 10 + low;
    };

    const year = parseBCD(bcdYear);
    const month = parseBCD(bcdMonth);
    const day = parseBCD(bcdDay);
    const hour = parseBCD(bcdHour);
    const minute = parseBCD(bcdMinute);
    const second = parseBCD(bcdSecond);

    // console.log('🔍 BCD解析调试信息:', {
    //   '载荷数组': Array.from(payload),
    //   'bcdYear (payload[1])': bcdYear,
    //   'bcdMonth (payload[2])': bcdMonth,
    //   'bcdDay (payload[3])': bcdDay,
    //   'bcdHour (payload[4])': bcdHour,
    //   'bcdMinute (payload[5])': bcdMinute,
    //   'bcdSecond (payload[6])': bcdSecond,
    //   '解析结果': { year, month, day, hour, minute, second }
    // });

    // 解析其他BCD字段
    const field1 = parseBCD(bcdField1);  // WW
    const field2 = parseBCD(bcdField2);  // GG
    const field3 = parseBCD(bcdField3);  // HH
    const field4 = parseBCD(bcdField4);  // II
    const field5 = parseBCD(bcdField5);  // JJ
    const field6 = parseBCD(bcdField6);  // KK
    const field7 = parseBCD(bcdField7);  // LL

    // console.log('📅 BCD时间解析结果:', {
    //   // 基本时间字段
    //   time: {
    //     raw: [`0x${bcdYear.toString(16)}`, `0x${bcdMonth.toString(16)}`, `0x${bcdDay.toString(16)}`, `0x${bcdHour.toString(16)}`, `0x${bcdMinute.toString(16)}`, `0x${bcdSecond.toString(16)}`],
    //     parsed: [year, month, day, hour, minute, second],
    //     result: `${2000 + year}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')} ${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')}`
    //   },
    //   // 扩展BCD字段
    //   extendedFields: {
    //     raw: [`0x${bcdField1.toString(16)}`, `0x${bcdField2.toString(16)}`, `0x${bcdField3.toString(16)}`, `0x${bcdField4.toString(16)}`, `0x${bcdField5.toString(16)}`, `0x${bcdField6.toString(16)}`, `0x${bcdField7.toString(16)}`],
    //     parsed: [field1, field2, field3, field4, field5, field6, field7]
    //   }
    // });

    // 验证时间合理性
    const isValidTime = this.isTimeValid(year, month, day, hour, minute, second);

    if (isValidTime) {
      // 年份需要添加2000前缀，其他时间字段直接使用BCD解析结果
      const fullYear = 2000 + year;
      const timestamp = `${fullYear}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')} ${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')}`;
      console.log('✅ 时间同步成功（BCD格式）:', timestamp);

      const timeData = {
        success: true,
        timestamp: timestamp,
        // 年份转换为完整年份，其他字段使用BCD解析值
        year: fullYear,
        month: month,
        day: day,
        hour: hour,
        minute: minute,
        second: second,
        rawBCD: { year: bcdYear, month: bcdMonth, day: bcdDay, hour: bcdHour, minute: bcdMinute, second: bcdSecond }
      };

      this.triggerCallback('timeSync', timeData);
    } else {
      console.error('❌ 时间数据无效:', { year, month, day, hour, minute, second });
      this.triggerCallback('timeSync', {
        success: false,
        error: '时间数据无效',
        year, month, day, hour, minute, second,
        rawBCD: { year: bcdYear, month: bcdMonth, day: bcdDay, hour: bcdHour, minute: bcdMinute, second: bcdSecond }
      });
    }
  }

  // 验证时间是否有效（BCD解析后）
  isTimeValid(year, month, day, hour, minute, second) {
    const monthValid = month >= 1 && month <= 12;
    const dayValid = day >= 1 && day <= 31;
    const hourValid = hour >= 0 && hour <= 23;
    const minuteValid = minute >= 0 && minute <= 59;
    const secondValid = second >= 0 && second <= 59;

    // 年份范围：允许更宽的范围（20-50年，对应2020-2050年）
    const yearValid = year >= 20 && year <= 50;

    console.log('📅 时间验证:', {
      year, month, day, hour, minute, second,
      monthValid, dayValid, hourValid, minuteValid, secondValid, yearValid
    });

    return monthValid && dayValid && hourValid && minuteValid && secondValid && yearValid;
  }

  // 解析久坐提醒响应
  parseLongSitResponse(payload) {
    console.log('久坐提醒响应:', Array.from(payload));
    this.triggerCallback('longSit', { enabled: payload[0] === 0x01 });
  }

  // 解析抬手亮屏响应
  parseWristUpResponse(payload) {
    console.log('抬手亮屏响应:', Array.from(payload));
    this.triggerCallback('wristUp', { enabled: payload[0] === 0x01 });
  }

  // 解析心率警告响应
  parseHeartRateWarnResponse(payload) {
    console.log('心率警告响应:', Array.from(payload));
    this.triggerCallback('heartRateWarn', {
      enabled: payload[0] === 0x01,
      minHeartRate: payload[1],
      maxHeartRate: payload[2]
    });
  }

  // 解析目标值响应
  parseTargetResponse(payload) {
    console.log('目标值响应:', Array.from(payload));
    this.triggerCallback('target', {
      steps: (payload[0] << 8) | payload[1],
      distance: (payload[2] << 8) | payload[3],
      calories: (payload[4] << 8) | payload[5]
    });
  }

  // 解析语言设置响应
  parseLanguageResponse(payload) {
    console.log('语言设置响应:', Array.from(payload));
    this.triggerCallback('language', { language: payload[0] });
  }

  // 解析恢复出厂响应
  parseFactoryResetResponse(payload) {
    console.log('恢复出厂响应:', Array.from(payload));
    this.triggerCallback('factoryReset', { success: true });
  }

  // 解析心率数据（严格验证版本）
  parseHeartRateData(payload) {
    console.log('💓 开始解析心率数据，载荷长度:', payload.length);
    console.log('💓 前20字节数据:', Array.from(payload.slice(0, 20)).map(b => `0x${b.toString(16).padStart(2, '0')}`).join(' '));

    if (payload.length < 1) {
      console.error('❌ 心率数据载荷为空');
      return;
    }

    // 查找 0x54 的位置
    let cmdIndex = -1;
    for (let i = 0; i < Math.min(payload.length, 10); i++) {
      if (payload[i] === 0x54) {
        cmdIndex = i;
        break;
      }
    }

    if (cmdIndex === -1) {
      console.warn('⚠️ 未找到0x54心率响应命令码');
      // 尝试其他解析方式
      this.tryAlternativeHeartRateParsing(payload);
      return;
    }

    console.log('✅ 找到心率响应命令 0x54 在位置:', cmdIndex);

    // 如果 0x54 在开头，按标准格式解析
    if (cmdIndex === 0) {
      this.parseStandardHeartRateFormat(payload);
    } else {
      // 0x54 不在开头，可能是多个数据包连接
      console.log('📊 检测到多包连接数据，从位置', cmdIndex, '开始解析');
      const subData = payload.slice(cmdIndex);
      this.parseStandardHeartRateFormat(subData);
    }
  }

  // 解析标准格式的心率数据（只返回一次结果）
  parseStandardHeartRateFormat(payload) {
    console.log('📊 解析标准格式心率数据，长度:', payload.length);

    // 收集所有可能的心率数据包，然后选择最新的一个
    const validHeartRatePackets = [];

    // 查找数据包边界：0x54 + 有意义的时间数据
    for (let i = 0; i < payload.length - 10; i++) {
      if (payload[i] === 0x54) {
        // 检查接下来的数据是否包含合理的时间
        const year = payload[i + 3] || 0;
        const month = payload[i + 4] || 0;
        const day = payload[i + 5] || 0;
        const hour = payload[i + 6] || 0;
        const minute = payload[i + 7] || 0;
        const second = payload[i + 8] || 0;

        console.log(`📊 检查位置 ${i} 的数据包:`, {
          year, month, day, hour, minute, second,
          reasonableTime: this.isReasonableTime(year, month, day, hour, minute, second)
        });

        if (this.isReasonableTime(year, month, day, hour, minute, second)) {
          const packetInfo = {
            index: i,
            timestamp: new Date(2000 + year, month - 1, day, hour, minute, second),
            heartRates: this.extractHeartRates(payload, i)
          };

          console.log('✅ 找到有效的数据包:', {
            index: packetInfo.index,
            timestamp: packetInfo.timestamp.toISOString(),
            heartRateCount: packetInfo.heartRates.length
          });
          validHeartRatePackets.push(packetInfo);
        }
      }
    }

    if (validHeartRatePackets.length > 0) {
      // 按时间排序，选择最新的数据包
      validHeartRatePackets.sort((a, b) => b.timestamp - a.timestamp);
      const latestPacket = validHeartRatePackets[0];

      console.log('📊 选择最新的数据包:', {
        index: latestPacket.index,
        timestamp: latestPacket.timestamp.toISOString(),
        totalPackets: validHeartRatePackets.length
      });

      if (latestPacket.heartRates.length > 0) {
        const latestHeartRate = latestPacket.heartRates[latestPacket.heartRates.length - 1];
        console.log('💓 最终心率值:', latestHeartRate.value, '(来自位置:', latestPacket.index, ')');

        // 只触发一次回调
        this.triggerCallback('heartRate', latestHeartRate.value);
        return;
      }
    }

    console.log('⚠️ 未找到包含有效心率的数据包，尝试简单搜索');
    this.trySimpleHeartRateSearch(payload);
  }

  // 从数据包中提取心率值
  extractHeartRates(payload, startIndex) {
    const heartRates = [];

    // 解析心率数据（从第9字节开始，最多解析12个值）
    for (let i = 0; i < 12; i++) {
      const heartRateIndex = startIndex + 9 + i;
      if (heartRateIndex < payload.length) {
        const heartRate = payload[heartRateIndex];
        if (heartRate > 0 && heartRate <= 220) {
          heartRates.push({
            value: heartRate,
            offset: i * 10
          });
        }
      }
    }

    return heartRates;
  }

  // 检查时间是否合理（严格验证）
  isReasonableTime(year, month, day, hour, minute, second) {
    // 根据当前年份判断合理范围（2024年 = year=24）
    const currentYear = new Date().getFullYear();
    const currentShortYear = currentYear - 2000; // 例如：2024 -> 24

    console.log('📅 时间验证:', {
      year, month, day, hour, minute, second,
      currentShortYear,
      yearRange: `${currentShortYear-5} - ${currentShortYear+5}`,
      monthValid: month >= 1 && month <= 12,
      dayValid: day >= 1 && day <= 31,
      hourValid: hour >= 0 && hour <= 23,
      minuteValid: minute >= 0 && minute <= 59,
      secondValid: second >= 0 && second <= 59
    });

    const yearValid = year >= (currentShortYear - 5) && year <= (currentShortYear + 5); // 允许5年误差
    const monthValid = month >= 1 && month <= 12;
    const dayValid = day >= 1 && day <= 31;
    const hourValid = hour >= 0 && hour <= 23;
    const minuteValid = minute >= 0 && minute <= 59;
    const secondValid = second >= 0 && second <= 59;

    const isReasonable = yearValid && monthValid && dayValid && hourValid && minuteValid && secondValid;

    if (!isReasonable) {
      console.warn('⚠️ 时间数据不合理:', {
        problem: !yearValid ? '年份错误' : !monthValid ? '月份错误' : !dayValid ? '日期错误' : !hourValid ? '小时错误' : !minuteValid ? '分钟错误' : '秒钟错误',
        raw: { year, month, day, hour, minute, second }
      });
    }

    return isReasonable;
  }

  // 安全解析年份
  parseYear(year) {
    // 确保年份在合理范围内
    const currentYear = new Date().getFullYear();
    const currentShortYear = currentYear - 2000;

    if (year >= 20 && year <= 99) {
      // 如果年份在20-99范围内，认为是两位数年份
      const fullYear = 2000 + year;

      // 检查是否在合理范围内（当前年份±10年）
      if (fullYear >= currentYear - 10 && fullYear <= currentYear + 10) {
        console.log('📅 年份解析成功:', year, '->', fullYear);
        return fullYear;
      } else {
        console.warn('⚠️ 年份超出合理范围:', year, '->', fullYear);
        return currentYear; // 返回当前年份作为默认值
      }
    } else {
      console.warn('⚠️ 年份格式错误:', year, '使用当前年份');
      return currentYear;
    }
  }

  // 解析有效的心率数据包
  parseValidHeartRatePacket(payload, startIndex) {
    console.log('📊 从位置', startIndex, '解析心率数据包');

    const year = payload[startIndex + 3];
    const month = payload[startIndex + 4];
    const day = payload[startIndex + 5];
    const hour = payload[startIndex + 6];
    const minute = payload[startIndex + 7];
    const second = payload[startIndex + 8];

    // 使用安全的时间解析
    const safeYear = this.parseYear(year);
    const timestamp = `${safeYear}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')} ${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')}`;

    console.log('📊 有效数据包时间:', timestamp);
    console.log('📅 ��始时间数据 -> 解析结果:', { year, month, day, hour, minute, second }, '->', { safeYear, timestamp });

    // 解析心率数据（从第9字节开始，最多解析12个值）
    const heartRates = [];
    for (let i = 0; i < 12; i++) {
      const heartRateIndex = startIndex + 9 + i;
      if (heartRateIndex < payload.length) {
        const heartRate = payload[heartRateIndex];
        if (heartRate > 0 && heartRate <= 220) {
          heartRates.push({
            value: heartRate,
            offset: i * 10
          });
        }
      }
    }

    console.log('📊 找到心率值:', heartRates);

    if (heartRates.length > 0) {
      const latestHeartRate = heartRates[heartRates.length - 1].value;
      console.log('💓 使用最新心率值:', latestHeartRate);
      this.triggerCallback('heartRate', latestHeartRate);
    } else {
      console.log('⚠️ 未找到有效心率值');
    }
  }

  // 简单搜索心率值（只返回一次）
  trySimpleHeartRateSearch(payload) {
    console.log('🔍 简单搜索心率值...');

    // 收集所有可能的心率值
    const possibleHeartRates = [];

    for (let i = 0; i < payload.length; i++) {
      const value = payload[i];
      if (value > 50 && value <= 220) { // 心率通常不会低于50
        possibleHeartRates.push({
          value: value,
          position: i
        });
      }
    }

    if (possibleHeartRates.length > 0) {
      // 如果找到多个心率值，选择最后一个（通常是最近的）
      const selectedHeartRate = possibleHeartRates[possibleHeartRates.length - 1];
      console.log('💓 简单搜索找到心率值:', selectedHeartRate.value,
                  '(在位置:', selectedHeartRate.position,
                  ', 总共找到:', possibleHeartRates.length, '个可能值)');

      // 只触发一次回调
      this.triggerCallback('heartRate', selectedHeartRate.value);
    } else {
      console.log('❌ 未找到任何有效心率值');
    }
  }

  // 解析标准16字节心率响应
  parseStandardHeartRateResponse(payload) {
    console.log('📊 解析标准16字节心率响应');

    // 标准16字节格式：0x54 + 15字节数据
    // 心率值可能在有效范围内
    for (let i = 1; i < Math.min(payload.length, 10); i++) {
      const value = payload[i];
      if (value > 0 && value <= 220) {
        console.log(`💓 发现有效心率值 (${value}) 在位置 ${i}`);
        this.triggerCallback('heartRate', value);
        return;
      }
    }

    console.log('⚠️ 标准16字节包中未找到有效心率值');
  }

  // 解析心率历史数据
  parseHeartRateHistoryData(payload) {
    console.log('📊 解析心率历史数据，包长度:', payload.length);

    if (payload.length < 9) {
      console.log('⚠️ 历史数据包太短');
      return;
    }

    // 解析头部信息：0x54 ID1 ID2 YY MM DD HH mm SS SD1 SD2 SD3...
    const id1 = payload[1];
    const id2 = payload[2];
    const year = payload[3];
    const month = payload[4];
    const day = payload[5];
    const hour = payload[6];
    const minute = payload[7];
    const second = payload[8];

    // 正确解析时间 - 验证年份是否合理
    let fullYear;
    if (year >= 0 && year <= 99) {
      fullYear = 2000 + year; // 假设是2000年以后的年份
    } else {
      fullYear = year; // 如果已经是完整年份
    }

    const timestamp = `${fullYear}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')} ${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')}`;

    console.log('📊 原始时间数据:', { year, month, day, hour, minute, second });
    console.log('📊 解析时间戳:', timestamp);
    console.log('📊 历史数据头部:', {
      dataId: (id2 << 8) | id1,
      timestamp: timestamp
    });

    // 验证时间是否合理
    const dataTime = new Date(fullYear, month - 1, day, hour, minute, second);
    const now = new Date();
    const timeDiff = now - dataTime;

    console.log('📊 时间验证:', {
      isValid: dataTime.getTime() > 0,
      isRecent: Math.abs(timeDiff) < 24 * 60 * 60 * 1000, // 24小时内
      diffHours: Math.round(timeDiff / (60 * 60 * 1000))
    });

    // 解析心率数据（从第9字节开始）
    let heartRateCount = 0;
    let validHeartRates = [];

    for (let i = 9; i < Math.min(payload.length, 21); i++) { // 最多解析12个心率值
      const heartRate = payload[i];
      heartRateCount++;

      if (heartRate > 0 && heartRate <= 220) {
        validHeartRates.push({
          value: heartRate,
          offset: (i - 9) * 10, // 每10秒一个值
          position: i
        });
      }
    }

    console.log(`📊 检查了 ${heartRateCount} 个心率值，发现 ${validHeartRates.length} 个有效值`);

    if (validHeartRates.length > 0) {
      // 取最新的有效心率值（最后一个）
      const latestHeartRate = validHeartRates[validHeartRates.length - 1].value;
      console.log('💓 最新心率值:', latestHeartRate);
      console.log('💓 有效心率列表:', validHeartRates);

      this.triggerCallback('heartRate', latestHeartRate);
    } else {
      console.log('⚠️ 未找到有效的心率值');
    }
  }

  // 尝试其他心率解析方式
  tryAlternativeHeartRateParsing(payload) {
    console.log('🔍 尝试其他心率解析方式...');

    // 遍历所有字节，寻找可能的心率值
    for (let i = 0; i < payload.length; i++) {
      const value = payload[i];
      if (value > 0 && value <= 220) {
        console.log(`💓 可能的心率值 ${value} 在位置 ${i}`);

        // 如果这是第一个找到的值，直接使用
        if (i === 0 || value > 50) { // 通常心率不会低于50
          console.log('💓 使用心率值:', value);
          this.triggerCallback('heartRate', value);
          return;
        }
      }
    }

    console.log('❌ 所有解析方式都未找到有效心率值');
    this.triggerCallback('heartRateError', {
      error: 'No valid heart rate found in any position',
      data: Array.from(payload)
    });
  }

  // 解析血压数据
  parseBloodPressureData(payload) {
    const systolic = payload[0];
    const diastolic = payload[1];
    console.log('血压数据:', { systolic, diastolic });
    this.triggerCallback('bloodPressure', { systolic, diastolic });
  }

  // 解析血氧数据
  parseBloodOxygenData(payload) {
    const bloodOxygen = payload[0];
    console.log('血氧数据:', bloodOxygen);
    this.triggerCallback('bloodOxygen', bloodOxygen);
  }

  // 解析血糖数据 (根据厂家文档J2208 API V2.3)
  parseBloodSugarData(payload) {
    if (payload.length < 1) return;

    const bloodSugar = payload[0]; // 血糖值
    console.log('血糖数据:', bloodSugar);
    this.triggerCallback('bloodSugar', bloodSugar);
  }

  // 解析步数数据
  parseStepCountData(payload) {
    const steps = (payload[0] << 24) | (payload[1] << 16) | (payload[2] << 8) | payload[3];
    console.log('步数数据:', steps);
    this.triggerCallback('stepCount', steps);
  }

  // 解析睡眠数据
  parseSleepData(payload) {
    console.log('睡眠数据:', Array.from(payload));
    // 睡眠数据解析逻辑较复杂，这里简化处理
    const sleepHours = payload[0];
    const deepSleepHours = payload[1];
    this.triggerCallback('sleep', {
      totalHours: sleepHours,
      deepSleepHours: deepSleepHours
    });
  }

  // 解析电量数据
  parseBatteryData(payload) {
    console.log('🔋 解析电量数据，载荷详情:');
    console.log('  完整载荷:', Array.from(payload));
    console.log('  第一字节 (电量值):', payload[0], `(0x${payload[0]?.toString(16) || 'undefined'})`);
    console.log('  是否在有效范围 (0-100):', payload[0] >= 0 && payload[0] <= 100);

    const batteryLevel = payload[0];

    if (typeof batteryLevel === 'number' && batteryLevel >= 0 && batteryLevel <= 100) {
      console.log(`✅ 电量数据有效: ${batteryLevel}%`);
      this.triggerCallback('battery', batteryLevel);
    } else {
      console.error(`❌ 电量数据无效: ${batteryLevel}，期望 0-100`);
      console.error('❌ 可能原因: 1)设备响应错误 2)协议解析错误 3)设备电量无法读取');
      this.triggerCallback('battery', 0);
    }
  }

  // 解析设备信息
  parseDeviceInfoData(payload) {
    console.log('📱 解析设备信息（0x04响应）', Array.from(payload));

    // 检查错误响应码：0x84
    if (payload[0] === 0x84) {
      console.error('❌ 设备信息获取失败 - 错误响应 0x84');
      this.triggerCallback('deviceInfoError', { error: 'Command error', code: 0x84 });
      return;
    }

    if (payload.length < 14) {
      console.error('❌ 设备信息响应数据太短');
      this.triggerCallback('deviceInfoError', { error: '数据长度不足' });
      return;
    }

    // 根据文档：0x04 AA BB CC DD EE FF GG HH II JJ KK LL MM NN CRC
    // AA: ANCS使能开关, BB CC: 子开关情况, DD-GG: ANCS信息分开关, II: 基础心率设置

    const ancsEnable = payload[1];   // AA: ANCS使能开关
    const subSwitch1 = payload[2];   // BB: 子开关1
    const subSwitch2 = payload[3];   // CC: 子开关2
    const ancsInfoSwitch1 = payload[4]; // DD: ANCS信息分开关1
    const ancsInfoSwitch2 = payload[5]; // EE: ANCS信息分开关2
    const ancsInfoSwitch3 = payload[6]; // FF: ANCS信息分开关3
    const ancsInfoSwitch4 = payload[7]; // GG: ANCS信息分开关4
    const baseHeartRate = payload[8];   // II: 基础心率设置

    console.log('📱 设备信息解析结果:', {
      ancsEnable: `0x${ancsEnable.toString(16)} (${ancsEnable === 0x81 ? '使能' : ancsEnable === 0x80 ? '关闭' : '其他'})`,
      subSwitch: { high: subSwitch1, low: subSwitch2 },
      ancsInfoSwitch: [ancsInfoSwitch1, ancsInfoSwitch2, ancsInfoSwitch3, ancsInfoSwitch4],
      baseHeartRate: baseHeartRate,
      rawBytes: payload.slice(1, 14)
    });

    // 构造设备信息对象
    const deviceInfo = {
      model: 'J2208',

      // ANCS配置
      ancs: {
        enabled: ancsEnable === 0x81 || ancsEnable === 0x83,
        debugMode: ancsEnable === 0x83, // 0x83: 使能ANCS和打开ANCS调试功能
        subSwitch: {
          high: subSwitch1,
          low: subSwitch2
        },
        infoSwitch: {
          call: !!(ancsInfoSwitch1 & 0x01),        // 来电 (最低位)
          wechat: !!(ancsInfoSwitch1 & 0x02),      // WeChat
          message: !!(ancsInfoSwitch1 & 0x04),     // 信息
          facebook: !!(ancsInfoSwitch1 & 0x08),    // Facebook
          whatsapp: !!(ancsInfoSwitch1 & 0x10),    // WhatsApp
          telegram: !!(ancsInfoSwitch1 & 0x20),    // Telegram
          qq: !!(ancsInfoSwitch1 & 0x40)           // QQ
        }
      },

      // 基础心率设置
      baseHeartRate: baseHeartRate,
      baseHeartRateEnabled: !!(baseHeartRate & 0x80), // 最高位为1表示启用
      baseHeartRateValue: baseHeartRate & 0x7F,      // 低7位为值

      // 原始数据
      rawData: Array.from(payload.slice(1, 14)).map(b => `0x${b.toString(16)}`).join(' ')
    };

    console.log('✅ 设备信息解析成功:', deviceInfo);
    this.triggerCallback('deviceInfo', deviceInfo);
  }

  // 解析MAC地址
  parseMacAddressData(payload) {
    const macAddress = Array.from(payload.slice(0, 6))
      .map(b => b.toString(16).padStart(2, '0').toUpperCase())
      .join(':');

    console.log('MAC地址:', macAddress);
    this.triggerCallback('macAddress', macAddress);
  }

  // 解析软件版本（根据文档BCD格式）
  parseSoftwareVersionData(payload) {
    // 先显示原始数据的十六进制格式
    console.log('📱 软件版本原始数据:', Array.from(payload).map(b => `0x${b.toString(16)}`).join(' '));

    // 检查错误响应码：0xA7
    if (payload[0] === 0xA7) {
      console.error('❌ 软件版本获取失败 - 错误响应 0xA7');
      this.triggerCallback('softwareVersionError', { error: 'Command error', code: 0xA7 });
      return;
    }

    if (payload.length < 8) {
      console.error('❌ 软件版本响应数据太短');
      this.triggerCallback('softwareVersion', '解析失败：数据长度不足');
      return;
    }

    // 根据文档：0x27 AA BB CC DD EE FF GG 00 00 00 00 00 ID CRC
    // AA BB CC DD为软件版本号（十六进制BCD码格式）
    // EE FF GG 为对应时间（十六进制BCD码格式）
    const bcdMajor = payload[0] || 0;   // AA: 主版本号
    const bcdMinor = payload[1] || 0;   // BB: 次版本号
    const bcdPatch = payload[2] || 0;   // CC: 补丁版本号
    const bcdBuild = payload[3] || 0;   // DD: 构建版本号

    // 时间相关字段
    const bcdTime1 = payload[4] || 0;   // EE: 时间相关
    const bcdTime2 = payload[5] || 0;   // FF: 时间相关
    const bcdTime3 = payload[6] || 0;   // GG: 时间相关

    // BCD码解析函数
    const parseBCD = (bcdValue) => {
      const high = (bcdValue & 0xF0) >> 4;
      const low = bcdValue & 0x0F;
      return high * 10 + low;
    };

    const major = parseBCD(bcdMajor);
    const minor = parseBCD(bcdMinor);
    const patch = parseBCD(bcdPatch);
    const build = parseBCD(bcdBuild);

    // 解析时间相关字段
    const time1 = parseBCD(bcdTime1);
    const time2 = parseBCD(bcdTime2);
    const time3 = parseBCD(bcdTime3);

    console.log('📱 BCD软件版本解析结果:', {
      // 软件版本部分
      version: {
        raw: [`0x${bcdMajor.toString(16)}`, `0x${bcdMinor.toString(16)}`, `0x${bcdPatch.toString(16)}`, `0x${bcdBuild.toString(16)}`],
        parsed: [major, minor, patch, build],
        result: `${major}.${minor}.${patch}${build > 0 ? '.' + build : ''}`
      },
      // 时间字段
      timeFields: {
        raw: [`0x${bcdTime1.toString(16)}`, `0x${bcdTime2.toString(16)}`, `0x${bcdTime3.toString(16)}`],
        parsed: [time1, time2, time3],
        timeDescription: time1 > 0 ? `${2000 + time1}年${time2}月${time3}日` : '无时间信息'
      }
    });

    // 验证版本号合理性
    const isValidVersion = this.isValidVersion(major, minor, patch, build);

    if (isValidVersion) {
      let softwareVersion = `${major}.${minor}.${patch}`;
      if (build > 0) {
        softwareVersion += `.${build}`;
      }

      // 构建版本时间信息
      let versionTime = '';
      if (time1 > 0 || time2 > 0 || time3 > 0) {
        // 假设 time1=年, time2=月, time3=日
        const versionYear = 2000 + time1;
        versionTime = `${versionYear}年${time2.toString().padStart(2, '0')}月${time3.toString().padStart(2, '0')}日`;
        console.log('��� 软件版本时间:', versionTime);
      }

      console.log('✅ 软件版本解析成功:', softwareVersion);

      // 同时传递版本号和版本时间
      this.triggerCallback('softwareVersion', {
        version: softwareVersion,
        time: versionTime,
        rawTime: { time1, time2, time3 }
      });
    } else {
      console.error('❌ 软件版本号无效:', { major, minor, patch, build });
      this.triggerCallback('softwareVersionError', {
        error: '版本号无效',
        major, minor, patch, build,
        rawBCD: { major: bcdMajor, minor: bcdMinor, patch: bcdPatch, build: bcdBuild }
      });
    }
  }

  // 验证版本号是否有效
  isValidVersion(major, minor, patch, build) {
    // 基本合理性检查：所有值都应该在0-99范围内（BCD码有效范围）
    const majorValid = major >= 0 && major <= 99;
    const minorValid = minor >= 0 && minor <= 99;
    const patchValid = patch >= 0 && patch <= 99;
    const buildValid = build >= 0 && build <= 99;

    // 至少主版本号应该是有效的
    return majorValid && minorValid && patchValid && buildValid;
  }

  // 解析健康测量响应 (J2208 第16页文档)
  parseHealthMeasureResponse(payload) {
    console.log('🏥 解析健康测量响应，载荷长度:', payload.length);

    if (payload.length < 10) {
      console.error('❌ 健康测量响应载荷长度不足，期望至少10字节');
      return;
    }

    // 根据第16页文档，健康测量控制响应格式：
    // 0x28 AA BB CC DD EE FF GG HH II 00 00 00 00 00 CRC
    // AA: 当前测量类型 (同请求)
    // BB: 心率值
    // CC: 血氧值
    // DD: HRV值
    // EE: 疲劳度
    // FF: 血压高压
    // GG: 血压低压
    // HH II: 温度值

    const measureType = payload[0];      // AA: 测量类型
    const heartRate = payload[1];        // BB: 心率值
    const bloodOxygen = payload[2];      // CC: 血氧值
    const hrv = payload[3];              // DD: HRV值
    const fatigue = payload[4];          // EE: 疲劳度
    const bloodPressureHigh = payload[5]; // FF: 血压高压
    const bloodPressureLow = payload[6];  // GG: 血压低压
    const temperatureHigh = payload[7];  // HH: 温度值高字节
    const temperatureLow = payload[8];   // II: 温度值低字节

    console.log('🏥 测量结果解析:', {
      measureType: `0x${measureType.toString(16)}`,
      heartRate,
      bloodOxygen,
      hrv,
      fatigue,
      bloodPressure: `${bloodPressureHigh}/${bloodPressureLow}`,
      temperature: `${temperatureHigh}.${temperatureLow}`
    });

    // 根据测量类型触发相应回调
    if (measureType === this.CMD.HEALTH_MEASURE_PARAM.HEART_RATE) {
      console.log('🏥 心率测量状态分析:', {
        heartRate,
        isZero: heartRate === 0,
        isValid: heartRate > 0 && heartRate <= 220,
        bloodOxygen,
        hrv,
        fatigue,
        bloodPressure: `${bloodPressureHigh}/${bloodPressureLow}`,
        fullPayload: Array.from(payload).map(b => `0x${b.toString(16)}`).join(' ')
      });

      if (heartRate > 0 && heartRate <= 220) {
        console.log('✅ 实时心率测量成功:', heartRate);
        this.triggerCallback('realtimeHeartRate', heartRate);
      } else if (heartRate === 0) {
        // 心率为0通常表示：测量中、无数据、或测量失败
        console.log('⏳ 心率测量中或无数据 (心率=0), 继续等待...');

        // 检查其他指标来判断是否真的在测量中
        if (bloodOxygen > 0 || hrv > 0 || fatigue > 0) {
          console.log('📊 检测到其他健康数据，设备正在工作');
          // 不触发错误，继续等待心率数据
        } else {
          console.log('⚠️ 设备可能未开始测量或佩戴不正确');
          // 可以考虑给用户提示，但先不触发错误
        }
      } else if (heartRate === 0xFF || heartRate === 0xFE) {
        // 特殊错误码
        console.log('❌ 心率测量错误，错误码:', heartRate);
        this.triggerCallback('realtimeHeartRateError', {
          code: heartRate,
          message: heartRate === 0xFF ? '设备错误' : '测量失败'
        });
      } else {
        // 其他无效值
        console.log('⚠️ 心率数据超出正常范围:', heartRate);
        this.triggerCallback('realtimeHeartRateError', {
          code: heartRate,
          message: '心率数据超出范围'
        });
      }
    }
    else if (measureType === this.CMD.HEALTH_MEASURE_PARAM.BLOOD_OXYGEN) {
      console.log('🩸 血氧测量结果:', bloodOxygen);
      this.triggerCallback('bloodOxygen', bloodOxygen);
    }
    else if (measureType === this.CMD.HEALTH_MEASURE_PARAM.TEMPERATURE) {
      const temperature = parseFloat(`${temperatureHigh}.${temperatureLow}`);
      console.log('🌡️ 温度测量结果:', temperature);
      this.triggerCallback('temperature', temperature);
    }
    else if (measureType === this.CMD.HEALTH_MEASURE_PARAM.HRV) {
      console.log('📊 HRV测量结果:', hrv);
      this.triggerCallback('hrv', hrv);
    }
    else {
      console.log('🏥 其他健康测量响应:', {
        measureType: `0x${measureType.toString(16)}`,
        heartRate,
        bloodOxygen,
        bloodPressure: { high: bloodPressureHigh, low: bloodPressureLow }
      });
      this.triggerCallback('healthMeasureResult', {
        type: measureType,
        heartRate,
        bloodOxygen,
        hrv,
        fatigue,
        bloodPressure: { high: bloodPressureHigh, low: bloodPressureLow },
        temperature: parseFloat(`${temperatureHigh}.${temperatureLow}`)
      });
    }
  }

  // 注册回调
  on(event, callback) {
    if (!this.callbacks[event]) {
      this.callbacks[event] = [];
    }
    this.callbacks[event].push(callback);
  }

  // 移除回调
  off(event, callback) {
    if (this.callbacks[event]) {
      const index = this.callbacks[event].indexOf(callback);
      if (index > -1) {
        this.callbacks[event].splice(index, 1);
      }
    }
  }

  // 触发回调
  triggerCallback(event, data) {
    if (this.callbacks[event] && this.callbacks[event].length > 0) {
      this.callbacks[event].forEach((callback) => {
        try {
          callback(data);
        } catch (error) {
          console.error(`回调执行失败:`, error);
        }
      });
    }
  }

  // 获取指令名称
  getCommandName(cmd) {
    const commandNames = {
      [this.CMD.GET_BATTERY]: 'GET_BATTERY',
      [this.CMD.GET_HEART_RATE]: 'GET_HEART_RATE_HISTORY',
      [this.CMD.HEALTH_MEASURE]: 'HEALTH_MEASURE',
      [this.CMD.GET_BLOOD_PRESSURE]: 'GET_BLOOD_PRESSURE',
      [this.CMD.GET_BLOOD_SUGAR]: 'GET_BLOOD_SUGAR',
      [this.CMD.SYNC_TIME]: 'SYNC_TIME',
      [this.CMD.GET_DEVICE_INFO]: 'GET_DEVICE_INFO'
    };
    return commandNames[cmd] || `UNKNOWN(0x${cmd.toString(16)})`;
  }

  // 获取设备信息
  getDeviceInfo() {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        //这个是监听deviceInfo事件（蓝牙设备信息返回），并设置 5 秒超时限制
        this.off('deviceInfo', callback);
        reject(new Error('获取设备信息超时'));
      }, 5000);

      const callback = (deviceInfo) => {
        clearTimeout(timeout);
        this.off('deviceInfo', callback);
        resolve(deviceInfo);
      };

      this.on('deviceInfo', callback);
      this.sendCommand(this.CMD.GET_DEVICE_INFO).catch(reject);
    });
  }

  // 获取电池电量
  getBattery() {
    console.log('发送电量查询指令 (J2208格式): 0x13 0x99');

    // 根据文档：0x13 AA 00 00 00 00 00 00 00 00 00 00 00 00 00 CRC
    // 其中 AA = 0x99，表示现在进行一次电量检测
    const batteryData = new Uint8Array([0x99]); // 电量检测参数

    return this.sendCommand(this.CMD.GET_BATTERY, batteryData);
  }

  // 获取最新心率数据 (读取历史心率 - 0x54)
  getLatestHeartRate(mode = 0) {
    console.log('📖 开始读取心率数据，指令码:', `0x${this.CMD.GET_HEART_RATE.toString(16)}`, '模式:', mode);

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('读取心率数据超时'));
      }, 8000);

      // 注册心率回调
      const callback = (heartRate) => {
        clearTimeout(timeout);
        this.off('heartRate', callback);
        resolve(heartRate);
      };

      this.on('heartRate', callback);

      // 根据文档构造心率查询指令
      // 命令格式：0x54 AA BB CC 00 00 00 00 00 00 00 00 00 00 00 CRC
      // AA: 99=删除全部, 0=读最近, 1=读指定位置, 2=继续上次读取
      const heartRateData = new Uint8Array(14);
      heartRateData[0] = mode; // AA: 读取模式
      // heartRateData[1-13] 保留字段，置为0
      for (let i = 1; i < 14; i++) {
        heartRateData[i] = 0x00;
      }

      console.log('📖 发送心率查询命令:', {
        command: `0x${this.CMD.GET_HEART_RATE.toString(16)}`,
        mode: mode,
        modeDesc: this.getHeartRateModeDescription(mode)
      });

      this.sendCommand(this.CMD.GET_HEART_RATE, heartRateData)
        .then(() => {
          console.log('✅ 心率查询指令(0x54)发送成功，等待响应...');
        })
        .catch((err) => {
          console.error('❌ 心率查询指令发送失败:', err);
          clearTimeout(timeout);
          this.off('heartRate', callback);
          reject(err);
        });
    });
  }

  // 获取心率读取模式的描述
  getHeartRateModeDescription(mode) {
    const modes = {
      0: '读取最近的心率数据',
      1: '读取指定位置的心率数据',
      2: '继续上次读取的位置下一段数据',
      0x99: '删除全部心率数据'
    };
    return modes[mode] || `未知模式: ${mode}`;
  }

  // 删除全部心率数据
  deleteAllHeartRateData() {
    console.log('🗑️ 删除全部心率数据');
    return this.getLatestHeartRate(0x99); // 0x99: 删除全部心率数据
  }

  // 实时心率测量 (健康测量控制 - 0x28)
  measureHeartRate() {
    console.log('🏥 开始实时心率测量，指令码:', `0x${this.CMD.HEALTH_MEASURE.toString(16)}`);

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('心率测量超时'));
      }, 15000); // 实时测量需要更长时间

      // 注册实时心率回调
      const callback = (heartRate) => {
        clearTimeout(timeout);
        this.off('realtimeHeartRate', callback);
        this.off('realtimeHeartRateError', errorCallback);
        resolve(heartRate);
      };

      const errorCallback = (error) => {
        clearTimeout(timeout);
        this.off('realtimeHeartRate', callback);
        this.off('realtimeHeartRateError', errorCallback);
        reject(new Error('心率测量失败: ' + JSON.stringify(error)));
      };

      this.on('realtimeHeartRate', callback);
      this.on('realtimeHeartRateError', errorCallback);

      // 构造健康测量控制命令包 (根据第16页文档)
      // 命令格式：0x28 AA BB CC 00 00 00 00 00 00 00 00 00 00 00 CRC
      // AA: 0x02 (心率测量), BB: 0x01 (开启测量), CC: 0x00 (保留)
      const measureData = new Uint8Array(14);
      measureData[0] = this.CMD.HEALTH_MEASURE_PARAM.HEART_RATE; // AA: 0x02 心率测量
      measureData[1] = this.CMD.HEALTH_MEASURE_PARAM.MEASURE_ON;  // BB: 0x01 开启测量
      // measureData[2-13] 保留字段，置为0
      for (let i = 2; i < 14; i++) {
        measureData[i] = 0x00;
      }

      console.log('🏥 发送心率测量命令:', {
        command: `0x${this.CMD.HEALTH_MEASURE.toString(16)}`,
        measureType: `0x${measureData[0].toString(16)}`,
        measureControl: `0x${measureData[1].toString(16)}`
      });

      this.sendCommand(this.CMD.HEALTH_MEASURE, measureData)
        .then(() => {
          console.log('✅ 实时心率测量指令(0x28 0x02 0x01)发送成功，正在测量...');
          console.log('💓 请确保正确佩戴手环，保持静止...');
          console.log('📊 设备将每秒返回测量数据');
        })
        .catch((err) => {
          console.error('❌ 心率测量指令发送失败:', err);
          clearTimeout(timeout);
          this.off('realtimeHeartRate', callback);
          this.off('realtimeHeartRateError', errorCallback);
          reject(err);
        });
    });
  }

  // 获取MAC地址
  getMacAddress() {
    console.log('获取MAC地址，指令码:', `0x${this.CMD.GET_MAC_ADDRESS.toString(16)}`);
    return this.sendCommand(this.CMD.GET_MAC_ADDRESS);
  }

  // 获取软件版本号
  getSoftwareVersion() {
    console.log('获取软件版本，指令码:', `0x${this.CMD.GET_SOFTWARE_VERSION.toString(16)}`);
    return this.sendCommand(this.CMD.GET_SOFTWARE_VERSION);
  }

  // 获取血压
  getBloodPressure() {
    return this.sendCommand(this.CMD.GET_BLOOD_PRESSURE);
  }

  // 获取血糖
  getBloodSugar() {
    return this.sendCommand(this.CMD.GET_BLOOD_SUGAR);
  }

  // 获取步数
  getStepCount() {
    return this.sendCommand(this.CMD.GET_STEP_COUNT);
  }

  // 同步时间 (根据厂家文档格式)
  syncTime() {
    console.log('🕐 同步时间，指令码:', `0x${this.CMD.SYNC_TIME.toString(16)}`);

    // 根据J2208文档：命令格式 0x41 00 00 00 00 00 00 00 00 00 00 00 00 00 00 CRC
    return this.sendCommand(this.CMD.SYNC_TIME, new Uint8Array(13).fill(0x00));
  }

  // 设置久坐提醒 (根据厂家文档格式)
  setLongSitReminder(enabled) {
    const data = new Uint8Array(10);

    // 厂商ID
    data[0] = 0x78; data[1] = 0x03; data[2] = 0x82;
    data[3] = 0x01; data[4] = 0x02; data[5] = 0x03;

    // 指令码
    data[6] = 0x02;

    // 数据长度
    data[7] = 0x01;

    // 久坐提醒开关 (1字节): 0x00关闭，0x01开启
    data[8] = enabled ? 0x01 : 0x00;

    return this.sendRawData(data);
  }

  // 设置抬手亮屏 (根据厂家文档格式)
  setWristUp(enabled) {
    const data = new Uint8Array(10);

    // 厂商ID
    data[0] = 0x78; data[1] = 0x03; data[2] = 0x82;
    data[3] = 0x01; data[4] = 0x02; data[5] = 0x03;

    // 指令码
    data[6] = 0x03;

    // 数据长度
    data[7] = 0x01;

    // 抬手亮屏开关 (1字节): 0x00关闭，0x01开启
    data[8] = enabled ? 0x01 : 0x00;

    return this.sendRawData(data);
  }

  // 设置心率警告 (根据厂家文档格式)
  setHeartRateWarning(enabled, minHR = 60, maxHR = 100) {
    const data = new Uint8Array(11);

    // 厂商ID
    data[0] = 0x78; data[1] = 0x03; data[2] = 0x82;
    data[3] = 0x01; data[4] = 0x02; data[5] = 0x03;

    // 指令码
    data[6] = 0x04;

    // 数据长度
    data[7] = 0x03;

    // 心率警告设置 (3字节)
    data[8] = enabled ? 0x01 : 0x00;  // 开关
    data[9] = minHR;                   // 最小心率
    data[10] = maxHR;                  // 最大心率

    return this.sendRawData(data);
  }

  // 设置目标值 (根据厂家文档格式)
  setTargets(steps = 10000, distance = 8000, calories = 300) {
    const data = new Uint8Array(13);

    // 厂商ID
    data[0] = 0x78; data[1] = 0x03; data[2] = 0x82;
    data[3] = 0x01; data[4] = 0x02; data[5] = 0x03;

    // 指令码
    data[6] = 0x05;

    // 数据长度
    data[7] = 0x05;

    // 目标值设置 (5字节)
    data[8] = (steps >> 8) & 0xFF;     // 步数高字节
    data[9] = steps & 0xFF;           // 步数低字节
    data[10] = (distance >> 8) & 0xFF; // 距离高字节
    data[11] = distance & 0xFF;       // 距离低字节
    data[12] = calories;              // 卡路里

    return this.sendRawData(data);
  }

  // 设置语言 (根据厂家文档格式)
  setLanguage(language = 0) {
    const data = new Uint8Array(9);

    // 厂商ID
    data[0] = 0x78; data[1] = 0x03; data[2] = 0x82;
    data[3] = 0x01; data[4] = 0x02; data[5] = 0x03;

    // 指令码
    data[6] = 0x06;

    // 数据长度
    data[7] = 0x01;

    // 语言设置 (1字节): 0x00中文，0x01英文
    data[8] = language;

    return this.sendRawData(data);
  }

  // 恢复出厂设置 (根据厂家文档格式)
  factoryReset() {
    const data = new Uint8Array(8);

    // 厂商ID
    data[0] = 0x78; data[1] = 0x03; data[2] = 0x82;
    data[3] = 0x01; data[4] = 0x02; data[5] = 0x03;

    // 指令码
    data[6] = 0x07;

    // 数据长度
    data[7] = 0x00; // 无数据

    return this.sendRawData(data);
  }

  // 发送原始数据
  sendRawData(data) {
    console.log('发送原始数据:', Array.from(data));

    return new Promise((resolve, reject) => {
      // 使用J2208主服务
      const serviceId = this.serviceId || this.SERVICE_UUID;

      wx.writeBLECharacteristicValue({
        deviceId: this.deviceId,
        serviceId: serviceId,
        characteristicId: this.TX_CHAR_UUID,
        value: data.buffer,
        success: () => {
          console.log('J2208数据发送成功');
          resolve();
        },
        fail: (err) => {
          console.error('J2208数据发送失败:', err);
          reject(err);
        }
      });
    });
  }

  // 设置用户信息
  setUserInfo(age, gender, height, weight) {
    const payload = new Uint8Array(14);
    payload[0] = age;
    payload[1] = gender; // 0: 女性, 1: 男性
    payload[2] = height;
    payload[3] = weight;

    return this.sendCommand(this.CMD.SET_USER_INFO, payload);
  }

  // 测试BLE设备通信 (心率检测)
  testCommunication() {
    if (!this.connected) {
      return Promise.reject(new Error('设备未连接'));
    }

    console.log('测试BLE设备通信...');
    return this.sendCommand(this.CMD.GET_HEART_RATE);
  }

  // 检测命令码（改进版，包含失败返回码处理）
  detectCommandCode(rawData) {
    console.log('🔍 检测命令码，原始数据前10字节:', Array.from(rawData.slice(0, 10)).map(b => `0x${b.toString(16)}`).join(' '));
    console.log('🔍 原始数据完整长度:', rawData.length);

    // BCD解析函数
    const parseBCD = (bcdValue) => {
      const high = (bcdValue & 0xF0) >> 4;
      const low = bcdValue & 0x0F;
      return high * 10 + low;
    };

    // 优先检查已知命令码（成功返回）
    for (let cmdCode in this.DATA_PACKET_CONFIG.COMMAND_LENGTHS) {
      const cmd = parseInt(cmdCode);

      // 检查前10个字节中是否有命令码
      for (let i = 0; i < Math.min(rawData.length, 10); i++) {
        if (rawData[i] === cmd) {
          console.log('✅ 找到已知命令码:', `0x${cmd.toString(16)} (${cmd})`, '在位置:', i);
          console.log('🔍 命令码周围数据:', Array.from(rawData.slice(Math.max(0, i-2), Math.min(i+5, rawData.length))).map(b => `0x${b.toString(16)}`).join(' '));
          return cmd;
        }

        // 检查BCD格式的命令码
        const bcdValue = parseBCD(rawData[i]);
        if (bcdValue === cmd) {
          console.log('✅ 找到BCD格式命令码:', `0x${rawData[i].toString(16)} -> ${bcdValue}`, '匹配命令:', `0x${cmd.toString(16)} (${cmd})`, '在位置:', i);
          console.log('🔍 命令码周围数据:', Array.from(rawData.slice(Math.max(0, i-2), Math.min(i+5, rawData.length))).map(b => `0x${b.toString(16)}`).join(' '));
          return cmd;
        }
      }
    }

    // 检查失败返回码（如0xA7对应0x27，0x84对应0x04等）
    for (let errorCmd in this.DATA_PACKET_CONFIG.ERROR_COMMANDS) {
      const errorByte = parseInt(errorCmd);

      for (let i = 0; i < Math.min(rawData.length, 10); i++) {
        if (rawData[i] === errorByte) {
          const originalCmd = this.DATA_PACKET_CONFIG.ERROR_COMMANDS[errorByte];
          console.log('⚠️ 检测到错误返回码:', `0x${errorByte.toString(16)}`, '对应原始命令:', `0x${originalCmd.toString(16)}`, '在位置:', i);
          console.log('🔍 错误码周围数据:', Array.from(rawData.slice(Math.max(0, i-2), Math.min(i+5, rawData.length))).map(b => `0x${b.toString(16)}`).join(' '));
          return originalCmd; // 返回原始命令码以便正确解析
        }

        // 检查BCD格式的错误码
        const bcdValue = parseBCD(rawData[i]);
        if (bcdValue === errorByte) {
          const originalCmd = this.DATA_PACKET_CONFIG.ERROR_COMMANDS[errorByte];
          console.log('⚠️ 检测到BCD格式错误返回码:', `0x${rawData[i].toString(16)} -> ${bcdValue}`, '匹配错误码:', `0x${errorByte.toString(16)}`, '对应原始命令:', `0x${originalCmd.toString(16)}`, '在位置:', i);
          console.log('🔍 错误码周围数据:', Array.from(rawData.slice(Math.max(0, i-2), Math.min(i+5, rawData.length))).map(b => `0x${b.toString(16)}`).join(' '));
          return originalCmd;
        }
      }
    }

    // 特殊处理：如果第一个字节是0x00，且第二个字节是已知命令码
    if (rawData[0] === 0x00 && rawData.length > 1) {
      for (let cmdCode in this.DATA_PACKET_CONFIG.COMMAND_LENGTHS) {
        const cmd = parseInt(cmdCode);
        if (rawData[1] === cmd) {
          console.log('⚠️ 检测到0x00前缀，实际命令码:', `0x${cmd.toString(16)}`, '在位置:', 1);
          console.log('🔍 可能是数据包格式问题或分包重组问题');
          return cmd;
        }
      }

      // 也检查错误返回码
      for (let errorCmd in this.DATA_PACKET_CONFIG.ERROR_COMMANDS) {
        const errorByte = parseInt(errorCmd);
        if (rawData[1] === errorByte) {
          const originalCmd = this.DATA_PACKET_CONFIG.ERROR_COMMANDS[errorByte];
          console.log('⚠️ 检测到0x00前缀和错误返回码:', `0x${errorByte.toString(16)}`, '对应原始命令:', `0x${originalCmd.toString(16)}`, '在位置:', 1);
          return originalCmd;
        }
      }
    }

    // 如果没有找到已知命令码，记录详细信息用于调试
    console.log('❌ 未找到已知命令码，详细分析:');
    console.log('  前5字节值:', Array.from(rawData.slice(0, 5)).map(b => b));
    console.log('  前5字节十六进制:', Array.from(rawData.slice(0, 5)).map(b => `0x${b.toString(16)}`).join(' '));
    console.log('  成功命令码:', Object.keys(this.DATA_PACKET_CONFIG.COMMAND_LENGTHS).map(k => `0x${k}`));
    console.log('  失败返回码:', Object.keys(this.DATA_PACKET_CONFIG.ERROR_COMMANDS).map(k => `0x${k}`));

    // 返回第一个字节，但记录这是不可靠的
    const firstByte = rawData[0] || 0x00;
    console.log('⚠️ 使用第一个字节作为命令码（不可靠）:', `0x${firstByte.toString(16)}`);
    return firstByte;
  }

  // 根据命令码截取数据（改进版）
  truncateByCommand(rawData, commandCode, expectedLength) {
    console.log('🔪 根据命令码截取数据:', `0x${commandCode.toString(16)}`, '期望长度:', expectedLength);

    // 查找命令码在数据中的位置
    let cmdIndex = -1;
    for (let i = 0; i < Math.min(rawData.length, 10); i++) {
      if (rawData[i] === commandCode) {
        cmdIndex = i;
        console.log('🔪 找到命令码位置:', cmdIndex);
        break;
      }
    }

    // 特殊处理：如果第一个字节是0x00，且命令码在第二个位置
    if (cmdIndex === -1 && rawData[0] === 0x00 && rawData.length > 1) {
      if (rawData[1] === commandCode) {
        cmdIndex = 1;
        console.log('🔪 在位置1找到命令码，可能是0x00前缀格式');
      }
    }

    if (cmdIndex === -1) {
      console.log('⚠️ 未找到命令码，使用默认截取');
      console.log('🔪 默认截取前', expectedLength, '字节');
      return rawData.slice(0, expectedLength);
    }

    // 验证截取是否合理
    if (cmdIndex + expectedLength > rawData.length) {
      console.log('⚠️ 截取范围超出数据长度');
      console.log('🔪 命令码位置:', cmdIndex, '期望长度:', expectedLength, '实际长度:', rawData.length);
    }

    // 从命令码位置开始截取期望长度
    const startIndex = cmdIndex;
    const endIndex = Math.min(startIndex + expectedLength, rawData.length);
    const truncatedData = rawData.slice(startIndex, endIndex);

    console.log('🔪 截取结果:', {
      commandIndex: startIndex,
      truncatedLength: truncatedData.length,
      expectedLength: expectedLength,
      actualLength: rawData.length,
      hasPrefix0x00: startIndex === 1 && rawData[0] === 0x00,
      hexData: Array.from(truncatedData).map(b => `0x${b.toString(16)}`).join(' '),
      originalData: Array.from(rawData).map(b => `0x${b.toString(16)}`).join(' ')
    });

    return truncatedData;
  }

  // 专门查找心率数据包（0x54命令）- 保留原方法备用
  findHeartRatePacket(rawData) {
    console.log('💓 查找心率数据包，原始长度:', rawData.length);
    console.log('💓 前10字节:', Array.from(rawData.slice(0, 10)).map(b => `0x${b.toString(16)}`).join(' '));

    // 查找0x54命令码的位置
    let cmdIndex = -1;
    for (let i = 0; i < Math.min(rawData.length, 10); i++) {
      if (rawData[i] === 0x54) {
        cmdIndex = i;
        console.log('💓 找到0x54心率命令在位置:', i);
        break;
      }
    }

    if (cmdIndex === -1) {
      console.log('⚠️ 未找到0x54心率命令码，使用前21字节');
      return rawData.slice(0, this.DATA_PACKET_CONFIG.HEART_RATE_FIXED_LENGTH);
    }

    // 从0x54位置开始截取21字节
    const startIndex = cmdIndex;
    const endIndex = Math.min(startIndex + this.DATA_PACKET_CONFIG.HEART_RATE_FIXED_LENGTH, rawData.length);
    const heartRatePacket = rawData.slice(startIndex, endIndex);

    console.log('💓 截取心率数据包:', {
      commandIndex: startIndex,
      packetLength: heartRatePacket.length,
      expectedLength: this.DATA_PACKET_CONFIG.HEART_RATE_FIXED_LENGTH,
      packetHex: Array.from(heartRatePacket).map(b => `0x${b.toString(16)}`).join(' ')
    });

    // 根据文档格式：0x54 ID1 ID2 YY MM DD HH mm SS SD1 SD2...SD12
    if (heartRatePacket.length >= 9) {
      console.log('💓 心率数据包结构验证:');
      console.log('  命令码:', `0x${heartRatePacket[0]?.toString(16) || 'undefined'}`);
      console.log('  ID1:', heartRatePacket[1] || 0);
      console.log('  ID2:', heartRatePacket[2] || 0);
      console.log('  年份:', heartRatePacket[3] || 0);
      console.log('  月份:', heartRatePacket[4] || 0);
      console.log('  日期:', heartRatePacket[5] || 0);
      console.log('  小时:', heartRatePacket[6] || 0);
      console.log('  分钟:', heartRatePacket[7] || 0);
      console.log('  秒钟:', heartRatePacket[8] || 0);

      if (heartRatePacket.length > 9) {
        console.log('  心率数据前3个:', heartRatePacket.slice(9, 12));
      }
    }

    return heartRatePacket;
  }

  // 断开BLE连接
  disconnect() {
    if (this.connected && this.deviceId) {
      wx.closeBLEConnection({
        deviceId: this.deviceId,
        success: () => {
          console.log('BLE设备断开连接');
          this.connected = false;
          this.deviceId = '';
        },
        fail: (err) => {
          console.error('BLE设备断开失败:', err);
        }
      });
    }
  }

  // 智能查找完整的数据包边界
  findCompleteDataPacket(rawData) {
    console.log('🔍 智能分析数据包，原始长度:', rawData.length);

    // 策略1：查找第一个有效的0x54命令码
    for (let i = 0; i < Math.min(rawData.length, 50); i++) {
      if (rawData[i] === 0x54) {
        // 检查是否有足够的数据来构成一个完整的心率数据包
        const remainingLength = rawData.length - i;

        // 标准心率包：0x54 + 数据
        if (remainingLength >= 9) { // 至少要有命令码+8字节数据
          console.log('✅ 找到可能的完整数据包，从位置', i, '开始');

          // 截取到这个数据包的合理长度
          // 通常是 16字节（标准）或 21字节（包含完整心率数据）
          let packetLength = Math.min(remainingLength, 21); // 最多取21字节

          // 如果剩余数据很多，只取第一个完整包
          if (remainingLength > 21) {
            packetLength = 21; // 取完整的心率历史数据包
          }

          const packetData = rawData.slice(i, i + packetLength);
          console.log('📊 截取数据包:', {
            startIndex: i,
            length: packetLength,
            remaining: remainingLength,
            firstBytes: Array.from(packetData.slice(0, 10)).map(b => `0x${b.toString(16)}`)
          });

          return packetData;
        }
      }
    }

    // 策略2：如果没有找到0x54，截取前21字节（标准心率包长度）
    if (rawData.length > 21) {
      console.log('⚠️ 未找到0x54命令码，使用前21字节');
      return rawData.slice(0, 21);
    }

    // 策略3：返回原始数据（如果本身就不是很长）
    console.log('📊 数据长度合理，返回原始数据');
    return rawData;
  }

  // 关闭BLE适配器
  close() {
    this.disconnect();
    this.stopScan();
    wx.closeBluetoothAdapter();
  }
}

// 导出单例
module.exports = new BluetoothManager();