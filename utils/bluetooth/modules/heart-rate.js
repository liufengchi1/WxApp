// 心率功能模块
const { BluetoothBase } = require('../base.js');

class HeartRateModule extends BluetoothBase {
  constructor(config) {
    super();
    this.config = config;
  }

  // 获取最新心率数据（读取历史心率）
  async getLatestHeartRate() {
    console.log('📖 开始获取最新心率数据...');
    return this.sendCommand(0x54);
  }

  // 实时测量心率
  async measureHeartRate() {
    console.log('🏥 开始实时心率测量...');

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

      // 构造健康测量控制命令包
      // 命令格式：0x28 AA BB CC 00 00 00 00 00 00 00 00 00 00 00 00 CRC
      // AA: 0x02 (心率测量), BB: 0x01 (开启测量), CC: 0x00 (保留)
      const measureData = new Uint8Array(14);
      measureData[0] = 0x02; // AA: 心率测量
      measureData[1] = 0x01; // BB: 开启测量
      // measureData[2-13] 保留字段，置为0
      for (let i = 2; i < 14; i++) {
        measureData[i] = 0x00;
      }

      console.log('🏥 发送心率测量命令:', {
        command: '0x28',
        measureType: '0x02',
        measureControl: '0x01'
      });

      this.sendCommand(0x28, measureData)
        .then(() => {
          console.log('✅ 实时心率测量指令发送成功，正在测量...');
        })
        .catch((err) => {
          clearTimeout(timeout);
          this.off('realtimeHeartRate', callback);
          this.off('realtimeHeartRateError', errorCallback);
          reject(err);
        });
    });
  }

  // 删除心率数据
  async deleteAllHeartRateData() {
    console.log('🗑️ 删除全部心率数据');
    // 这里假设有一个删除命令，比如0x99
    return this.sendCommand(0x54, new Uint8Array([0x99]));
  }

  // 解析心率数据
  parseHeartRateData(payload) {
    console.log('💓 解析心率数据，载荷长度:', payload.length);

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
      console.log('❌ 未找到心率数据标识 0x54');
      // 尝试简单搜索心率值
      this.trySimpleHeartRateSearch(payload);
      return;
    }

    console.log(`💓 找到心率标识 0x54 在位置: ${cmdIndex}`);

    if (cmdIndex === 0) {
      // 标准16字节格式：0x54 + 15字节数据
      this.parseStandardHeartRateResponse(payload.slice(1));
    } else if (cmdIndex === 1 && payload[0] === 0x00) {
      // 0x00前缀格式
      this.parseStandardHeartRateResponse(payload.slice(2));
    } else {
      // 截取从标识符开始的数据
      const heartRateData = payload.slice(cmdIndex + 1);
      this.parseHeartRateHistoryData(heartRateData, cmdIndex);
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
  parseHeartRateHistoryData(payload, cmdIndex = 0) {
    console.log('📊 解析心率历史数据，包长度:', payload.length);

    if (payload.length < 9) {
      console.log('⚠️ 历史数据包太短');
      return;
    }

    // 解析头部信息：0x54 ID1 ID2 YY MM DD HH mm SS SD1 SD2 SD3...
    const id1 = payload[cmdIndex + 1] || 0;
    const id2 = payload[cmdIndex + 2] || 0;
    const year = payload[cmdIndex + 3] || 0;
    const month = payload[cmdIndex + 4] || 0;
    const day = payload[cmdIndex + 5] || 0;
    const hour = payload[cmdIndex + 6] || 0;
    const minute = payload[cmdIndex + 7] || 0;
    const second = payload[cmdIndex + 8] || 0;

    // 正确解析时间 - 验证年份是否合理
    let fullYear;
    if (year >= 0 && year <= 99) {
      fullYear = 2000 + year; // 假设是2000年以后的年份
    } else {
      fullYear = year; // 如果已经是完整年份
    }

    const timestamp = `${fullYear}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')} ${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')}`;

    console.log('📊 历史数据头部:', {
      dataId: (id2 << 8) | id1,
      timestamp: timestamp
    });

    // 验证时间是否合理
    const dataTime = new Date(fullYear, month - 1, day, hour, minute, second);
    const now = new Date();
    const timeDiff = now - dataTime;

    console.log('📊 时间验证:', {
      parsedTime: timestamp,
      timeDifference: Math.floor(timeDiff / 1000 / 60), // 分钟差
      isRecent: Math.abs(timeDiff) < 24 * 60 * 60 * 1000 // 24小时内
    });

    // 收集所有可能的心率值
    const heartRates = [];
    for (let i = 9; i < payload.length; i++) {
      const value = payload[i];
      if (value > 0 && value <= 220) {
        heartRates.push({
          value: value,
          position: i,
          timestamp: new Date(dataTime.getTime() + (i - 9) * 1000) // 假设每秒一个数据
        });
      }
    }

    if (heartRates.length > 0) {
      const latestHeartRate = heartRates[heartRates.length - 1].value;
      console.log('💓 使用最新心率值:', latestHeartRate);
      this.triggerCallback('heartRate', latestHeartRate);
    } else {
      console.log('⚠️ 未找到有效心率值');
    }
  }

  // 简单搜索心率值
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

  // 解析健康测量响应
  parseHealthMeasureResponse(payload) {
    console.log('🏥 解析健康测量响应，载荷长度:', payload.length);

    if (payload.length < 10) {
      console.error('❌ 健康测量响应载荷长度不足，期望至少10字节');
      return;
    }

    // 根据第16页文档，健康测量控制响应格式：
    // 0x28 AA BB CC DD EE FF GG HH II 00 00 00 00 00 CRC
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
    if (measureType === 0x02) { // 心率测量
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
        console.log('⏳ 心率测量中或无数据 (心率=0), 继续等待...');
      } else if (heartRate === 0xFF || heartRate === 0xFE) {
        console.log('❌ 心率测量错误，错误码:', heartRate);
        this.triggerCallback('realtimeHeartRateError', {
          code: heartRate,
          message: heartRate === 0xFF ? '设备错误' : '测量失败'
        });
      } else {
        console.log('⚠️ 心率数据超出正常范围:', heartRate);
        this.triggerCallback('realtimeHeartRateError', {
          code: heartRate,
          message: '心率数据超出范围'
        });
      }
    }
  }
}

module.exports = { HeartRateModule };